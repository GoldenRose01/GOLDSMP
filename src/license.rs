use crate::db::Database;
use chrono::Utc;
use hmac::{Hmac, Mac};
use rand::Rng;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

type HmacSha256 = Hmac<Sha256>;

fn producer_secret() -> String {
    std::env::var("GOLDSMP_PRODUCER_SECRET")
        .unwrap_or_else(|_| "GOLDSMP-PRODUCER-MASTER-SECRET-CHANGE-IN-PROD-2026".into())
}

/// Computes a component-upgrade-safe Device ID.
/// Anchored to the OS installation (`/etc/machine-id` or `/var/lib/dbus/machine-id`)
/// so upgrading CPU, RAM, GPU, or secondary disks does NOT invalidate the license,
/// while moving to another PC/VPS generates a different Device ID.
pub fn get_device_id(data_dir: &Path) -> String {
    let raw_id = std::fs::read_to_string("/etc/machine-id")
        .or_else(|_| std::fs::read_to_string("/var/lib/dbus/machine-id"))
        .map(|s| s.trim().to_string())
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            let fallback_file = data_dir.join(".device_id");
            if let Ok(existing) = std::fs::read_to_string(&fallback_file) {
                let trimmed = existing.trim().to_string();
                if !trimmed.is_empty() {
                    return trimmed;
                }
            }
            let generated = uuid::Uuid::new_v4().to_string();
            let _ = std::fs::write(&fallback_file, &generated);
            generated
        });

    let mut hasher = Sha256::new();
    hasher.update(b"goldsmp-device-v1:");
    hasher.update(raw_id.as_bytes());
    let digest = hasher.finalize();
    hex_encode(&digest[..16])
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02X}", b)).collect()
}

fn sign_key_body(body: &str) -> String {
    let mut mac = HmacSha256::new_from_slice(producer_secret().as_bytes())
        .expect("HMAC accepts any key length");
    mac.update(body.as_bytes());
    let res = mac.finalize().into_bytes();
    hex_encode(&res[..4])
}

