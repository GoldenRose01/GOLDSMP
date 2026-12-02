use crate::db::Database;
use crate::notifications;
use chrono::Utc;
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteAccessConfig {
    pub mode: String, // "disabled" | "tunnel" | "dns" | "both"
    pub tunnel_provider: String, // "cloudflared_quick" | "cloudflared_token" | "custom_relay"
    pub tunnel_token: String,
    pub custom_relay_cmd: String,
    pub tunnel_auto_start: bool,
    pub dns_domain: String,
    pub dns_protocol: String, // "https" | "http"
    pub dns_port: u16,
    pub ddns_enabled: bool,
    pub ddns_provider: String, // "cloudflare" | "duckdns" | "custom"
    pub ddns_token: String,
    pub ddns_zone_id: String,
    pub ddns_record_name: String,
    pub ddns_custom_url: String,
    pub ddns_interval_secs: u64,
    pub trust_proxy_headers: bool,
}

impl Default for RemoteAccessConfig {
    fn default() -> Self {
        Self {
            mode: "disabled".into(),
            tunnel_provider: "cloudflared_quick".into(),
            tunnel_token: String::new(),
            custom_relay_cmd: String::new(),
            tunnel_auto_start: false,
            dns_domain: String::new(),
            dns_protocol: "https".into(),
            dns_port: 443,
            ddns_enabled: false,
            ddns_provider: "cloudflare".into(),
            ddns_token: String::new(),
            ddns_zone_id: String::new(),
            ddns_record_name: String::new(),
            ddns_custom_url: String::new(),
            ddns_interval_secs: 300,
            trust_proxy_headers: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteAccessStatus {
    pub config: RemoteAccessConfig,
    pub tunnel_running: bool,
    pub tunnel_pid: Option<u32>,
    pub tunnel_public_url: Option<String>,
    pub cloudflared_installed: bool,
    pub cloudflared_path: Option<String>,
    pub tunnel_logs: Vec<String>,
    pub public_ip: Option<String>,
    pub last_ddns_ip: Option<String>,
    pub last_ddns_sync: Option<String>,
    pub last_ddns_status: String,
    pub effective_public_url: Option<String>,
    pub lan_url: Option<String>,
    pub panel_port: u16,
}

#[derive(Default)]
struct RuntimeState {
    tunnel_running: bool,
    tunnel_pid: Option<u32>,
    tunnel_public_url: Option<String>,
    tunnel_logs: VecDeque<String>,
    public_ip: Option<String>,
    last_ddns_ip: Option<String>,
    last_ddns_sync: Option<String>,
    last_ddns_status: String,
}

pub struct RemoteAccessManager {
    db: Database,
    data_dir: PathBuf,
    http: reqwest::Client,
    panel_port: u16,
    runtime: Arc<Mutex<RuntimeState>>,
    child: Arc<tokio::sync::Mutex<Option<Child>>>,
}

impl RemoteAccessManager {
    pub fn new(db: Database, data_dir: PathBuf, http: reqwest::Client, panel_port: u16) -> Self {
        Self {
            db,
            data_dir,
            http,
            panel_port,
            runtime: Arc::new(Mutex::new(RuntimeState {
                last_ddns_status: "In attesa".into(),
                ..Default::default()
            })),
            child: Arc::new(tokio::sync::Mutex::new(None)),
        }
    }

    pub fn get_config(&self) -> RemoteAccessConfig {
        let conn = self.db.conn();
        let res: Result<String, _> = conn.query_row(
            "SELECT value FROM kv_settings WHERE key = 'remote_access_config'",
            [],
            |r| r.get(0),
        );
        match res {
            Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
            Err(_) => {
                let def = RemoteAccessConfig::default();
                if let Ok(json) = serde_json::to_string(&def) {
                    let _ = conn.execute(
                        "INSERT OR IGNORE INTO kv_settings (key, value) VALUES ('remote_access_config', ?1)",
                        params![json],
                    );
                }
                def
            }
        }
    }

    pub fn save_config(&self, cfg: &RemoteAccessConfig) -> Result<(), String> {
        let json = serde_json::to_string(cfg).map_err(|e| e.to_string())?;
        let conn = self.db.conn();
        conn.execute(
            "INSERT INTO kv_settings (key, value) VALUES ('remote_access_config', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    fn find_cloudflared(&self) -> Option<PathBuf> {
        let local_bin = self.data_dir.join("bin").join("cloudflared");
        if local_bin.is_file() {
            return Some(local_bin);
        }
        for candidate in [
            "/usr/local/bin/cloudflared",
            "/usr/bin/cloudflared",
            "/bin/cloudflared",
        ] {
            let p = PathBuf::from(candidate);
            if p.is_file() {
                return Some(p);
            }
        }
        None
    }

    fn detect_lan_ip(&self) -> Option<String> {
        let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
        socket.connect("8.8.8.8:80").ok()?;
        let addr = socket.local_addr().ok()?;
        Some(addr.ip().to_string())
    }

    pub fn compute_dns_url(cfg: &RemoteAccessConfig) -> Option<String> {
        let domain = cfg.dns_domain.trim();
        if domain.is_empty() {
            return None;
        }
        let proto = if cfg.dns_protocol.eq_ignore_ascii_case("http") {
            "http"
        } else {
            "https"
        };
        let default_port = if proto == "https" { 443 } else { 80 };
        if cfg.dns_port == 0 || cfg.dns_port == default_port {
            Some(format!("{}://{}", proto, domain))
        } else {
            Some(format!("{}://{}:{}", proto, domain, cfg.dns_port))
        }
    }

    pub fn get_status(&self) -> RemoteAccessStatus {
        let cfg = self.get_config();
        let cf_path = self.find_cloudflared();
        let rt = self.runtime.lock().unwrap();

        let dns_url = Self::compute_dns_url(&cfg);
        let effective_public_url = match cfg.mode.as_str() {
            "tunnel" => rt.tunnel_public_url.clone().or(dns_url.clone()),
            "dns" => dns_url.clone(),
            "both" => rt.tunnel_public_url.clone().or(dns_url.clone()),
            _ => rt.tunnel_public_url.clone().or(dns_url.clone()),
        };

        let lan_url = self
            .detect_lan_ip()
            .map(|ip| format!("http://{}:{}", ip, self.panel_port));

        RemoteAccessStatus {
            config: cfg,
            tunnel_running: rt.tunnel_running,
            tunnel_pid: rt.tunnel_pid,
            tunnel_public_url: rt.tunnel_public_url.clone(),
            cloudflared_installed: cf_path.is_some(),
            cloudflared_path: cf_path.map(|p| p.to_string_lossy().to_string()),
            tunnel_logs: rt.tunnel_logs.iter().cloned().collect(),
            public_ip: rt.public_ip.clone(),
            last_ddns_ip: rt.last_ddns_ip.clone(),
            last_ddns_sync: rt.last_ddns_sync.clone(),
            last_ddns_status: rt.last_ddns_status.clone(),
            effective_public_url,
            lan_url,
            panel_port: self.panel_port,
        }
    }

    fn push_log(&self, line: String) {
        let mut rt = self.runtime.lock().unwrap();
        if rt.tunnel_logs.len() >= 80 {
            rt.tunnel_logs.pop_front();
        }
        rt.tunnel_logs.push_back(line);
    }

    pub async fn install_cloudflared(&self) -> Result<String, String> {
        let arch = std::env::consts::ARCH;
        let url = match arch {
            "x86_64" => "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
            "aarch64" => "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64",
            "arm" => "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm",
            other => return Err(format!("Architettura non supportata per auto-download: {}", other)),
        };

        let bin_dir = self.data_dir.join("bin");
        tokio::fs::create_dir_all(&bin_dir)
            .await
            .map_err(|e| format!("Impossibile creare {}: {}", bin_dir.display(), e))?;
        let dest = bin_dir.join("cloudflared");

        self.push_log(format!("[INSTALL] Download cloudflared da {}...", url));
        let resp = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|e| format!("Errore download cloudflared: {}", e))?;
        if !resp.status().is_success() {
            return Err(format!("Download fallito con HTTP {}", resp.status()));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Errore lettura stream cloudflared: {}", e))?;

        let tmp = bin_dir.join("cloudflared.tmp");
        tokio::fs::write(&tmp, &bytes)
            .await
            .map_err(|e| format!("Errore scrittura binario: {}", e))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let perms = std::fs::Permissions::from_mode(0o755);
            std::fs::set_permissions(&tmp, perms)
                .map_err(|e| format!("Errore permessi esecuzione: {}", e))?;
        }

        tokio::fs::rename(&tmp, &dest)
            .await
            .map_err(|e| format!("Errore spostamento binario: {}", e))?;

        let path_str = dest.to_string_lossy().to_string();
        self.push_log(format!("[INSTALL] cloudflared installato in {}", path_str));
        Ok(path_str)
    }

    pub async fn start_tunnel(&self) -> Result<(), String> {
        let mut child_guard = self.child.lock().await;
        if child_guard.is_some() {
            return Err("Tunnel già in esecuzione".into());
        }

        let cfg = self.get_config();
        let mut cmd = match cfg.tunnel_provider.as_str() {
            "cloudflared_quick" => {
                let bin = self.find_cloudflared().ok_or_else(|| {
                    "cloudflared non trovato. Clicca 'Installa cloudflared (1-Click)' prima di avviare.".to_string()
                })?;
                let mut c = Command::new(bin);
                c.args([
                    "tunnel",
                    "--no-autoupdate",
                    "--url",
                    &format!("http://127.0.0.1:{}", self.panel_port),
                ]);
                c
            }
            "cloudflared_token" => {
                let token = cfg.tunnel_token.trim();
                if token.is_empty() {
                    return Err("Inserisci il Token del Tunnel Cloudflare Zero Trust".into());
                }
                let bin = self.find_cloudflared().ok_or_else(|| {
                    "cloudflared non trovato. Clicca 'Installa cloudflared (1-Click)' prima di avviare.".to_string()
                })?;
                let mut c = Command::new(bin);
                c.args(["tunnel", "--no-autoupdate", "run", "--token", token]);
                c
            }
            "custom_relay" => {
                let raw = cfg.custom_relay_cmd.trim();
                if raw.is_empty() {
                    return Err("Inserisci il comando del relay/tunnel personalizzato".into());
                }
                let mut c = Command::new("sh");
                c.args(["-c", raw]);
                c
            }
            other => return Err(format!("Provider tunnel sconosciuto: {}", other)),
        };

        cmd.stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Impossibile avviare il tunnel: {}", e))?;
        let pid = child.id();

        {
            let mut rt = self.runtime.lock().unwrap();
            rt.tunnel_running = true;
            rt.tunnel_pid = pid;
            rt.tunnel_public_url = if cfg.tunnel_provider == "cloudflared_token" {
                Self::compute_dns_url(&cfg)
            } else {
                None
            };
            rt.tunnel_logs.clear();
            rt.tunnel_logs.push_back(format!(
                "[TUNNEL] Avviato ({}) PID={:?}",
                cfg.tunnel_provider, pid
            ));
        }

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        *child_guard = Some(child);
        drop(child_guard);

        let rt_arc = self.runtime.clone();
        let db_clone = self.db.clone();
        let http_clone = self.http.clone();
        let url_regex = Regex::new(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com").unwrap();

        let spawn_reader = |stream: Option<tokio::process::ChildStdout>,
                            err_stream: Option<tokio::process::ChildStderr>,
                            rt_ref: Arc<Mutex<RuntimeState>>,
                            db_ref: Database,
                            http_ref: reqwest::Client,
                            re: Regex| {
            tokio::spawn(async move {
                if let Some(s) = stream {
                    let mut lines = BufReader::new(s).lines();
                    while let Ok(Some(line)) = lines.next_line().await {
                        if let Some(m) = re.find(&line) {
                            let found_url = m.as_str().to_string();
                            let mut should_notify = false;
                            {
                                let mut rt = rt_ref.lock().unwrap();
                                if rt.tunnel_public_url.as_deref() != Some(&found_url) {
                                    rt.tunnel_public_url = Some(found_url.clone());
                                    should_notify = true;
                                }
                            }
                            if should_notify {
                                notifications::emit_from_event(
                                    db_ref.clone(),
                                    http_ref.clone(),
                                    "tunnel_started",
                                    "",
                                    "Accesso Remoto",
                                    &format!("URL Tunnel pubblico attivo: {}", found_url),
                                );
                            }
                        }
                        let mut rt = rt_ref.lock().unwrap();
                        if rt.tunnel_logs.len() >= 80 {
                            rt.tunnel_logs.pop_front();
                        }
                        rt.tunnel_logs.push_back(line);
                    }
                }
                if let Some(s) = err_stream {
                    let mut lines = BufReader::new(s).lines();
                    while let Ok(Some(line)) = lines.next_line().await {
                        if let Some(m) = re.find(&line) {
                            let found_url = m.as_str().to_string();
                            let mut should_notify = false;
                            {
                                let mut rt = rt_ref.lock().unwrap();
                                if rt.tunnel_public_url.as_deref() != Some(&found_url) {
                                    rt.tunnel_public_url = Some(found_url.clone());
                                    should_notify = true;
                                }
                            }
                            if should_notify {
                                notifications::emit_from_event(
                                    db_ref.clone(),
                                    http_ref.clone(),
                                    "tunnel_started",
                                    "",
                                    "Accesso Remoto",
                                    &format!("URL Tunnel pubblico attivo: {}", found_url),
                                );
                            }
                        }
                        let mut rt = rt_ref.lock().unwrap();
                        if rt.tunnel_logs.len() >= 80 {
                            rt.tunnel_logs.pop_front();
                        }
                        rt.tunnel_logs.push_back(line);
                    }
                }
            });
        };

        spawn_reader(
            stdout,
            None,
            rt_arc.clone(),
            db_clone.clone(),
            http_clone.clone(),
            url_regex.clone(),
        );
        spawn_reader(None, stderr, rt_arc, db_clone, http_clone, url_regex);

        // Monitor exit
        let child_arc = self.child.clone();
        let rt_exit = self.runtime.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                let mut guard = child_arc.lock().await;
                if let Some(c) = guard.as_mut() {
                    if let Ok(Some(status)) = c.try_wait() {
                        *guard = None;
                        let mut rt = rt_exit.lock().unwrap();
                        rt.tunnel_running = false;
                        rt.tunnel_pid = None;
                        if rt.tunnel_logs.len() >= 80 {
                            rt.tunnel_logs.pop_front();
                        }
                        rt.tunnel_logs
                            .push_back(format!("[TUNNEL] Terminato con stato: {}", status));
                        break;
                    }
                } else {
                    break;
                }
            }
        });

        Ok(())
    }

    pub async fn stop_tunnel(&self) -> Result<(), String> {
        let mut guard = self.child.lock().await;
        if let Some(mut c) = guard.take() {
            let _ = c.kill().await;
        }
        let mut rt = self.runtime.lock().unwrap();
        rt.tunnel_running = false;
        rt.tunnel_pid = None;
        rt.tunnel_public_url = None;
        if rt.tunnel_logs.len() >= 80 {
            rt.tunnel_logs.pop_front();
        }
        rt.tunnel_logs
            .push_back("[TUNNEL] Arrestato dall'utente".into());
        Ok(())
    }

    pub async fn fetch_public_ip(&self) -> Result<String, String> {
        for endpoint in ["https://api.ipify.org", "https://ifconfig.me/ip"] {
            if let Ok(resp) = self.http.get(endpoint).send().await {
                if resp.status().is_success() {
                    if let Ok(txt) = resp.text().await {
                        let ip = txt.trim().to_string();
                        if !ip.is_empty() && ip.len() <= 64 {
                            let mut rt = self.runtime.lock().unwrap();
                            rt.public_ip = Some(ip.clone());
                            return Ok(ip);
                        }
                    }
                }
            }
        }
        Err("Impossibile rilevare l'IP pubblico".into())
    }

    pub async fn sync_ddns_now(&self, force: bool) -> Result<String, String> {
        let cfg = self.get_config();
        let ip = self.fetch_public_ip().await?;

        if !cfg.ddns_enabled && !force {
            return Ok(format!("IP pubblico rilevato: {} (DDNS disabilitato)", ip));
        }

        {
            let rt = self.runtime.lock().unwrap();
            if !force && rt.last_ddns_ip.as_deref() == Some(ip.as_str()) {
                return Ok(format!("IP invariato ({})", ip));
            }
        }

        let result_msg = match cfg.ddns_provider.as_str() {
            "cloudflare" => {
                let token = cfg.ddns_token.trim();
                let zone_id = cfg.ddns_zone_id.trim();
                let record = cfg.ddns_record_name.trim();
                if token.is_empty() || zone_id.is_empty() || record.is_empty() {
                    return Err("Configura Zone ID, API Token e Record Name per Cloudflare DNS".into());
                }

                let list_url = format!(
                    "https://api.cloudflare.com/client/v4/zones/{}/dns_records?type=A&name={}",
                    zone_id, record
                );
                let list_resp = self
                    .http
                    .get(&list_url)
                    .header("Authorization", format!("Bearer {}", token))
                    .send()
                    .await
                    .map_err(|e| format!("Errore Cloudflare API: {}", e))?;

                let list_json: serde_json::Value = list_resp
                    .json()
                    .await
                    .map_err(|e| format!("Risposta Cloudflare non valida: {}", e))?;

                let record_id = list_json["result"]
                    .as_array()
                    .and_then(|arr| arr.first())
                    .and_then(|item| item["id"].as_str())
                    .map(|s| s.to_string());

                let payload = serde_json::json!({
                    "type": "A",
                    "name": record,
                    "content": ip,
                    "ttl": 120,
                    "proxied": false
                });

                let update_resp = if let Some(rid) = record_id {
                    let patch_url = format!(
                        "https://api.cloudflare.com/client/v4/zones/{}/dns_records/{}",
                        zone_id, rid
                    );
                    self.http
                        .patch(&patch_url)
                        .header("Authorization", format!("Bearer {}", token))
                        .json(&payload)
                        .send()
                        .await
                } else {
                    let post_url = format!(
                        "https://api.cloudflare.com/client/v4/zones/{}/dns_records",
                        zone_id
                    );
                    self.http
                        .post(&post_url)
                        .header("Authorization", format!("Bearer {}", token))
                        .json(&payload)
                        .send()
                        .await
                }
                .map_err(|e| format!("Errore aggiornamento record Cloudflare: {}", e))?;

                if !update_resp.status().is_success() {
                    let status = update_resp.status();
                    let body = update_resp.text().await.unwrap_or_default();
                    return Err(format!("Cloudflare HTTP {}: {}", status, body));
                }

                format!("Cloudflare DNS {} -> {}", record, ip)
            }
            "duckdns" => {
                let domain = cfg.ddns_record_name.trim();
                let token = cfg.ddns_token.trim();
                if domain.is_empty() || token.is_empty() {
                    return Err("Configura dominio DuckDNS e Token".into());
                }
                let url = format!(
                    "https://www.duckdns.org/update?domains={}&token={}&ip={}",
                    domain, token, ip
                );
                let resp = self
                    .http
                    .get(&url)
                    .send()
                    .await
                    .map_err(|e| format!("Errore DuckDNS: {}", e))?;
                let text = resp.text().await.unwrap_or_default();
                if !text.trim().eq_ignore_ascii_case("OK") {
                    return Err(format!("DuckDNS ha risposto: {}", text));
                }
                format!("DuckDNS {} -> {}", domain, ip)
            }
            "custom" => {
                let tmpl = cfg.ddns_custom_url.trim();
                if tmpl.is_empty() {
                    return Err("Inserisci URL DDNS personalizzato".into());
                }
                let url = tmpl.replace("{ip}", &ip);
                let resp = self
                    .http
                    .get(&url)
                    .send()
                    .await
                    .map_err(|e| format!("Errore DDNS custom: {}", e))?;
                if !resp.status().is_success() {
                    return Err(format!("DDNS custom HTTP {}", resp.status()));
                }
                format!("DDNS Custom aggiornato -> {}", ip)
            }
            other => return Err(format!("Provider DDNS sconosciuto: {}", other)),
        };

        {
            let mut rt = self.runtime.lock().unwrap();
            rt.last_ddns_ip = Some(ip.clone());
            rt.last_ddns_sync = Some(Utc::now().to_rfc3339());
            rt.last_ddns_status = result_msg.clone();
        }

        notifications::emit_from_event(
            self.db.clone(),
            self.http.clone(),
            "ddns_updated",
            "",
            "DNS Dinamico",
            &result_msg,
        );

        Ok(result_msg)
    }

    pub fn spawn_background_loop(self: Arc<Self>) {
        let mgr = self.clone();
        tokio::spawn(async move {
            // Auto-start tunnel if configured
            let cfg = mgr.get_config();
            if cfg.tunnel_auto_start && (cfg.mode == "tunnel" || cfg.mode == "both") {
                if let Err(e) = mgr.start_tunnel().await {
                    tracing::warn!("Auto-start tunnel fallito: {}", e);
                }
            }

            // Initial public IP check
            let _ = mgr.fetch_public_ip().await;

            let mut last_ddns_check = std::time::Instant::now();
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                let cfg = mgr.get_config();
                if cfg.ddns_enabled && (cfg.mode == "dns" || cfg.mode == "both") {
                    let interval = cfg.ddns_interval_secs.max(60);
                    if last_ddns_check.elapsed().as_secs() >= interval {
                        last_ddns_check = std::time::Instant::now();
                        if let Err(e) = mgr.sync_ddns_now(false).await {
                            let mut rt = mgr.runtime.lock().unwrap();
                            rt.last_ddns_status = format!("Errore: {}", e);
                        }
                    }
                }
            }
        });
    }
}
