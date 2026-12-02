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
) -> NodeOverview {
    let info_url = format!("{}/api/node/info", rec.url);
    let inst_url = format!("{}/api/node/instances", rec.url);

    let info_fut = http
        .get(&info_url)
        .header("X-GOLDSMP-Node-Token", &rec.pairing_token)
        .timeout(std::time::Duration::from_secs(4))
        .send();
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
