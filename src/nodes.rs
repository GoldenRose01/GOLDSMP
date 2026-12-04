use crate::analytics::get_host_system_info;
use crate::db::Database;
use crate::license::get_device_id;
use crate::models::Instance;
use crate::process_manager::ProcessManager;
use chrono::Utc;
use rand::Rng;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeSelfConfig {
    pub role: String, // "controller" | "agent"
    pub node_name: String,
    pub pairing_token: String,
}

impl Default for NodeSelfConfig {
    fn default() -> Self {
        let hostname = sysinfo::System::host_name().unwrap_or_else(|| "GOLDSMP-Node".into());
        Self {
            role: std::env::var("GOLDSMP_NODE_ROLE").unwrap_or_else(|_| "controller".into()),
            node_name: std::env::var("GOLDSMP_NODE_NAME").unwrap_or(hostname),
            pairing_token: generate_pairing_token(),
        }
    }
}

pub fn generate_pairing_token() -> String {
    let mut rng = rand::thread_rng();
    let bytes: [u8; 16] = rng.gen();
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

pub fn load_self_config(db: &Database) -> NodeSelfConfig {
    let raw: Option<String> = {
        let conn = db.conn();
        conn.query_row(
            "SELECT value FROM kv_settings WHERE key = 'node_self_config'",
            [],
            |r| r.get(0),
        )
        .ok()
    };
    if let Some(s) = raw {
        if let Ok(cfg) = serde_json::from_str::<NodeSelfConfig>(&s) {
            return cfg;
        }
    }
    let def = NodeSelfConfig::default();
    save_self_config(db, &def);
    def
}

pub fn save_self_config(db: &Database, cfg: &NodeSelfConfig) {
    let conn = db.conn();
    let _ = conn.execute(
        "INSERT OR REPLACE INTO kv_settings (key, value) VALUES ('node_self_config', ?1)",
        params![serde_json::to_string(cfg).unwrap()],
    );
}

const CONTROLLER_HEARTBEAT_TTL_SECS: i64 = 300;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ControllerLinkState {
    pub connected: bool,
    pub controller_device_id: Option<String>,
    pub controller_name: Option<String>,
    pub controller_tier: Option<String>,
    pub last_heartbeat_at: Option<String>,
}

pub fn record_controller_heartbeat(
    db: &Database,
    controller_device_id: &str,
    controller_name: Option<&str>,
    controller_tier: &str,
) {
    if controller_tier != "full" || controller_device_id.trim().is_empty() {
        return;
    }
    let state = ControllerLinkState {
        connected: true,
        controller_device_id: Some(controller_device_id.trim().to_string()),
        controller_name: controller_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        controller_tier: Some("full".to_string()),
        last_heartbeat_at: Some(Utc::now().to_rfc3339()),
    };
    let conn = db.conn();
    let _ = conn.execute(
        "INSERT OR REPLACE INTO kv_settings (key, value) VALUES ('node_controller_link', ?1)",
        params![serde_json::to_string(&state).unwrap_or_default()],
    );
}

pub fn clear_controller_link(db: &Database) {
    let conn = db.conn();
    let _ = conn.execute(
        "DELETE FROM kv_settings WHERE key = 'node_controller_link'",
        [],
    );
}

pub fn get_controller_link_status(db: &Database) -> (bool, Option<String>) {
    let raw: Option<String> = {
        let conn = db.conn();
        conn.query_row(
            "SELECT value FROM kv_settings WHERE key = 'node_controller_link'",
            [],
            |r| r.get(0),
        )
        .ok()
    };
    let Some(s) = raw else {
        return (false, None);
    };
    let Ok(link) = serde_json::from_str::<ControllerLinkState>(&s) else {
        return (false, None);
    };
    if !link.connected || link.controller_tier.as_deref() != Some("full") {
        return (false, None);
    }
    let Some(ts) = link.last_heartbeat_at.as_deref() else {
        return (false, None);
    };
    let Ok(dt) = chrono::DateTime::parse_from_rfc3339(ts) else {
        return (false, None);
    };
    let age = Utc::now().signed_duration_since(dt.with_timezone(&Utc)).num_seconds();
    if age > CONTROLLER_HEARTBEAT_TTL_SECS {
        return (false, None);
    }
    let label = link
        .controller_name
        .filter(|n| !n.is_empty())
        .or(link.controller_device_id);
    (true, label)
}

#[derive(Debug, Clone)]
pub struct ControllerIdentity {
    pub tier: String,
    pub device_id: String,
    pub node_name: String,
}

pub fn get_full_controller_identity(db: &Database, data_dir: &Path) -> Option<ControllerIdentity> {
    let lic = crate::license::get_license_status(db, data_dir);
    if !lic.active || lic.tier != "full" {
        return None;
    }
    let cfg = load_self_config(db);
    Some(ControllerIdentity {
        tier: "full".into(),
        device_id: lic.device_id,
        node_name: cfg.node_name,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinkedNodeRecord {
    pub id: String,
    pub name: String,
    pub url: String,
    pub pairing_token: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeOverview {
    pub id: String,
    pub name: String,
    pub url: String,
    pub role: String,       // "controller" | "agent"
    pub is_primary: bool,
    pub online: bool,
    pub device_id: String,
    pub cpu_usage_percent: f32,
    pub used_memory_mb: u64,
    pub total_memory_mb: u64,
    pub instances_count: usize,
    pub running_count: usize,
    pub instances: Vec<Instance>,
    pub error: Option<String>,
}

pub fn list_linked_nodes(db: &Database) -> Vec<LinkedNodeRecord> {
    let conn = db.conn();
    let mut stmt = conn
        .prepare("SELECT id, name, url, pairing_token, created_at FROM linked_nodes ORDER BY created_at ASC")
        .unwrap();
    stmt.query_map([], |r| {
        Ok(LinkedNodeRecord {
            id: r.get(0)?,
            name: r.get(1)?,
            url: r.get(2)?,
            pairing_token: r.get(3)?,
            created_at: r.get(4)?,
        })
    })
    .unwrap()
    .filter_map(|r| r.ok())
    .collect()
}

pub fn add_linked_node(
    db: &Database,
    name: &str,
    url: &str,
    pairing_token: &str,
) -> Result<LinkedNodeRecord, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let clean_url = url.trim().trim_end_matches('/').to_string();
    let now = Utc::now().to_rfc3339();
    let conn = db.conn();
    conn.execute(
        "INSERT INTO linked_nodes (id, name, url, pairing_token, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, name.trim(), clean_url, pairing_token.trim(), now],
    )
    .map_err(|e| e.to_string())?;
    Ok(LinkedNodeRecord {
        id,
        name: name.trim().to_string(),
        url: clean_url,
        pairing_token: pairing_token.trim().to_string(),
        created_at: now,
    })
}

pub fn delete_linked_node(db: &Database, id: &str) -> Result<(), String> {
    let conn = db.conn();
    conn.execute("DELETE FROM linked_nodes WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn build_local_node_overview(
    db: &Database,
    pm: &ProcessManager,
    data_dir: &Path,
) -> NodeOverview {
    let self_cfg = load_self_config(db);
    let host = get_host_system_info();
    let instances = pm.list_instances();
    let running_count = instances.iter().filter(|i| i.status == "running").count();
    NodeOverview {
        id: "local".into(),
        name: self_cfg.node_name,
        url: "local".into(),
        role: self_cfg.role.clone(),
        is_primary: self_cfg.role == "controller",
        online: true,
        device_id: get_device_id(data_dir),
        cpu_usage_percent: host.cpu_usage_percent,
        used_memory_mb: host.used_memory_mb,
        total_memory_mb: host.total_memory_mb,
        instances_count: instances.len(),
        running_count,
        instances,
        error: None,
    }
}

pub async fn fetch_remote_node_overview(
    http: &reqwest::Client,
    rec: LinkedNodeRecord,
    controller: Option<&ControllerIdentity>,
) -> NodeOverview {
    let info_url = format!("{}/api/node/info", rec.url);
    let inst_url = format!("{}/api/node/instances", rec.url);

    let mut info_req = http
        .get(&info_url)
        .header("X-GOLDSMP-Node-Token", &rec.pairing_token)
        .timeout(std::time::Duration::from_secs(4));
    if let Some(ctrl) = controller {
        info_req = info_req
            .header("X-GOLDSMP-Controller-Tier", &ctrl.tier)
            .header("X-GOLDSMP-Controller-Device-Id", &ctrl.device_id)
            .header("X-GOLDSMP-Controller-Name", &ctrl.node_name);
    }
    let info_fut = info_req.send();
    let inst_fut = http
        .get(&inst_url)
        .header("X-GOLDSMP-Node-Token", &rec.pairing_token)
        .timeout(std::time::Duration::from_secs(4))
        .send();

    let (info_res, inst_res) = tokio::join!(info_fut, inst_fut);

    match (info_res, inst_res) {
        (Ok(ir), Ok(sr)) if ir.status().is_success() && sr.status().is_success() => {
            let info_json = ir.json::<serde_json::Value>().await.unwrap_or_default();
            let instances = sr.json::<Vec<Instance>>().await.unwrap_or_default();
            let running_count = instances.iter().filter(|i| i.status == "running").count();
            NodeOverview {
                id: rec.id,
                name: rec.name,
                url: rec.url,
                role: info_json
                    .get("role")
                    .and_then(|v| v.as_str())
                    .unwrap_or("agent")
                    .to_string(),
                is_primary: false,
                online: true,
                device_id: info_json
                    .get("device_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                cpu_usage_percent: info_json
                    .get("cpu_usage_percent")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0) as f32,
                used_memory_mb: info_json
                    .get("used_memory_mb")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
                total_memory_mb: info_json
                    .get("total_memory_mb")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
                instances_count: instances.len(),
                running_count,
                instances,
                error: None,
            }
        }
        (Ok(ir), _) if !ir.status().is_success() => NodeOverview {
            id: rec.id,
            name: rec.name,
            url: rec.url,
            role: "agent".into(),
            is_primary: false,
            online: false,
            device_id: String::new(),
            cpu_usage_percent: 0.0,
            used_memory_mb: 0,
            total_memory_mb: 0,
            instances_count: 0,
            running_count: 0,
            instances: vec![],
            error: Some(format!("HTTP {} (verifica Pairing Token)", ir.status())),
        },
        (Err(e), _) | (_, Err(e)) => NodeOverview {
            id: rec.id,
            name: rec.name,
            url: rec.url,
            role: "agent".into(),
            is_primary: false,
            online: false,
            device_id: String::new(),
            cpu_usage_percent: 0.0,
            used_memory_mb: 0,
            total_memory_mb: 0,
            instances_count: 0,
            running_count: 0,
            instances: vec![],
            error: Some(format!("Nodo non raggiungibile: {}", e)),
        },
        _ => NodeOverview {
            id: rec.id,
            name: rec.name,
            url: rec.url,
            role: "agent".into(),
            is_primary: false,
            online: false,
            device_id: String::new(),
            cpu_usage_percent: 0.0,
            used_memory_mb: 0,
            total_memory_mb: 0,
            instances_count: 0,
            running_count: 0,
            instances: vec![],
            error: Some("Errore comunicazione nodo".into()),
        },
    }
}

/// Periodically sends heartbeats from an active FULL controller to all linked remote nodes
/// so that `node`-tier agents know they are connected to an active FULL server.
pub fn spawn_controller_heartbeat(
    db: Database,
    http: reqwest::Client,
    data_dir: std::path::PathBuf,
) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(45));
        loop {
            interval.tick().await;
            let Some(ctrl) = get_full_controller_identity(&db, &data_dir) else {
                continue;
            };
            let linked = list_linked_nodes(&db);
            if linked.is_empty() {
                continue;
            }
            let futs = linked.into_iter().map(|rec| {
                let http = http.clone();
                let ctrl = ctrl.clone();
                async move {
                    let info_url = format!("{}/api/node/info", rec.url);
                    let _ = http
                        .get(&info_url)
                        .header("X-GOLDSMP-Node-Token", &rec.pairing_token)
                        .header("X-GOLDSMP-Controller-Tier", &ctrl.tier)
                        .header("X-GOLDSMP-Controller-Device-Id", &ctrl.device_id)
                        .header("X-GOLDSMP-Controller-Name", &ctrl.node_name)
                        .timeout(std::time::Duration::from_secs(4))
                        .send()
                        .await;
                }
            });
            futures::future::join_all(futs).await;
        }
    });
}
