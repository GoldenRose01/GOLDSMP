use crate::db::Database;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use ed25519_dalek::{Signature, VerifyingKey};
use hmac::{Hmac, Mac};
use rand::Rng;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

type HmacSha256 = Hmac<Sha256>;

const EMBEDDED_LICENSE_PUBKEY: Option<&str> = option_env!("GOLDSMP_LICENSE_PUBKEY");
const EMBEDDED_LICENSE_SERVER_URL: Option<&str> = option_env!("GOLDSMP_LICENSE_SERVER_URL");

fn producer_secret() -> String {
    std::env::var("GOLDSMP_PRODUCER_SECRET").unwrap_or_default()
}

fn hex_decode(s: &str) -> Result<Vec<u8>, String> {
    let s = s.trim();
    if s.len() % 2 != 0 {
        return Err("Lunghezza esadecimale non valida".into());
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|_| "Carattere hex non valido".into()))
        .collect()
}

fn get_ed25519_verifying_key() -> Option<VerifyingKey> {
    let hex_key = std::env::var("GOLDSMP_LICENSE_PUBKEY")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| EMBEDDED_LICENSE_PUBKEY.map(String::from))?;
    let bytes = hex_decode(&hex_key).ok()?;
    let arr: [u8; 32] = bytes.try_into().ok()?;
    VerifyingKey::from_bytes(&arr).ok()
}

