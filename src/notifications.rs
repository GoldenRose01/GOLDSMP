use crate::db::Database;
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use tokio::sync::broadcast;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationEntry {
    pub id: String,
    pub title: String,
    pub body: String,
    pub severity: String, // "info" | "success" | "warning" | "critical"
    pub event_type: String,
    pub instance_id: Option<String>,
    pub instance_name: Option<String>,
    pub is_read: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MobilePushConfig {
    pub enabled: bool,
    pub ntfy_enabled: bool,
    pub ntfy_server: String,
    pub ntfy_topic: String,
    pub ntfy_token: String,
    pub notify_events: Vec<String>,
}

impl Default for MobilePushConfig {
    fn default() -> Self {
        let short_id = Uuid::new_v4().to_string().replace('-', "");
        Self {
            enabled: true,
            ntfy_enabled: false,
            ntfy_server: "https://ntfy.sh".into(),
            ntfy_topic: format!("goldsmp-{}", &short_id[..12]),
            ntfy_token: String::new(),
            notify_events: vec!["*".into()],
        }
    }
}

static NOTIF_TX: OnceLock<broadcast::Sender<NotificationEntry>> = OnceLock::new();

fn get_tx() -> &'static broadcast::Sender<NotificationEntry> {
    NOTIF_TX.get_or_init(|| {
        let (tx, _) = broadcast::channel(128);
        tx
    })
}

pub fn subscribe() -> broadcast::Receiver<NotificationEntry> {
    get_tx().subscribe()
}

pub fn get_mobile_push_config(db: &Database) -> MobilePushConfig {
    let conn = db.conn();
    let res: Result<String, _> = conn.query_row(
        "SELECT value FROM kv_settings WHERE key = 'mobile_push_config'",
        [],
        |r| r.get(0),
    );
    match res {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        Err(_) => {
            let def = MobilePushConfig::default();
            if let Ok(json) = serde_json::to_string(&def) {
                let _ = conn.execute(
                    "INSERT OR IGNORE INTO kv_settings (key, value) VALUES ('mobile_push_config', ?1)",
                    params![json],
                );
            }
            def
        }
    }
}

