use crate::db::Database;
use crate::process_manager::ProcessManager;
use crate::remote_access::RemoteAccessManager;
use crate::security::SecurityGuard;
use crate::sentinel::SentinelMonitor;
use crate::updater::AutoUpdater;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub pm: Arc<ProcessManager>,
    pub updater: Arc<AutoUpdater>,
    pub sentinel: Arc<SentinelMonitor>,
    pub remote_access: Arc<RemoteAccessManager>,
    pub security: SecurityGuard,
    pub data_dir: PathBuf,
    pub jwt_secret: String,
    pub http: reqwest::Client,
    pub ftp_port: u16,
}