fn get_license_server_url() -> Option<String> {
    std::env::var("GOLDSMP_LICENSE_SERVER_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            EMBEDDED_LICENSE_SERVER_URL
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
}

fn get_or_create_lease_secret(db: &Database) -> String {
    let conn = db.conn();
    if let Ok(existing) = conn.query_row::<String, _, _>(
        "SELECT value FROM kv_settings WHERE key = 'lease_hmac_key'",
        [],
        |r| r.get(0),
    ) {
        if !existing.is_empty() {
            return existing;
        }
    }
    let bytes: [u8; 32] = rand::thread_rng().gen();
    let generated = hex_encode(&bytes);
    let _ = conn.execute(
        "INSERT OR REPLACE INTO kv_settings (key, value) VALUES ('lease_hmac_key', ?1)",
        params![generated],
    );
    generated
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
    pub tier: String,         // "basic" | "full" | "node"
    pub max_instances: usize, // 4 for basic, 0 = unlimited for full/node
    pub device_id: String,
    pub activated_at: String,
    #[serde(default)]
    pub sig_type: Option<String>, // "ed25519" | None (legacy local HMAC)
    pub signature: String,
}

fn canonical_ed25519_payload(lease: &LicenseLease) -> String {
    format!(
        "v1|{}|{}|{}|{}|{}",
        lease.tier, lease.max_instances, lease.device_id, lease.activated_at, lease.key_masked
    )
}

fn verify_ed25519_lease(lease: &LicenseLease) -> Result<(), String> {
    let Some(vk) = get_ed25519_verifying_key() else {
        return Err("Chiave pubblica Ed25519 non configurata nel binario (GOLDSMP_LICENSE_PUBKEY)".into());
    };
    let sig_bytes = hex_decode(&lease.signature)
        .map_err(|_| "Formato firma Ed25519 non valido".to_string())?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "Lunghezza firma Ed25519 non valida (attesi 64 byte)".to_string())?;
    let sig = Signature::from_bytes(&sig_arr);
    let payload = canonical_ed25519_payload(lease);
    vk.verify_strict(payload.as_bytes(), &sig)
        .map_err(|_| "Firma crittografica Ed25519 non valida o manomessa".to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicenseStatus {
    pub active: bool,
    pub tier: String,         // "none" | "basic" | "full" | "node"
    pub max_instances: usize, // 4 for basic, 0 = unlimited for full/node
    pub device_id: String,
    pub key_masked: Option<String>,
    pub activated_at: Option<String>,
    pub reason: Option<String>,
    pub producer_enabled: bool,
    pub license_server_url: Option<String>,
    pub node_connected: bool,
    pub connected_controller: Option<String>,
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

fn sign_lease(
    db: &Database,
    tier: &str,
    max_instances: usize,
    device_id: &str,
    activated_at: &str,
) -> String {
    let secret = get_or_create_lease_secret(db);
    let payload = format!("{}|{}|{}|{}", tier, max_instances, device_id, activated_at);
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .expect("HMAC accepts any key length");
    mac.update(payload.as_bytes());
    hex_encode(&mac.finalize().into_bytes())
}

pub fn is_license_required() -> bool {
    if cfg!(feature = "pro") {
        return true;
    }
    std::env::var("GOLDSMP_REQUIRE_LICENSE")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

pub fn get_license_status(db: &Database, data_dir: &Path) -> LicenseStatus {
    let current_device = get_device_id(data_dir);
    let server_url = get_license_server_url();

    let mut raw: Option<String> = {
        let conn = db.conn();
        conn.query_row(
            "SELECT value FROM kv_settings WHERE key = 'license_state'",
            [],
            |r| r.get(0),
        )
        .ok()
    };

    // Air-gapped LAN / Dev .env convenience: check data_dir/license.lic or GOLDSMP_LICENSE_TOKEN
    if raw.is_none() {
        let token_candidate = std::fs::read_to_string(data_dir.join("license.lic"))
            .ok()
            .or_else(|| {
                std::env::var("GOLDSMP_LICENSE_TOKEN")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
            });
        if let Some(token_str) = token_candidate {
            if let Ok(lease) = parse_and_verify_offline_token(&token_str, &current_device) {
                let serialized = serde_json::to_string(&lease).unwrap_or_default();
                let conn = db.conn();
                let _ = conn.execute(
                    "INSERT OR REPLACE INTO kv_settings (key, value) VALUES ('license_state', ?1)",
                    params![serialized],
                );
                raw = Some(serialized);
            }
        }
    }

    let Some(json_str) = raw else {
        if !is_license_required() {
            return LicenseStatus {
                active: true,
                tier: "full".into(),
                max_instances: 0,
                device_id: current_device,
                key_masked: Some("TEST-MODE".into()),
                activated_at: None,
                reason: None,
                producer_enabled: is_producer_enabled(),
                license_server_url: server_url,
                node_connected: true,
                connected_controller: None,
            };
        }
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
            node_connected: false,
            connected_controller: None,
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
            node_connected: false,
            connected_controller: None,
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
            node_connected: false,
            connected_controller: None,
        };
    }

    let sig_valid = if lease.sig_type.as_deref() == Some("ed25519") {
        verify_ed25519_lease(&lease)
    } else if get_ed25519_verifying_key().is_some() {
        Err("È richiesta una licenza firmata Ed25519".into())
    } else {
        let expected_sig = sign_lease(
            db,
            &lease.tier,
            lease.max_instances,
            &lease.device_id,
            &lease.activated_at,
        );
        if lease.signature == expected_sig {
            Ok(())
        } else {
            Err("Firma licenza non valida".into())
        }
    };

    if let Err(err_msg) = sig_valid {
        return LicenseStatus {
            active: false,
            tier: "none".into(),
            max_instances: 0,
            device_id: current_device,
            key_masked: Some(lease.key_masked),
            activated_at: Some(lease.activated_at),
            reason: Some(err_msg),
            producer_enabled: is_producer_enabled(),
            license_server_url: server_url,
            node_connected: false,
            connected_controller: None,
        };
    }

    let (node_connected, connected_controller) = if lease.tier == "node" {
        crate::nodes::get_controller_link_status(db)
    } else {
        (true, None)
    };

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
        node_connected,
        connected_controller,
    }
}

/// Verifies that the license is active AND, if it is a `node` license,
/// that it is currently connected to a `full` controller server.
pub fn ensure_functional(db: &Database, data_dir: &Path) -> Result<LicenseStatus, String> {
    let lic = get_license_status(db, data_dir);
    if !lic.active {
        return Err(
            "Licenza non attiva su questo dispositivo. Attiva una chiave Basic, Full o Node."
                .into(),
        );
    }
    if lic.tier == "node" && !lic.node_connected {
        return Err(
            "Licenza NODE non connessa a un server FULL: tutte le funzionalità sono disabilitate finché un Controller FULL non collega questo nodo."
                .into(),
        );
    }
    Ok(lic)
}

fn parse_and_verify_offline_token(raw_token: &str, current_device: &str) -> Result<LicenseLease, String> {
    let trimmed = raw_token.trim();
    if trimmed.is_empty() {
        return Err("Token di licenza offline vuoto".into());
    }
    let json_str = if let Some(b64) = trimmed.strip_prefix("GSMP1.") {
        let decoded = URL_SAFE_NO_PAD
            .decode(b64.trim())
            .map_err(|_| "Token GSMP1 malformato (Base64 non valido)".to_string())?;
        String::from_utf8(decoded).map_err(|_| "Token GSMP1 non UTF-8".to_string())?
    } else {
        trimmed.to_string()
    };

    let mut lease: LicenseLease = serde_json::from_str(&json_str)
        .map_err(|_| "Formato licenza offline non riconosciuto".to_string())?;
    lease.sig_type = Some("ed25519".into());

    let dev_wildcard_ok = !cfg!(feature = "pro") && lease.device_id == "*";
    if lease.device_id != current_device && !dev_wildcard_ok {
        return Err(format!(
            "Questa licenza è legata al dispositivo {}, ma questo server è {}",
            lease.device_id, current_device
        ));
    }

    verify_ed25519_lease(&lease)?;
    Ok(lease)
}

pub fn import_offline_license(
    db: &Database,
    data_dir: &Path,
    raw_token: &str,
) -> Result<LicenseStatus, String> {
    let current_device = get_device_id(data_dir);
    let lease = parse_and_verify_offline_token(raw_token, &current_device)?;

    let serialized = serde_json::to_string(&lease).map_err(|e| e.to_string())?;
    {
        let conn = db.conn();
        conn.execute(
            "INSERT OR REPLACE INTO kv_settings (key, value) VALUES ('license_state', ?1)",
            params![serialized],
        )
        .map_err(|e| e.to_string())?;
    }
    let _ = std::fs::write(data_dir.join("license.lic"), raw_token.trim());
    Ok(get_license_status(db, data_dir))
}

/// Producer: generates a new single-use license key for `basic` (4 instances), `full` (unlimited), or `node` (worker node linked to a full server).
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
        "node" => "node",
        _ => {
            return Err(
                "Tier non valido: usa 'basic' (max 4 istanze), 'full' (illimitate) o 'node' (nodo collegato a server full)"
                    .into(),
            )
        }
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

    let lease = if let Some(server_url) = get_license_server_url() {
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
        let tier = val
            .get("tier")
            .and_then(|v| v.as_str())
            .unwrap_or("basic")
            .to_string();
        let max_instances = val
            .get("max_instances")
            .and_then(|v| v.as_u64())
            .unwrap_or(4) as usize;
        let activated_at = val
            .get("activated_at")
            .and_then(|v| v.as_str())
            .map(String::from)
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        let key_masked = val
            .get("key_masked")
            .and_then(|v| v.as_str())
            .map(String::from)
            .unwrap_or_else(|| mask_key(&key));

        if val.get("sig_type").and_then(|v| v.as_str()) == Some("ed25519") {
            let signature = val
                .get("signature")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Risposta server licenze priva di firma Ed25519".to_string())?
                .to_string();
            let ed_lease = LicenseLease {
                key_masked,
                tier,
                max_instances,
                device_id: device_id.clone(),
                activated_at,
                sig_type: Some("ed25519".into()),
                signature,
            };
            verify_ed25519_lease(&ed_lease)?;
            ed_lease
        } else {
            LicenseLease {
                key_masked,
                tier: tier.clone(),
                max_instances,
                device_id: device_id.clone(),
                activated_at: activated_at.clone(),
                sig_type: None,
                signature: sign_lease(db, &tier, max_instances, &device_id, &activated_at),
            }
        }
    } else {
        // Direct LemonSqueezy API fallback (when no Cloudflare Worker URL is configured)
        let (tier, max_instances, activated_at) =
            activate_via_lemonsqueezy(http, &key, &device_id).await?;
        LicenseLease {
            key_masked: mask_key(&key),
            tier: tier.clone(),
            max_instances,
            device_id: device_id.clone(),
            activated_at: activated_at.clone(),
            sig_type: None,
            signature: sign_lease(db, &tier, max_instances, &device_id, &activated_at),
        }
    };

    let activated_at = lease.activated_at.clone();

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

    let _ = std::fs::remove_file(data_dir.join("license.lic"));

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

    let is_node = std::env::var("GOLDSMP_LEMON_NODE_VARIANT_ID")
        .map(|v| !v.trim().is_empty() && v.trim() == variant_id)
        .unwrap_or(false)
        || variant_name.contains("node")
        || product_name.contains("node");

    let is_basic = std::env::var("GOLDSMP_LEMON_BASIC_VARIANT_ID")
        .map(|v| !v.trim().is_empty() && v.trim() == variant_id)
        .unwrap_or(false)
        || variant_name.contains("basic")
        || product_name.contains("basic");

    let (tier, max_inst) = if is_node {
        ("node".to_string(), 0usize)
    } else if is_basic {
        ("basic".to_string(), 4usize)
    } else {
        ("full".to_string(), 0usize)
    };

    Ok((tier, max_inst, Utc::now().to_rfc3339()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn test_ed25519_offline_token_verify_and_tamper_reject() {
        let sk_bytes: [u8; 32] = [7u8; 32];
        let signing_key = SigningKey::from_bytes(&sk_bytes);
        let pub_hex = hex_encode(signing_key.verifying_key().as_bytes());
        std::env::set_var("GOLDSMP_LICENSE_PUBKEY", &pub_hex);

        let device_id = "ABCDEF1234567890ABCDEF1234567890";
        let mut lease = LicenseLease {
            key_masked: "GSMP-FULL-****-****-1234".into(),
            tier: "full".into(),
            max_instances: 0,
            device_id: device_id.into(),
            activated_at: "2026-12-02T10:00:00Z".into(),
            sig_type: Some("ed25519".into()),
            signature: String::new(),
        };
        let payload = canonical_ed25519_payload(&lease);
        let sig = signing_key.sign(payload.as_bytes());
        lease.signature = hex_encode(&sig.to_bytes());

        let token = format!(
            "GSMP1.{}",
            URL_SAFE_NO_PAD.encode(serde_json::to_string(&lease).unwrap().as_bytes())
        );

        // Valid device & signature
        let parsed = parse_and_verify_offline_token(&token, device_id).expect("valid token");
        assert_eq!(parsed.tier, "full");

        // Cloned to another LAN server (different device_id) -> rejected
        assert!(parse_and_verify_offline_token(&token, "OTHERDEVICE").is_err());

        // Tampered tier without re-signing -> rejected
        let mut tampered = lease.clone();
        tampered.max_instances = 999;
        let tampered_token = format!(
            "GSMP1.{}",
            URL_SAFE_NO_PAD.encode(serde_json::to_string(&tampered).unwrap().as_bytes())
        );
        assert!(parse_and_verify_offline_token(&tampered_token, device_id).is_err());
    }

    #[test]
    fn test_node_tier_requires_full_controller_connection() {
        let sk_bytes: [u8; 32] = [7u8; 32];
        let signing_key = SigningKey::from_bytes(&sk_bytes);
        let pub_hex = hex_encode(signing_key.verifying_key().as_bytes());
        std::env::set_var("GOLDSMP_LICENSE_PUBKEY", &pub_hex);

        let tmp_dir = std::env::temp_dir().join(format!("goldsmp_node_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let db = Database::open(&tmp_dir.join("test.db")).unwrap();
        let device_id = get_device_id(&tmp_dir);

        let mut lease = LicenseLease {
            key_masked: "GSMP-NODE-****-****-5678".into(),
            tier: "node".into(),
            max_instances: 0,
            device_id: device_id.clone(),
            activated_at: "2026-12-04T10:00:00Z".into(),
            sig_type: Some("ed25519".into()),
            signature: String::new(),
        };
        let payload = canonical_ed25519_payload(&lease);
        let sig = signing_key.sign(payload.as_bytes());
        lease.signature = hex_encode(&sig.to_bytes());

        let token = format!(
            "GSMP1.{}",
            URL_SAFE_NO_PAD.encode(serde_json::to_string(&lease).unwrap().as_bytes())
        );

        let st = import_offline_license(&db, &tmp_dir, &token).expect("import node license");
        assert!(st.active);
        assert_eq!(st.tier, "node");
        assert!(!st.node_connected);
        // Without FULL controller connection, ensure_functional must fail
        assert!(ensure_functional(&db, &tmp_dir).is_err());

        // Non-full controller heartbeat must NOT unlock node
        crate::nodes::record_controller_heartbeat(&db, "CTRL1", Some("BasicSrv"), "basic");
        assert!(ensure_functional(&db, &tmp_dir).is_err());

        // FULL controller heartbeat unlocks node
        crate::nodes::record_controller_heartbeat(&db, "CTRL2", Some("MainFull"), "full");
        let st_ok = ensure_functional(&db, &tmp_dir).expect("node connected to full");
        assert!(st_ok.node_connected);
        assert_eq!(st_ok.connected_controller.as_deref(), Some("MainFull"));

        // Disconnecting revokes functionality again
        crate::nodes::clear_controller_link(&db);
        assert!(ensure_functional(&db, &tmp_dir).is_err());

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}

