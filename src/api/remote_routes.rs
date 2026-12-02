use crate::auth::AuthUser;
use crate::remote_access::{RemoteAccessConfig, RemoteAccessStatus};
use crate::state::AppState;
use axum::{extract::State, http::StatusCode, Json};
use serde_json::{json, Value};

fn require_admin(auth: &AuthUser) -> Result<(), (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((
            StatusCode::FORBIDDEN,
            "Solo gli amministratori possono gestire l'accesso remoto".into(),
        ));
    }
    Ok(())
}

pub async fn get_remote_status(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<RemoteAccessStatus>, (StatusCode, String)> {
    require_admin(&auth)?;
    Ok(Json(state.remote_access.get_status()))
}

pub async fn update_remote_config(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(cfg): Json<RemoteAccessConfig>,
) -> Result<Json<RemoteAccessStatus>, (StatusCode, String)> {
    require_admin(&auth)?;
    state
        .remote_access
        .save_config(&cfg)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    state.db.log_audit(
        &auth.0.username,
        "REMOTE_ACCESS_UPDATE",
        "remote_access",
        &format!("Modalità: {} | DNS: {}", cfg.mode, cfg.dns_domain),
        "local",
    );
    Ok(Json(state.remote_access.get_status()))
}

pub async fn install_cloudflared(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<Value>, (StatusCode, String)> {
    require_admin(&auth)?;
    let path = state
        .remote_access
        .install_cloudflared()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    state.db.log_audit(
        &auth.0.username,
        "CLOUDFLARED_INSTALL",
        "remote_access",
        &format!("Installato in {}", path),
        "local",
    );
    Ok(Json(json!({ "ok": true, "path": path })))
}

pub async fn start_tunnel(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<RemoteAccessStatus>, (StatusCode, String)> {
    require_admin(&auth)?;
    state
        .remote_access
        .start_tunnel()
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    state.db.log_audit(
        &auth.0.username,
        "TUNNEL_START",
        "remote_access",
        "Tunnel remoto avviato",
        "local",
    );
    Ok(Json(state.remote_access.get_status()))
}

pub async fn stop_tunnel(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<RemoteAccessStatus>, (StatusCode, String)> {
    require_admin(&auth)?;
    state
        .remote_access
        .stop_tunnel()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    state.db.log_audit(
        &auth.0.username,
        "TUNNEL_STOP",
        "remote_access",
        "Tunnel remoto arrestato",
        "local",
    );
    Ok(Json(state.remote_access.get_status()))
}

pub async fn sync_ddns(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<Value>, (StatusCode, String)> {
    require_admin(&auth)?;
    let msg = state
        .remote_access
        .sync_ddns_now(true)
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    state.db.log_audit(
        &auth.0.username,
        "DDNS_SYNC",
        "remote_access",
        &msg,
        "local",
    );
    Ok(Json(json!({ "ok": true, "message": msg })))
}
