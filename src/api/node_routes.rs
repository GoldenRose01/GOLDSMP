use crate::analytics::get_host_system_info;
use crate::auth::AuthUser;
use crate::license::{get_device_id, get_license_status};
use crate::models::Instance;
use crate::nodes;
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::Deserialize;

fn verify_agent_token(state: &AppState, headers: &HeaderMap) -> Result<(), (StatusCode, String)> {
    let cfg = nodes::load_self_config(&state.db);
    let provided = headers
        .get("x-goldsmp-node-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if provided.is_empty() || provided != cfg.pairing_token {
        return Err((StatusCode::UNAUTHORIZED, "Pairing Token nodo non valido".into()));
    }
    Ok(())
}

// --- Controller Endpoints (Authenticated Admin/User) ---

pub async fn get_self_node(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<nodes::NodeSelfConfig>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((StatusCode::FORBIDDEN, "Solo Superadmin".into()));
    }
    Ok(Json(nodes::load_self_config(&state.db)))
}

#[derive(Deserialize)]
pub struct UpdateSelfNodeReq {
    pub role: String, // "controller" | "agent"
    pub node_name: String,
    #[serde(default)]
    pub rotate_token: bool,
}

pub async fn update_self_node(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<UpdateSelfNodeReq>,
) -> Result<Json<nodes::NodeSelfConfig>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((StatusCode::FORBIDDEN, "Solo Superadmin".into()));
    }
    let mut cfg = nodes::load_self_config(&state.db);
    cfg.role = if req.role == "agent" {
        "agent".into()
    } else {
        "controller".into()
    };
    if !req.node_name.trim().is_empty() {
        cfg.node_name = req.node_name.trim().to_string();
    }
    if req.rotate_token {
        cfg.pairing_token = nodes::generate_pairing_token();
    }
    nodes::save_self_config(&state.db, &cfg);
    state.db.log_audit(
        &auth.0.username,
        "NODE_SELF_UPDATE",
        &cfg.node_name,
        &format!("Ruolo nodo: {}", cfg.role),
        "local",
    );
    Ok(Json(cfg))
}

pub async fn list_nodes_overview(
    State(state): State<AppState>,
    _auth: AuthUser,
) -> Json<Vec<nodes::NodeOverview>> {
    let local = nodes::build_local_node_overview(&state.db, &state.pm, &state.data_dir);
    let linked = nodes::list_linked_nodes(&state.db);
    let futs = linked
        .into_iter()
        .map(|rec| nodes::fetch_remote_node_overview(&state.http, rec));
    let remotes = futures::future::join_all(futs).await;
    let mut all = Vec::with_capacity(1 + remotes.len());
    all.push(local);
    all.extend(remotes);
    Json(all)
}

#[derive(Deserialize)]
pub struct AddNodeReq {
    pub name: String,
    pub url: String,
    pub pairing_token: String,
}

pub async fn add_remote_node(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<AddNodeReq>,
) -> Result<Json<nodes::NodeOverview>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((StatusCode::FORBIDDEN, "Solo Superadmin".into()));
    }
    let lic = get_license_status(&state.db, &state.data_dir);
    if !lic.active || lic.tier != "full" {
        return Err((
            StatusCode::FORBIDDEN,
            "Il collegamento Multi-Nodo richiede una licenza FULL attiva".into(),
        ));
    }
    if req.name.trim().is_empty() || req.url.trim().is_empty() || req.pairing_token.trim().is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Compila nome, URL e Pairing Token".into()));
    }

    let clean_url = req.url.trim().trim_end_matches('/').to_string();
    let probe = state
        .http
        .get(format!("{}/api/node/info", clean_url))
        .header("X-GOLDSMP-Node-Token", req.pairing_token.trim())
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, format!("Nodo non raggiungibile: {}", e)))?;

    if !probe.status().is_success() {
        return Err((
            StatusCode::UNAUTHORIZED,
            format!("Pairing rifiutato dal nodo remoto (HTTP {})", probe.status()),
        ));
    }

    let info_val = probe.json::<serde_json::Value>().await.unwrap_or_default();
    if !info_val.get("licensed").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Err((
            StatusCode::FORBIDDEN,
            "Il nodo remoto non ha una licenza attiva! Ogni nodo deve avere la propria licenza.".into(),
        ));
    }

    let rec = nodes::add_linked_node(&state.db, &req.name, &clean_url, &req.pairing_token)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    state.db.log_audit(
        &auth.0.username,
        "NODE_PAIR",
        &rec.name,
        &format!("Collegato nodo remoto {}", rec.url),
        "local",
    );
    Ok(Json(nodes::fetch_remote_node_overview(&state.http, rec).await))
}

