use crate::auth::AuthUser;
use crate::license;
use crate::state::AppState;
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::Deserialize;

pub async fn get_license_status(
    State(state): State<AppState>,
    _auth: AuthUser,
) -> Json<license::LicenseStatus> {
    Json(license::get_license_status(&state.db, &state.data_dir))
}

#[derive(Deserialize)]
pub struct ActivateLicenseReq {
    pub key: String,
}

pub async fn activate_license(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<ActivateLicenseReq>,
) -> Result<Json<license::LicenseStatus>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((
            StatusCode::FORBIDDEN,
            "Solo il Superadmin può attivare la licenza del dispositivo".into(),
        ));
    }
    let st = license::activate_license_key(&state.db, &state.http, &state.data_dir, &req.key)
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    state.db.log_audit(
        &auth.0.username,
        "LICENSE_ACTIVATE",
        &st.tier,
        &format!("Licenza {} attivata su dispositivo {}", st.tier, st.device_id),
        "local",
    );
    Ok(Json(st))
}

#[derive(Deserialize)]
pub struct ImportOfflineLicenseReq {
    pub token: String,
}

pub async fn import_license(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<ImportOfflineLicenseReq>,
) -> Result<Json<license::LicenseStatus>, (StatusCode, String)> {
    if !auth.has_full_access() {
        return Err((
            StatusCode::FORBIDDEN,
            "Solo il Superadmin può importare una licenza offline".into(),
        ));
    }
    let st = license::import_offline_license(&state.db, &state.data_dir, &req.token)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    state.db.log_audit(
        &auth.0.username,
        "LICENSE_IMPORT_OFFLINE",
        &st.tier,
        &format!("Licenza offline {} importata su dispositivo {}", st.tier, st.device_id),
        "local",
    );
    Ok(Json(st))
}

#[derive(Deserialize)]
pub struct ProducerActivateReq {
    pub key: String,
    pub device_id: String,
}

/// Public Producer License Server endpoint: binds a single-use key to the consumer's device_id.
pub async fn producer_activate(
    State(state): State<AppState>,
    Json(req): Json<ProducerActivateReq>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    let (tier, max_instances, activated_at) =
        license::producer_activate_for_device(&state.db, &req.key, &req.device_id)
            .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    Ok(Json(serde_json::json!({
        "tier": tier,
        "max_instances": max_instances,
        "activated_at": activated_at,
    })))
}

fn check_producer_access(auth: &AuthUser, headers: &HeaderMap) -> Result<(), (StatusCode, String)> {
    if !license::is_producer_enabled() {
        return Err((
            StatusCode::FORBIDDEN,
            "Modalità Produttore non abilitata (imposta GOLDSMP_PRODUCER_MODE=1)".into(),
        ));
    }
    if let Ok(expected) = std::env::var("GOLDSMP_PRODUCER_SECRET") {
        if let Some(provided) = headers.get("x-producer-secret").and_then(|v| v.to_str().ok()) {
            if provided == expected {
                return Ok(());
            }
        }
    }
    if auth.has_full_access() {
        return Ok(());
    }
    Err((StatusCode::FORBIDDEN, "Accesso Produttore negato".into()))
}

pub async fn producer_list_keys(
    State(state): State<AppState>,
    auth: AuthUser,
    headers: HeaderMap,
) -> Result<Json<Vec<license::IssuedLicense>>, (StatusCode, String)> {
    check_producer_access(&auth, &headers)?;
    Ok(Json(license::producer_list_keys(&state.db)))
}

#[derive(Deserialize)]
pub struct GenerateKeyReq {
    pub tier: String, // "basic" | "full" | "node"
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub target_device_id: Option<String>,
}

pub async fn producer_generate_key(
    State(state): State<AppState>,
    auth: AuthUser,
    headers: HeaderMap,
    Json(req): Json<GenerateKeyReq>,
) -> Result<Json<license::IssuedLicense>, (StatusCode, String)> {
    check_producer_access(&auth, &headers)?;
    let issued = license::producer_generate_key(
        &state.db,
        &req.tier,
        &req.note,
        req.target_device_id.as_deref(),
    )
    .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    state.db.log_audit(
        &auth.0.username,
        "PRODUCER_KEY_GENERATE",
        &issued.tier,
        &format!("Chiave {} generata ({})", issued.tier, issued.note),
        "local",
    );
    Ok(Json(issued))
}

#[derive(Deserialize)]
pub struct RevokeKeyReq {
    pub key: String,
}

pub async fn producer_revoke_key(
    State(state): State<AppState>,
    auth: AuthUser,
    headers: HeaderMap,
    Json(req): Json<RevokeKeyReq>,
) -> Result<StatusCode, (StatusCode, String)> {
    check_producer_access(&auth, &headers)?;
    license::producer_revoke_key(&state.db, &req.key)
        .map_err(|e| (StatusCode::NOT_FOUND, e))?;
    state.db.log_audit(
        &auth.0.username,
        "PRODUCER_KEY_REVOKE",
        &req.key,
        "Chiave revocata dal produttore",
        "local",
    );
    Ok(StatusCode::NO_CONTENT)
}
