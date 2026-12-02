use crate::analytics::get_host_system_info;
use crate::auth::AuthUser;
use crate::notifications::{self, MobilePushConfig, NotificationEntry};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::sse::{Event, KeepAlive, Sse},
    Json,
};
use futures::stream::Stream;
use serde::Deserialize;
use serde_json::{json, Value};
use std::convert::Infallible;
use std::time::Duration;

#[derive(Deserialize)]
pub struct NotifQuery {
    pub limit: Option<usize>,
}

pub async fn list_notifications(
    State(state): State<AppState>,
    _auth: AuthUser,
    Query(q): Query<NotifQuery>,
) -> Json<Value> {
    let limit = q.limit.unwrap_or(60).min(200);
    let items: Vec<NotificationEntry> = notifications::list_notifications(&state.db, limit);
    let unread = notifications::unread_count(&state.db);
    Json(json!({
        "notifications": items,
        "unread_count": unread
    }))
}

pub async fn stream_notifications(
    _auth: AuthUser,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = notifications::subscribe();
    let init = futures::stream::once(async {
        Ok::<Event, Infallible>(Event::default().event("connected").data("{\"ok\":true}"))
    });
    let updates = futures::stream::unfold(rx, |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(entry) => {
                    if let Ok(json) = serde_json::to_string(&entry) {
                        return Some((
                            Ok::<Event, Infallible>(
                                Event::default().event("notification").data(json),
                            ),
                            rx,
                        ));
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return None,
            }
        }
    });
    let stream = futures::StreamExt::chain(init, updates);

    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )
}

pub async fn mark_notification_read(
    State(state): State<AppState>,
    _auth: AuthUser,
    Path(id): Path<String>,
) -> Json<Value> {
    notifications::mark_read(&state.db, &id);
    Json(json!({ "ok": true }))
}

pub async fn mark_all_notifications_read(
    State(state): State<AppState>,
    _auth: AuthUser,
) -> Json<Value> {
    notifications::mark_all_read(&state.db);
    Json(json!({ "ok": true }))
}

pub async fn clear_notifications(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<Value>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((
            StatusCode::FORBIDDEN,
            "Solo gli amministratori possono svuotare le notifiche".into(),
        ));
    }
    notifications::clear_notifications(&state.db);
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
pub struct TestNotifReq {
    pub title: Option<String>,
    pub body: Option<String>,
}

pub async fn send_test_notification(
    State(state): State<AppState>,
    auth: AuthUser,
    payload: Option<Json<TestNotifReq>>,
) -> Json<Value> {
    let title = payload
        .as_ref()
        .and_then(|p| p.title.clone())
        .unwrap_or_else(|| "Notifica di Test GOLDSMP".into());
    let body = payload
        .as_ref()
        .and_then(|p| p.body.clone())
        .unwrap_or_else(|| {
            format!(
                "Test inviato da {} — Push Mobile e App dedicata operativi!",
                auth.0.username
            )
        });

    notifications::emit_notification(
        state.db.clone(),
        state.http.clone(),
        title,
        body,
        "success".into(),
        "mobile_test".into(),
        None,
        Some("GOLDSMP Mobile".into()),
    );

    Json(json!({ "ok": true }))
}

pub async fn get_mobile_config(
    State(state): State<AppState>,
    _auth: AuthUser,
) -> Json<MobilePushConfig> {
    Json(notifications::get_mobile_push_config(&state.db))
}

pub async fn update_mobile_config(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(cfg): Json<MobilePushConfig>,
) -> Result<Json<MobilePushConfig>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((
            StatusCode::FORBIDDEN,
            "Solo gli amministratori possono configurare le notifiche push".into(),
        ));
    }
    notifications::save_mobile_push_config(&state.db, &cfg)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    state.db.log_audit(
        &auth.0.username,
        "MOBILE_PUSH_UPDATE",
        "mobile",
        &format!("ntfy={} topic={}", cfg.ntfy_enabled, cfg.ntfy_topic),
        "local",
    );
    Ok(Json(cfg))
}