pub fn hash_key(key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(key.trim().to_uppercase().as_bytes());
    hex_encode(&hasher.finalize())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicenseLease {
    pub key_masked: String,
    pub tier: String,         // "basic" | "full"
    pub max_instances: usize, // 4 for basic, 0 = unlimited for full
    pub device_id: String,
    pub activated_at: String,
    pub signature: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicenseStatus {
    pub active: bool,
    pub tier: String,         // "none" | "basic" | "full"
    pub max_instances: usize, // 4 for basic, 0 = unlimited for full
    pub device_id: String,
    pub key_masked: Option<String>,
    pub activated_at: Option<String>,
    pub reason: Option<String>,
    pub producer_enabled: bool,
    pub license_server_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IssuedLicense {
    pub key: String,
    pub tier: String,
    pub max_instances: usize,
    pub bound_device_id: Option<String>,
    pub activated_at: Option<String>,
    pub note: String,
    pub revoked: bool,
    pub created_at: String,
}

pub fn is_producer_enabled() -> bool {
    std::env::var("GOLDSMP_PRODUCER_MODE")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
        || std::env::var("GOLDSMP_PRODUCER_SECRET").is_ok()
}

fn mask_key(key: &str) -> String {
    let parts: Vec<&str> = key.trim().split('-').collect();
    if parts.len() >= 5 {
        format!("{}-{}-****-****-{}", parts[0], parts[1], parts[parts.len() - 1])
    } else if key.len() > 8 {
        format!("{}****{}", &key[..4], &key[key.len() - 4..])
    } else {
        "****".into()
    }
}

fn sign_lease(tier: &str, max_instances: usize, device_id: &str, activated_at: &str) -> String {
    let payload = format!("{}|{}|{}|{}", tier, max_instances, device_id, activated_at);
    let mut mac = HmacSha256::new_from_slice(producer_secret().as_bytes())
        .expect("HMAC accepts any key length");
    mac.update(payload.as_bytes());
    hex_encode(&mac.finalize().into_bytes())
}

pub fn get_license_status(db: &Database, data_dir: &Path) -> LicenseStatus {
    let current_device = get_device_id(data_dir);
    let server_url = std::env::var("GOLDSMP_LICENSE_SERVER_URL")
        .ok()
        .filter(|s| !s.trim().is_empty());

    let raw: Option<String> = {
        let conn = db.conn();
        conn.query_row(
            "SELECT value FROM kv_settings WHERE key = 'license_state'",
            [],
            |r| r.get(0),
        )
        .ok()
    };

    let Some(json_str) = raw else {
        return LicenseStatus {
            active: false,
            tier: "none".into(),
            max_instances: 0,
            device_id: current_device,
            key_masked: None,
            activated_at: None,
            reason: Some("Nessuna licenza attivata su questo dispositivo".into()),
            producer_enabled: is_producer_enabled(),
            license_server_url: server_url,
        };
    };

    let Ok(lease) = serde_json::from_str::<LicenseLease>(&json_str) else {
        return LicenseStatus {
            active: false,
            tier: "none".into(),
            max_instances: 0,
            device_id: current_device,
            key_masked: None,
            activated_at: None,
            reason: Some("Stato licenza corrotto: riattiva con una chiave valida".into()),
            producer_enabled: is_producer_enabled(),
            license_server_url: server_url,
        };
    };

    if lease.device_id != current_device {
        return LicenseStatus {
            active: false,
            tier: "none".into(),
            max_instances: 0,
            device_id: current_device,
            key_masked: Some(lease.key_masked),
            activated_at: Some(lease.activated_at),
            reason: Some(
                "Dispositivo cambiato: questa licenza è legata a un altro dispositivo. Acquista una nuova chiave."
                    .into(),
            ),
            producer_enabled: is_producer_enabled(),
            license_server_url: server_url,
        };
    }

    let expected_sig = sign_lease(
        &lease.tier,
        lease.max_instances,
        &lease.device_id,
        &lease.activated_at,
    );
    if lease.signature != expected_sig {
        return LicenseStatus {
            active: false,
            tier: "none".into(),
            max_instances: 0,
            device_id: current_device,
            key_masked: Some(lease.key_masked),
            activated_at: Some(lease.activated_at),
            reason: Some("Firma licenza non valida".into()),
            producer_enabled: is_producer_enabled(),
            license_server_url: server_url,
        };
    }

    LicenseStatus {
        active: true,
        tier: lease.tier,
        max_instances: lease.max_instances,
        device_id: current_device,
        key_masked: Some(lease.key_masked),
        activated_at: Some(lease.activated_at),
        reason: None,
        producer_enabled: is_producer_enabled(),
        license_server_url: server_url,
    }
}

/// Producer: generates a new single-use license key for `basic` (4 instances) or `full` (unlimited).
/// If `target_device_id` is provided, the key signature is cryptographically locked to that device even 100% offline.
pub fn producer_generate_key(
    db: &Database,
    tier: &str,
    note: &str,
    target_device_id: Option<&str>,
) -> Result<IssuedLicense, String> {
    let norm_tier = match tier.trim().to_lowercase().as_str() {
        "basic" => "basic",
        "full" => "full",
        _ => return Err("Tier non valido: usa 'basic' (max 4 istanze) o 'full' (illimitate)".into()),
    };
    let max_instances: usize = if norm_tier == "basic" { 4 } else { 0 };
    let mut rng = rand::thread_rng();
    let part1: u32 = rng.gen();
    let part2: u32 = rng.gen();
    let target_dev = target_device_id
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty());

    let body = format!(
        "GSMP-{}-{:08X}-{:08X}",
        norm_tier.to_uppercase(),
        part1,
        part2
    );
    let sig_input = if let Some(ref dev) = target_dev {
        format!("{}@{}", body, dev)
    } else {
        body.clone()
    };
    let sig = sign_key_body(&sig_input);
    let key = format!("{}-{}", body, sig);
    let now = Utc::now().to_rfc3339();

    let conn = db.conn();
    conn.execute(
        "INSERT INTO issued_licenses (key, tier, max_instances, bound_device_id, activated_at, note, revoked, created_at)
         VALUES (?1, ?2, ?3, ?4, NULL, ?5, 0, ?6)",
        params![key, norm_tier, max_instances as i64, target_dev, note.trim(), now],
    )
    .map_err(|e| e.to_string())?;

    Ok(IssuedLicense {
        key,
        tier: norm_tier.into(),
        max_instances,
        bound_device_id: target_dev,
        activated_at: None,
        note: note.trim().into(),
        revoked: false,
        created_at: now,
    })
}

pub fn producer_list_keys(db: &Database) -> Vec<IssuedLicense> {
    let conn = db.conn();
    let mut stmt = conn
        .prepare(
            "SELECT key, tier, max_instances, bound_device_id, activated_at, note, revoked, created_at
             FROM issued_licenses ORDER BY created_at DESC",
        )
        .unwrap();
    stmt.query_map([], |r| {
        Ok(IssuedLicense {
            key: r.get(0)?,
            tier: r.get(1)?,
            max_instances: r.get::<_, i64>(2)? as usize,
            bound_device_id: r.get(3)?,
            activated_at: r.get(4)?,
            note: r.get(5)?,
            revoked: r.get::<_, i64>(6)? != 0,
            created_at: r.get(7)?,
        })
    })
    .unwrap()
    .filter_map(|r| r.ok())
    .collect()
}

pub fn producer_revoke_key(db: &Database, key: &str) -> Result<(), String> {
    let conn = db.conn();
    let changed = conn
        .execute(
            "UPDATE issued_licenses SET revoked = 1 WHERE key = ?1",
            params![key.trim().to_uppercase()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("Chiave non trovata".into());
    }
    Ok(())
}

/// Producer endpoint: validates a single-use key and binds it permanently to `device_id`.
pub fn producer_activate_for_device(
    db: &Database,
    raw_key: &str,
    device_id: &str,
) -> Result<(String, usize, String), String> {
    let key = raw_key.trim().to_uppercase();
    let conn = db.conn();
    let row: Option<(String, i64, Option<String>, i64)> = conn
        .query_row(
            "SELECT tier, max_instances, bound_device_id, revoked FROM issued_licenses WHERE key = ?1",
            params![key],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .ok();

    let Some((tier, max_inst, bound_dev, revoked)) = row else {
        return Err("Chiave di licenza inesistente o non riconosciuta dal produttore".into());
    };
    if revoked != 0 {
        return Err("Questa chiave di licenza è stata revocata dal produttore".into());
    }
    if let Some(existing_dev) = bound_dev {
        if existing_dev != device_id {
            return Err(
                "Chiave già utilizzata su un altro dispositivo! Ogni chiave è monouso: acquista una nuova chiave."
                    .into(),
            );
        }
    }
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE issued_licenses SET bound_device_id = ?1, activated_at = COALESCE(activated_at, ?2) WHERE key = ?3",
        params![device_id, now, key],
    )
    .map_err(|e| e.to_string())?;

    Ok((tier, max_inst as usize, now))
}

/// Consumer activation: verifies via remote License Server (if configured) or local Producer DB / signed key,
/// enforces single-use per key, and binds the lease to `device_id`.
pub async fn activate_license_key(
    db: &Database,
    http: &reqwest::Client,
    data_dir: &Path,
    raw_key: &str,
) -> Result<LicenseStatus, String> {
    let key = raw_key.trim().to_uppercase();
    if key.is_empty() {
        return Err("Inserisci una chiave di licenza valida".into());
    }
    let device_id = get_device_id(data_dir);
    let key_h = hash_key(&key);

    // Check local anti-replay table
    {
        let conn = db.conn();
        if let Ok(prev_dev) = conn.query_row::<String, _, _>(
            "SELECT device_id FROM used_license_keys WHERE key_hash = ?1",
            params![key_h],
            |r| r.get(0),
        ) {
            if prev_dev != device_id {
                return Err(
                    "Chiave già usata su un altro dispositivo: acquista una nuova chiave dal produttore."
                        .into(),
                );
            }
        }
    }

    let (tier, max_instances, activated_at) =
        if std::env::var("GOLDSMP_LICENSE_PROVIDER")
            .map(|v| v.eq_ignore_ascii_case("lemonsqueezy"))
            .unwrap_or(false)
            || !key.starts_with("GSMP-")
        {
            activate_via_lemonsqueezy(http, &key, &device_id).await?
        } else if let Ok(server_url) = std::env::var("GOLDSMP_LICENSE_SERVER_URL") {
            let url = format!(
                "{}/api/producer/activate",
                server_url.trim().trim_end_matches('/')
            );
            let resp = http
                .post(&url)
                .json(&serde_json::json!({
                    "key": key,
                    "device_id": device_id,
                }))
                .send()
                .await
                .map_err(|e| format!("Impossibile contattare il Server Licenze: {}", e))?;

            if !resp.status().is_success() {
                let err_txt = resp.text().await.unwrap_or_default();
                return Err(if err_txt.is_empty() {
                    "Attivazione rifiutata dal Server Licenze".into()
                } else {
                    err_txt
                });
            }
            let val: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            (
                val.get("tier")
                    .and_then(|v| v.as_str())
                    .unwrap_or("basic")
                    .to_string(),
                val.get("max_instances")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(4) as usize,
                val.get("activated_at")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| Utc::now().to_rfc3339()),
            )
        } else {
            // Check local issued_licenses table first (Producer / All-in-one)
            let in_local_db: bool = {
                let conn = db.conn();
                conn.query_row(
                    "SELECT COUNT(*) FROM issued_licenses WHERE key = ?1",
                    params![key],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
                    > 0
            };

            if in_local_db {
                producer_activate_for_device(db, &key, &device_id)?
            } else {
                // Verify offline HMAC-signed key format: GSMP-<TIER>-<HEX1>-<HEX2>-<SIG>
                let parts: Vec<&str> = key.split('-').collect();
                if parts.len() != 5 || parts[0] != "GSMP" {
                    return Err("Formato chiave non valido".into());
                }
                let tier_str = match parts[1] {
                    "BASIC" => "basic",
                    "FULL" => "full",
                    _ => return Err("Tier chiave non riconosciuto".into()),
                };
                let body = format!("{}-{}-{}-{}", parts[0], parts[1], parts[2], parts[3]);
                let expected_generic = sign_key_body(&body);
                let expected_bound = sign_key_body(&format!("{}@{}", body, device_id));
                if parts[4] != expected_generic && parts[4] != expected_bound {
                    return Err("Chiave di licenza non valida o legata a un altro ID Dispositivo".into());
                }
                let max_inst = if tier_str == "basic" { 4 } else { 0 };
                (tier_str.to_string(), max_inst, Utc::now().to_rfc3339())
            }
        };

    let lease = LicenseLease {
        key_masked: mask_key(&key),
        tier: tier.clone(),
        max_instances,
        device_id: device_id.clone(),
        activated_at: activated_at.clone(),
        signature: sign_lease(&tier, max_instances, &device_id, &activated_at),
    };

    {
        let conn = db.conn();
        conn.execute(
            "INSERT OR REPLACE INTO used_license_keys (key_hash, device_id, activated_at) VALUES (?1, ?2, ?3)",
            params![key_h, device_id, activated_at],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO kv_settings (key, value) VALUES ('license_state', ?1)",
            params![serde_json::to_string(&lease).unwrap()],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(get_license_status(db, data_dir))
}

async fn activate_via_lemonsqueezy(
    http: &reqwest::Client,
    key: &str,
    device_id: &str,
) -> Result<(String, usize, String), String> {
    let resp = http
        .post("https://api.lemonsqueezy.com/v1/licenses/activate")
        .header("Accept", "application/json")
        .form(&[("license_key", key), ("instance_name", device_id)])
        .send()
        .await
        .map_err(|e| format!("Impossibile contattare LemonSqueezy: {}", e))?;

    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Risposta LemonSqueezy non valida: {}", e))?;

    let activated = val.get("activated").and_then(|v| v.as_bool()).unwrap_or(false);
    if !activated {
        let err_msg = val
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("Chiave LemonSqueezy non valida o limite attivazioni raggiunto");
        return Err(err_msg.to_string());
    }

    if let Ok(expected_store) = std::env::var("GOLDSMP_LEMON_STORE_ID") {
        let store_id = val
            .pointer("/meta/store_id")
            .and_then(|v| v.as_u64())
            .map(|n| n.to_string())
            .unwrap_or_default();
        if !expected_store.trim().is_empty() && store_id != expected_store.trim() {
            return Err("Questa chiave non appartiene allo store GOLDSMP ufficiale".into());
        }
    }

    let variant_id = val
        .pointer("/meta/variant_id")
        .and_then(|v| v.as_u64())
        .map(|n| n.to_string())
        .unwrap_or_default();
    let variant_name = val
        .pointer("/meta/variant_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();
    let product_name = val
        .pointer("/meta/product_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();

    let is_basic = std::env::var("GOLDSMP_LEMON_BASIC_VARIANT_ID")
        .map(|v| !v.trim().is_empty() && v.trim() == variant_id)
        .unwrap_or(false)
        || variant_name.contains("basic")
        || product_name.contains("basic");

    let (tier, max_inst) = if is_basic {
        ("basic".to_string(), 4usize)
    } else {
        ("full".to_string(), 0usize)
    };

    Ok((tier, max_inst, Utc::now().to_rfc3339()))
}