pub async fn remove_remote_node(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((StatusCode::FORBIDDEN, "Solo Superadmin".into()));
    }
    nodes::delete_linked_node(&state.db, &id)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    state
        .db
        .log_audit(&auth.0.username, "NODE_UNPAIR", &id, "Nodo rimosso", "local");
    Ok(StatusCode::NO_CONTENT)
}

pub async fn proxy_remote_instance_action(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((node_id, inst_id, action)): Path<(String, String, String)>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((StatusCode::FORBIDDEN, "Solo Superadmin".into()));
    }
    if !matches!(action.as_str(), "start" | "stop" | "restart") {
        return Err((StatusCode::BAD_REQUEST, "Azione non valida".into()));
    }

    if node_id == "local" {
        match action.as_str() {
            "start" => state.pm.start_instance(&inst_id).await.map_err(|e| (StatusCode::BAD_REQUEST, e))?,
            "stop" => state.pm.stop_instance(&inst_id).await.map_err(|e| (StatusCode::BAD_REQUEST, e))?,
            "restart" => {
                let _ = state.pm.stop_instance(&inst_id).await;
                tokio::time::sleep(std::time::Duration::from_millis(600)).await;
                state.pm.start_instance(&inst_id).await.map_err(|e| (StatusCode::BAD_REQUEST, e))?;
            }
            _ => {}
        }
        return Ok(Json(serde_json::json!({ "ok": true })));
    }

    let rec = nodes::list_linked_nodes(&state.db)
        .into_iter()
        .find(|n| n.id == node_id)
        .ok_or((StatusCode::NOT_FOUND, "Nodo non trovato".to_string()))?;

    let target_url = format!("{}/api/node/instances/{}/{}", rec.url, inst_id, action);
    let resp = state
        .http
        .post(&target_url)
        .header("X-GOLDSMP-Node-Token", &rec.pairing_token)
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, format!("Errore contatto nodo: {}", e)))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err((StatusCode::BAD_GATEWAY, txt));
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}

// --- Agent Endpoints (Authenticated by X-GOLDSMP-Node-Token) ---

pub async fn agent_info(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    verify_agent_token(&state, &headers)?;
    let cfg = nodes::load_self_config(&state.db);
    let host = get_host_system_info();
    let lic = get_license_status(&state.db, &state.data_dir);
    Ok(Json(serde_json::json!({
        "role": cfg.role,
        "node_name": cfg.node_name,
        "device_id": get_device_id(&state.data_dir),
        "licensed": lic.active,
        "license_tier": lic.tier,
        "cpu_usage_percent": host.cpu_usage_percent,
        "used_memory_mb": host.used_memory_mb,
        "total_memory_mb": host.total_memory_mb,
    })))
}

pub async fn agent_instances(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Instance>>, (StatusCode, String)> {
    verify_agent_token(&state, &headers)?;
    Ok(Json(state.pm.list_instances()))
}

pub async fn agent_instance_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((inst_id, action)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    verify_agent_token(&state, &headers)?;
    let lic = get_license_status(&state.db, &state.data_dir);
    if !lic.active {
        return Err((
            StatusCode::FORBIDDEN,
            "Questo nodo Agent non ha una licenza attiva!".into(),
        ));
    }
    if (action == "start" || action == "restart") && lic.max_instances > 0 {
        let running = state
            .pm
            .list_instances()
            .into_iter()
            .filter(|i| i.status == "running" || i.status == "starting")
            .count();
        if running >= lic.max_instances {
            return Err((
                StatusCode::FORBIDDEN,
                format!("Limite licenza BASIC raggiunto su questo nodo (max {} istanze)", lic.max_instances),
            ));
        }
    }
    match action.as_str() {
        "start" => state.pm.start_instance(&inst_id).await.map_err(|e| (StatusCode::BAD_REQUEST, e))?,
        "stop" => state.pm.stop_instance(&inst_id).await.map_err(|e| (StatusCode::BAD_REQUEST, e))?,
        "restart" => {
            let _ = state.pm.stop_instance(&inst_id).await;
            tokio::time::sleep(std::time::Duration::from_millis(600)).await;
            state.pm.start_instance(&inst_id).await.map_err(|e| (StatusCode::BAD_REQUEST, e))?;
        }
        _ => return Err((StatusCode::BAD_REQUEST, "Azione non supportata".into())),
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}
