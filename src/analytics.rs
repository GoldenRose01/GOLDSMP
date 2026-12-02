use crate::db::Database;
use crate::files::dir_size_mb;
use crate::models::HostSystemInfo;
use crate::process_manager::ProcessManager;
use chrono::Utc;
use rusqlite::params;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock, RwLock};
use sysinfo::{Disks, Networks, Pid, ProcessesToUpdate, System};

static HOST_INFO_CACHE: OnceLock<RwLock<HostSystemInfo>> = OnceLock::new();

fn compute_host_system_info(sys: &mut System, disks: &Disks) -> HostSystemInfo {
    let mut total_disk: u64 = 0;
    let mut avail_disk: u64 = 0;
    for d in disks.list() {
        if d.mount_point() == std::path::Path::new("/") {
            total_disk = d.total_space();
            avail_disk = d.available_space();
            break;
        }
    }
    if total_disk == 0 {
        for d in disks.list() {
            total_disk += d.total_space();
            avail_disk += d.available_space();
        }
    }

    let my_pid = Pid::from_u32(std::process::id());
    let panel_memory_mb = sys
        .process(my_pid)
        .map(|p| (p.memory() as f64) / (1024.0 * 1024.0))
        .unwrap_or(12.0);

    let cpu_brand = sys
        .cpus()
        .first()
        .map(|c| c.brand().to_string())
        .unwrap_or_else(|| "CPU".into());

    HostSystemInfo {
        hostname: System::host_name().unwrap_or_else(|| "localhost".into()),
        os_name: System::name().unwrap_or_else(|| "Linux".into()),
        os_version: System::os_version().unwrap_or_default(),
        kernel_version: System::kernel_version().unwrap_or_default(),
        cpu_brand,
        cpu_cores: sys.cpus().len(),
        cpu_usage_percent: sys.global_cpu_usage(),
        total_memory_mb: sys.total_memory() / (1024 * 1024),
        used_memory_mb: sys.used_memory() / (1024 * 1024),
        total_disk_gb: (total_disk as f64) / (1024.0 * 1024.0 * 1024.0),
        used_disk_gb: ((total_disk.saturating_sub(avail_disk)) as f64) / (1024.0 * 1024.0 * 1024.0),
        uptime_secs: System::uptime(),
        panel_memory_mb,
        panel_version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

pub fn get_host_system_info() -> HostSystemInfo {
    let cache = HOST_INFO_CACHE.get_or_init(|| {
        let mut sys = System::new();
        sys.refresh_cpu_all();
        sys.refresh_memory();
        let my_pid = Pid::from_u32(std::process::id());
        sys.refresh_processes(ProcessesToUpdate::Some(&[my_pid]));
        let disks = Disks::new_with_refreshed_list();
        RwLock::new(compute_host_system_info(&mut sys, &disks))
    });
    cache.read().unwrap().clone()
}

pub fn spawn_telemetry_collector(db: Database, pm: Arc<ProcessManager>) {
    tokio::spawn(async move {
        let mut sys = System::new();
        sys.refresh_cpu_all();
        sys.refresh_memory();
        let mut disks = Disks::new_with_refreshed_list();
        let mut networks = Networks::new_with_refreshed_list();
        let mut tick: u64 = 0;

        // Seed initial host info cache immediately
        {
            let my_pid = Pid::from_u32(std::process::id());
            sys.refresh_processes(ProcessesToUpdate::Some(&[my_pid]));
            let initial = compute_host_system_info(&mut sys, &disks);
            let cache = HOST_INFO_CACHE.get_or_init(|| RwLock::new(initial.clone()));
            if let Ok(mut w) = cache.write() {
                *w = initial;
            }
        }

        loop {
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
            tick += 1;

            let instances = pm.list_instances();
            let my_pid = Pid::from_u32(std::process::id());
            let mut pids_to_refresh: Vec<Pid> = Vec::with_capacity(instances.len() + 1);
            pids_to_refresh.push(my_pid);
            for inst in &instances {
                if let Some(p) = inst.pid {
                    pids_to_refresh.push(Pid::from_u32(p));
                }
            }

            sys.refresh_cpu_usage();
            sys.refresh_memory();
            sys.refresh_processes(ProcessesToUpdate::Some(&pids_to_refresh));
            disks.refresh();
            networks.refresh();

            // Update cached HostSystemInfo so API/Sentinel reads are O(1)
            let host_snapshot = compute_host_system_info(&mut sys, &disks);
            if let Some(cache) = HOST_INFO_CACHE.get() {
                if let Ok(mut w) = cache.write() {
                    *w = host_snapshot.clone();
                }
            }

            let now = Utc::now().timestamp();
            let host_cpu = host_snapshot.cpu_usage_percent as f64;
            let host_mem_mb = host_snapshot.used_memory_mb as f64;
            let host_disk_mb = host_snapshot.used_disk_gb * 1024.0;

            let mut net_rx_kb = 0.0;
            let mut net_tx_kb = 0.0;
            for (_name, data) in networks.list() {
                net_rx_kb += (data.received() as f64) / 1024.0;
                net_tx_kb += (data.transmitted() as f64) / 1024.0;
            }

            // Stagger disk size scanning in spawn_blocking so 100+ instances never block async runtime
            let disk_batch_targets: Vec<(String, PathBuf)> = instances
                .iter()
                .enumerate()
                .filter(|(idx, inst)| {
                    (tick == 1 && *idx < 12)
                        || (inst.disk_mb == 0.0 && (*idx as u64) % 6 == tick % 6)
                        || ((*idx as u64) % 12 == tick % 12)
                })
                .map(|(_, inst)| (inst.id.clone(), PathBuf::from(&inst.work_dir)))
                .collect();

            if !disk_batch_targets.is_empty() {
                let pm_disk = pm.clone();
                tokio::task::spawn_blocking(move || {
                    for (id, path) in disk_batch_targets {
                        let mb = dir_size_mb(&path);
                        pm_disk.update_instance_disk_mb(&id, mb);
                    }
                });
            }

            let mut total_players: i64 = 0;
            let mut per_inst_records: Vec<(String, f64, f64, f64, i64)> =
                Vec::with_capacity(instances.len());

            {
                let mut map = pm.runtimes.lock().unwrap();
                for inst in &instances {
                    let mut inst_cpu = 0.0f32;
                    let mut inst_mem = 0.0f64;
                    if let Some(pid_u32) = inst.pid {
                        if let Some(proc) = sys.process(Pid::from_u32(pid_u32)) {
                            inst_cpu = proc.cpu_usage();
                            inst_mem = (proc.memory() as f64) / (1024.0 * 1024.0);
                        }
                    }

                    let inst_disk = if let Some(rt) = map.get_mut(&inst.id) {
                        rt.cpu_percent = inst_cpu;
                        rt.memory_mb = inst_mem;
                        rt.disk_mb
                    } else {
                        inst.disk_mb
                    };

                    let players_cnt = inst.active_players.len() as i64;
                    total_players += players_cnt;
                    per_inst_records.push((
                        inst.id.clone(),
                        inst_cpu as f64,
                        inst_mem,
                        inst_disk,
                        players_cnt,
                    ));
                }
            }

            // Persist telemetry batch to SQLite inside a single transaction (~50x faster for 100+ servers)
            {
                let mut conn = db.conn();
                if let Ok(tx) = conn.transaction() {
                    let _ = tx.execute(
                        "INSERT INTO metrics_history (timestamp, instance_id, cpu_percent, memory_mb, disk_mb, net_rx_kb, net_tx_kb, players_online)
                         VALUES (?1, 'host', ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![now, host_cpu, host_mem_mb, host_disk_mb, net_rx_kb, net_tx_kb, total_players],
                    );
                    if let Ok(mut stmt) = tx.prepare_cached(
                        "INSERT INTO metrics_history (timestamp, instance_id, cpu_percent, memory_mb, disk_mb, net_rx_kb, net_tx_kb, players_online)
                         VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, ?6)",
                    ) {
                        for (iid, icpu, imem, idisk, iplayers) in per_inst_records {
                            let _ = stmt.execute(params![now, iid, icpu, imem, idisk, iplayers]);
                        }
                    }

                    // Prune old telemetry & personal session/audit records once per hour (GDPR Art. 5 retention)
                    if tick % 720 == 0 {
                        let retention_days = db.get_panel_settings().metrics_retention_days.max(1);
                        let cutoff = now - (retention_days * 86400);
                        let _ = tx.execute(
                            "DELETE FROM metrics_history WHERE timestamp < ?1",
                            params![cutoff],
                        );
                        let session_cutoff = (Utc::now() - chrono::Duration::days(retention_days)).to_rfc3339();
                        let _ = tx.execute(
                            "DELETE FROM player_sessions WHERE left_at IS NOT NULL AND joined_at < ?1",
                            params![session_cutoff],
                        );
                        let audit_cutoff = (Utc::now() - chrono::Duration::days(retention_days.max(30))).to_rfc3339();
                        let _ = tx.execute(
                            "DELETE FROM audit_logs WHERE timestamp < ?1",
                            params![audit_cutoff],
                        );
                    }
                    let _ = tx.commit();
                };
            }
        }
    });
}