fn read_device_telemetry() -> Value {
    let arch = std::env::consts::ARCH;
    let os = std::env::consts::OS;
    let hostname = sysinfo::System::host_name().unwrap_or_else(|| "GOLDSMP-Device".into());
    let is_termux = std::env::var("TERMUX_VERSION").is_ok()
        || std::path::Path::new("/data/data/com.termux/files/usr").exists();

    let mut battery_pct: Option<i32> = None;
    let mut battery_status: Option<String> = None;
    let mut temp_c: Option<f32> = None;

    for base in [
        "/sys/class/power_supply/battery",
        "/sys/class/power_supply/BAT0",
        "/sys/class/power_supply/BAT1",
    ] {
        let p = std::path::Path::new(base);
        if p.exists() {
            if let Ok(cap) = std::fs::read_to_string(p.join("capacity")) {
                battery_pct = cap.trim().parse::<i32>().ok();
            }
            if let Ok(st) = std::fs::read_to_string(p.join("status")) {
                battery_status = Some(st.trim().to_string());
            }
            if let Ok(t) = std::fs::read_to_string(p.join("temp")) {
                if let Ok(raw) = t.trim().parse::<f32>() {
                    temp_c = Some(if raw > 200.0 { raw / 10.0 } else { raw });
                }
            }
            break;
        }
    }

    json!({
        "arch": arch,
        "os": os,
        "hostname": hostname,
        "is_termux": is_termux,
        "battery_percent": battery_pct,
        "battery_status": battery_status,
        "temp_c": temp_c,
    })
}

pub async fn get_mobile_summary(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Json<Value> {
    let sys = get_host_system_info();
    let all_instances = state.pm.list_instances();
    let visible: Vec<_> = all_instances
        .into_iter()
        .filter(|i| auth.can_access_instance(&i.id))
        .collect();
    let unread = notifications::unread_count(&state.db);
    let remote = state.remote_access.get_status();
    let push_cfg = notifications::get_mobile_push_config(&state.db);
    let node_self = crate::nodes::load_self_config(&state.db);
    let device = read_device_telemetry();

    Json(json!({
        "system": sys,
        "instances": visible,
        "unread_notifications": unread,
        "effective_public_url": remote.effective_public_url,
        "lan_url": remote.lan_url,
        "tunnel_running": remote.tunnel_running,
        "ntfy_enabled": push_cfg.ntfy_enabled,
        "ntfy_server": push_cfg.ntfy_server,
        "ntfy_topic": push_cfg.ntfy_topic,
        "node_self": node_self,
        "device": device,
    }))
}

pub async fn download_mobile_host_script() -> (
    [(axum::http::header::HeaderName, &'static str); 2],
    &'static str,
) {
    let script = r#"#!/data/data/com.termux/files/usr/bin/bash
set -e
echo "=================================================="
echo "  GOLDSMP Mobile Host Installer (Android Termux)"
echo "=================================================="

pkg update -y && pkg upgrade -y
pkg install -y git rust clang make pkg-config openssl nodejs openjdk-17 python cloudflared termux-api

echo "[1/4] Attivazione Wake-Lock (impedisce ad Android di sospendere i server)..."
termux-wake-lock || true

DIR="$HOME/goldsmp-host"
if [ ! -d "$DIR" ]; then
  echo "[2/4] Clonazione repository GOLDSMP..."
  git clone https://github.com/GoldenRose01/GOLDSMP.git "$DIR"
else
  echo "[2/4] Aggiornamento repository GOLDSMP..."
  cd "$DIR" && git pull
fi

echo "[3/4] Compilazione Frontend e Binario Rust nativo ARM64..."
cd "$DIR/frontend"
npm install --no-audit --no-fund
npm run build

cd "$DIR"
cargo build --release

echo "[4/4] Avvio GOLDSMP in Modalità Host Mini-Server (porta 8080)..."
export GOLDSMP_PORT="${GOLDSMP_PORT:-8080}"
export GOLDSMP_NODE_ROLE="${GOLDSMP_NODE_ROLE:-agent}"
export GOLDSMP_NODE_NAME="${GOLDSMP_NODE_NAME:-Android-MiniServer}"

echo "Apri http://localhost:$GOLDSMP_PORT/mobile?mode=host sul dispositivo!"
exec "$DIR/target/release/goldsmp"
"#;

    (
        [
            (axum::http::header::CONTENT_TYPE, "text/x-shellscript; charset=utf-8"),
            (
                axum::http::header::CONTENT_DISPOSITION,
                "attachment; filename=\"goldsmp-mobile-host.sh\"",
            ),
        ],
        script,
    )
}