pub fn save_mobile_push_config(db: &Database, cfg: &MobilePushConfig) -> Result<(), String> {
    let json = serde_json::to_string(cfg).map_err(|e| e.to_string())?;
    let conn = db.conn();
    conn.execute(
        "INSERT INTO kv_settings (key, value) VALUES ('mobile_push_config', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![json],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_notifications(db: &Database, limit: usize) -> Vec<NotificationEntry> {
    let conn = db.conn();
    let mut stmt = match conn.prepare(
        "SELECT id, title, body, severity, event_type, instance_id, instance_name, is_read, created_at
         FROM notifications ORDER BY created_at DESC LIMIT ?1",
    ) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    stmt.query_map(params![limit as i64], |row| {
        Ok(NotificationEntry {
            id: row.get(0)?,
            title: row.get(1)?,
            body: row.get(2)?,
            severity: row.get(3)?,
            event_type: row.get(4)?,
            instance_id: row.get(5)?,
            instance_name: row.get(6)?,
            is_read: row.get::<_, i64>(7)? != 0,
            created_at: row.get(8)?,
        })
    })
    .map(|iter| iter.filter_map(|r| r.ok()).collect())
    .unwrap_or_default()
}

pub fn unread_count(db: &Database) -> i64 {
    let conn = db.conn();
    conn.query_row(
        "SELECT COUNT(*) FROM notifications WHERE is_read = 0",
        [],
        |r| r.get(0),
    )
    .unwrap_or(0)
}

pub fn mark_read(db: &Database, id: &str) {
    let conn = db.conn();
    let _ = conn.execute(
        "UPDATE notifications SET is_read = 1 WHERE id = ?1",
        params![id],
    );
}

pub fn mark_all_read(db: &Database) {
    let conn = db.conn();
    let _ = conn.execute("UPDATE notifications SET is_read = 1 WHERE is_read = 0", []);
}

pub fn clear_notifications(db: &Database) {
    let conn = db.conn();
    let _ = conn.execute("DELETE FROM notifications", []);
}

pub fn emit_notification(
    db: Database,
    http: reqwest::Client,
    title: String,
    body: String,
    severity: String,
    event_type: String,
    instance_id: Option<String>,
    instance_name: Option<String>,
) {
    let cfg = get_mobile_push_config(&db);
    if !cfg.enabled {
        return;
    }

    let event_matches = cfg
        .notify_events
        .iter()
        .any(|e| e == "*" || e == &event_type);
    if !event_matches {
        return;
    }

    let entry = NotificationEntry {
        id: Uuid::new_v4().to_string(),
        title: title.clone(),
        body: body.clone(),
        severity: severity.clone(),
        event_type: event_type.clone(),
        instance_id: instance_id.clone(),
        instance_name: instance_name.clone(),
        is_read: false,
        created_at: Utc::now().to_rfc3339(),
    };

    {
        let conn = db.conn();
        let _ = conn.execute(
            "INSERT INTO notifications (id, title, body, severity, event_type, instance_id, instance_name, is_read, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8)",
            params![
                entry.id,
                entry.title,
                entry.body,
                entry.severity,
                entry.event_type,
                entry.instance_id,
                entry.instance_name,
                entry.created_at
            ],
        );
        // Keep table bounded to 250 most recent entries
        let _ = conn.execute(
            "DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY created_at DESC LIMIT 250)",
            [],
        );
    }

    let _ = get_tx().send(entry);

    // Optional external push via ntfy.sh (works even when mobile browser/PWA is closed!)
    if cfg.ntfy_enabled && !cfg.ntfy_topic.trim().is_empty() {
        let server = cfg.ntfy_server.trim().trim_end_matches('/').to_string();
        let topic = cfg.ntfy_topic.trim().to_string();
        let token = cfg.ntfy_token.trim().to_string();
        tokio::spawn(async move {
            let url = format!("{}/{}", server, topic);
            let priority = match severity.as_str() {
                "critical" => "5",
                "warning" => "4",
                "success" => "3",
                _ => "3",
            };
            let tags = match severity.as_str() {
                "critical" => "rotating_light,goldsmp",
                "warning" => "warning,goldsmp",
                "success" => "white_check_mark,goldsmp",
                _ => "bell,goldsmp",
            };
            let mut req = http
                .post(&url)
                .header("Title", title)
                .header("Priority", priority)
                .header("Tags", tags)
                .body(body);
            if !token.is_empty() {
                req = req.header("Authorization", format!("Bearer {}", token));
            }
            let _ = req.send().await;
        });
    }
}

pub fn emit_from_event(
    db: Database,
    http: reqwest::Client,
    event: &str,
    instance_id: &str,
    instance_name: &str,
    details: &str,
) {
    let (title, severity) = match event {
        "instance_started" => (format!("Avviata: {}", instance_name), "success"),
        "instance_stopped" => (format!("Arrestata: {}", instance_name), "info"),
        "instance_crashed" => (format!("Crash rilevato: {}", instance_name), "critical"),
        "player_joined" => (format!("Giocatore connesso ({})", instance_name), "info"),
        "player_left" => (format!("Giocatore disconnesso ({})", instance_name), "info"),
        "backup_created" => (format!("Backup completato ({})", instance_name), "success"),
        "sentinel_alert" => (format!("Allarme Sentinel ({})", instance_name), "warning"),
        "tunnel_started" => ("Tunnel Remoto Attivo".to_string(), "success"),
        "ddns_updated" => ("DNS Dinamico Aggiornato".to_string(), "info"),
        _ => (format!("Evento: {} ({})", event, instance_name), "info"),
    };

    emit_notification(
        db,
        http,
        title,
        details.to_string(),
        severity.to_string(),
        event.to_string(),
        if instance_id.is_empty() {
            None
        } else {
            Some(instance_id.to_string())
        },
        if instance_name.is_empty() {
            None
        } else {
            Some(instance_name.to_string())
        },
    );
}
