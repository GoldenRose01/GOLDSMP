import React, { useEffect, useRef, useState } from 'react';
import { api, getToken } from '../api/client';
import { HostSystemInfo, Instance, NodeSelfConfig, NotificationEntry } from '../types';
import {
  AlertTriangle,
  BatteryCharging,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Globe,
  HardDrive,
  Info,
  LogOut,
  Monitor,
  Network,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Server,
  Shield,
  Smartphone,
  Square,
  Terminal,
  Thermometer,
  Wifi,
} from 'lucide-react';

interface DeviceTelemetry {
  arch: string;
  os: string;
  hostname: string;
  is_termux: boolean;
  battery_percent?: number | null;
  battery_status?: string | null;
  temp_c?: number | null;
}

interface MobileSummaryResponse {
  system: HostSystemInfo;
  instances: Instance[];
  unread_notifications: number;
  effective_public_url?: string;
  lan_url?: string;
  tunnel_running: boolean;
  ntfy_enabled: boolean;
  ntfy_server: string;
  ntfy_topic: string;
  node_self?: NodeSelfConfig;
  device?: DeviceTelemetry;
}

interface MobileAppViewProps {
  onExitMobile: () => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}

type AppVersionMode = 'client' | 'host';
type MobileTab = 'servers' | 'host' | 'console' | 'notifications' | 'connect';

const MOBILE_HOST_PRESETS = [
  {
    template_id: 'horizon-mc',
    label: 'Horizon MC (Rust)',
    desc: 'Ultra-leggero per ARM64/Tablet',
    port: 25565,
    ram: 512,
    players: 15,
  },
  {
    template_id: 'minecraft-java',
    label: 'Minecraft Paper Light',
    desc: 'Java Edition ottimizzato 1 GB',
    port: 25565,
    ram: 1024,
    players: 10,
  },
  {
    template_id: 'generic-nodejs',
    label: 'Bot Discord / Node.js',
    desc: 'Consumo minimo 256 MB',
    port: 3000,
    ram: 256,
    players: 0,
  },
  {
    template_id: 'generic-python',
    label: 'Microservizio Python',
    desc: 'API o Bot Python 256 MB',
    port: 5000,
    ram: 256,
    players: 0,
  },
];

export const MobileAppView: React.FC<MobileAppViewProps> = ({
  onExitMobile,
  onLogout,
  onNotify,
}) => {
  const initialMode: AppVersionMode =
    typeof window !== 'undefined' &&
    (window.location.search.includes('mode=host') ||
      window.location.pathname.includes('/mobile/host'))
      ? 'host'
      : 'client';

  const [appMode, setAppMode] = useState<AppVersionMode>(initialMode);
  const [tab, setTab] = useState<MobileTab>(initialMode === 'host' ? 'host' : 'servers');
  const [summary, setSummary] = useState<MobileSummaryResponse | null>(null);
  const [notifs, setNotifs] = useState<NotificationEntry[]>([]);
  const [unread, setUnread] = useState(0);
  const [sseConnected, setSseConnected] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hostBusy, setHostBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Quick mini-server create form
  const [newName, setNewName] = useState('MiniServer-Mobile');
  const [newPresetIdx, setNewPresetIdx] = useState(0);

  // Console state
  const [consoleInstId, setConsoleInstId] = useState<string>('');
  const [consoleLines, setConsoleLines] = useState<string[]>([]);
  const [cmdInput, setCmdInput] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const consoleEndRef = useRef<HTMLDivElement | null>(null);

  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const loadSummary = async () => {
    try {
      const s = await api<MobileSummaryResponse>('/api/mobile/summary');
      setSummary(s);
      setUnread(s.unread_notifications);
      if (!consoleInstId && s.instances.length > 0) {
        setConsoleInstId(s.instances[0].id);
      }
    } catch {}
  };

  const loadNotifications = async () => {
    try {
      const res = await api<{ notifications: NotificationEntry[]; unread_count: number }>(
        '/api/notifications?limit=50'
      );
      setNotifs(res.notifications || []);
      setUnread(res.unread_count || 0);
    } catch {}
  };

  useEffect(() => {
    loadSummary();
    loadNotifications();
    const timer = setInterval(loadSummary, 5000);
    return () => clearInterval(timer);
  }, []);

  // Real-time SSE notification stream
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const es = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('notification', (ev: MessageEvent) => {
      try {
        const entry: NotificationEntry = JSON.parse(ev.data);
        setNotifs((prev) => [entry, ...prev].slice(0, 60));
        setUnread((u) => u + 1);
        showOsNotification(entry.title, entry.body);
      } catch {}
    });
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, []);

  const showOsNotification = (title: string, body: string) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'SHOW_NOTIFICATION',
        title,
        body,
        url: '/mobile',
      });
    } else {
      try {
        new Notification(title, { body, icon: '/favicon.svg' });
      } catch {}
    }
  };

  // WebSocket live console when Console tab is active
  useEffect(() => {
    if (tab !== 'console' || !consoleInstId) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    const token = getToken();
    if (!token) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${proto}//${window.location.host}/api/instances/${consoleInstId}/console?token=${encodeURIComponent(token)}`
    );
    setConsoleLines([]);
    ws.onmessage = (ev) => {
      setConsoleLines((prev) => [...prev.slice(-150), String(ev.data)]);
    };
    wsRef.current = ws;
    return () => {
      ws.close();
    };
  }, [tab, consoleInstId]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [consoleLines]);

  const switchAppMode = (mode: AppVersionMode) => {
    setAppMode(mode);
    const nextUrl = mode === 'host' ? '/mobile?mode=host' : '/mobile';
    window.history.replaceState({}, '', nextUrl);
    if (mode === 'host') {
      setTab('host');
    } else if (tab === 'host') {
      setTab('servers');
    }
  };

  const copyText = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    onNotify('Copiato negli appunti');
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleAction = async (instId: string, action: 'start' | 'stop' | 'restart') => {
    setBusyId(instId);
    try {
      await api(`/api/instances/${instId}/${action}`, { method: 'POST' });
      onNotify(`Comando ${action} inviato`);
      setTimeout(loadSummary, 700);
    } catch (e: any) {
      onNotify(e.message || 'Errore azione');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickCreateHostServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const preset = MOBILE_HOST_PRESETS[newPresetIdx];
    setHostBusy(true);
    try {
      const created = await api<Instance>('/api/instances', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim() || preset.label,
          template_id: preset.template_id,
          port: preset.port,
          max_memory_mb: preset.ram,
          max_players: preset.players,
          auto_start: true,
          auto_restart: true,
        }),
      });
      onNotify(`Mini-server "${created.name}" creato!`);
      await loadSummary();
      setTab('servers');
    } catch (err: any) {
      onNotify(err.message || 'Errore creazione mini-server');
    } finally {
      setHostBusy(false);
    }
  };

  const toggleHostAgentRole = async () => {
    if (!summary?.node_self) return;
    setHostBusy(true);
    try {
      const nextRole = summary.node_self.role === 'agent' ? 'controller' : 'agent';
      await api('/api/nodes/self', {
        method: 'PUT',
        body: JSON.stringify({
          role: nextRole,
          node_name: summary.node_self.node_name || summary.device?.hostname || 'Mobile-Host',
          rotate_token: false,
        }),
      });
      onNotify(
        nextRole === 'agent'
          ? 'Dispositivo impostato come Nodo Host Agent!'
          : 'Dispositivo impostato come Controller autonomo'
      );
      await loadSummary();
    } catch (err: any) {
      onNotify(err.message || 'Errore cambio ruolo nodo');
    } finally {
      setHostBusy(false);
    }
  };

  const toggleTunnelFromMobile = async () => {
    setHostBusy(true);
    try {
      if (summary?.tunnel_running) {
        await api('/api/remote/tunnel/stop', { method: 'POST' });
        onNotify('Tunnel arrestato');
      } else {
        await api('/api/remote/tunnel/start', { method: 'POST' });
        onNotify('Tunnel avviato! Attendi qualche secondo per l\'URL...');
      }
      setTimeout(loadSummary, 1500);
    } catch (err: any) {
      onNotify(err.message || 'Errore tunnel (installa cloudflared da Desktop o Termux)');
    } finally {
      setHostBusy(false);
    }
  };

  const sendCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consoleInstId || !cmdInput.trim()) return;
    const cmd = cmdInput.trim();
    setCmdInput('');
    try {
      await api(`/api/instances/${consoleInstId}/command`, {
        method: 'POST',
        body: JSON.stringify({ command: cmd }),
      });
    } catch (err: any) {
      onNotify(err.message || 'Errore invio comando');
    }
  };

  const requestPushPerm = async () => {
    if (typeof Notification === 'undefined') return;
    const p = await Notification.requestPermission();
    setNotifPerm(p);
    if (p === 'granted') {
      onNotify('Notifiche Push Mobile attivate!');
    }
  };

  const markAllRead = async () => {
    await api('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    setUnread(0);
    setNotifs((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const severityIcon = (sev: string) => {
    if (sev === 'critical') return <AlertTriangle size={16} color="#ef4444" />;
    if (sev === 'warning') return <AlertTriangle size={16} color="#f59e0b" />;
    if (sev === 'success') return <CheckCircle2 size={16} color="#22c55e" />;
    return <Info size={16} color="#38bdf8" />;
  };

  const navTabs =
    appMode === 'host'
      ? [
          { id: 'host' as MobileTab, label: 'Host', icon: HardDrive },
          { id: 'servers' as MobileTab, label: 'Istanze', icon: Server },
          { id: 'console' as MobileTab, label: 'Console', icon: Terminal },
          { id: 'notifications' as MobileTab, label: 'Avvisi', icon: Bell, badge: unread },
          { id: 'connect' as MobileTab, label: 'Rete', icon: Globe },
        ]
      : [
          { id: 'servers' as MobileTab, label: 'Server', icon: Server },
          { id: 'console' as MobileTab, label: 'Console', icon: Terminal },
          { id: 'notifications' as MobileTab, label: 'Notifiche', icon: Bell, badge: unread },
          { id: 'connect' as MobileTab, label: 'Rete', icon: Globe },
        ];

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const termuxOneLiner = `curl -fsSL ${originUrl}/api/mobile/host-installer.sh | bash`;

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: '#09090d',
        color: '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        paddingBottom: 74,
      }}
    >
      {/* Top Mobile Header with Version Switcher */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: 'rgba(12, 12, 18, 0.94)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid rgba(245, 185, 50, 0.2)',
          padding: '10px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: 'rgba(245, 185, 50, 0.16)',
                border: '1px solid #f5b932',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {appMode === 'host' ? (
                <HardDrive size={17} color="#f5b932" />
              ) : (
                <Smartphone size={17} color="#f5b932" />
              )}
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                {appMode === 'host' ? 'GOLDSMP Mini-Host' : 'GOLDSMP Client'}
              </div>
              <div
                style={{
                  fontSize: 10.5,
                  color: sseConnected ? '#4ade80' : '#f59e0b',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Wifi size={10} />
                <span>
                  {sseConnected ? 'Live Push Connesso' : 'Riconnessione...'}
                  {summary?.device?.arch ? ` • ${summary.device.arch}` : ''}
                </span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '5px 9px', fontSize: 11.5 }}
              onClick={onExitMobile}
              title="Vista Desktop"
            >
              <Monitor size={13} />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '5px 8px' }}
              onClick={onLogout}
              title="Esci"
            >
              <LogOut size={13} />
            </button>
          </div>
        </div>

        {/* Version Switcher: Client vs Host Mini-Server */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 6,
            background: 'rgba(255,255,255,0.03)',
            padding: 3,
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => switchAppMode('client')}
            style={{
              padding: '6px 8px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              background: appMode === 'client' ? '#f5b932' : 'transparent',
              color: appMode === 'client' ? '#09090d' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Smartphone size={13} />
            <span>Client (Telecomando)</span>
          </button>
          <button
            type="button"
            onClick={() => switchAppMode('host')}
            style={{
              padding: '6px 8px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              background: appMode === 'host' ? '#f5b932' : 'transparent',
              color: appMode === 'host' ? '#09090d' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <HardDrive size={13} />
            <span>Host (Mini-Server)</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main style={{ flex: 1, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {tab === 'host' && (
          <>
            {/* Device Hardware & Battery Telemetry */}
            <div className="card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>Stato Dispositivo Host</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {summary?.device?.hostname || 'Dispositivo'} • {summary?.device?.os || 'linux'}/{summary?.device?.arch || 'arm64'}
                    {summary?.device?.is_termux ? ' (Termux Android)' : ''}
                  </div>
                </div>
                <span className="status-badge status-running">
                  <span className="status-dot" />
                  HOST ATTIVO
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div style={{ padding: 10, borderRadius: 8, background: 'rgba(255,255,255,0.03)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Cpu size={12} /> CPU & RAM
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>
                    {summary?.system ? `${summary.system.cpu_usage_percent.toFixed(0)}% CPU` : '--'} •{' '}
                    {summary?.system
                      ? `${Math.round(summary.system.used_memory_mb)}/${Math.round(summary.system.total_memory_mb)} MB`
                      : '--'}
                  </div>
                </div>

                <div style={{ padding: 10, borderRadius: 8, background: 'rgba(255,255,255,0.03)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <BatteryCharging size={12} /> Batteria & Temp
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>
                      {summary?.device?.battery_percent != null
                        ? `${summary.device.battery_percent}%`
                        : 'Alimentato'}
                    </span>
                    {summary?.device?.temp_c != null && (
                      <span style={{ fontSize: 12, color: '#f5b932', display: 'flex', alignItems: 'center', gap: 2 }}>
                        <Thermometer size={12} />
                        {summary.device.temp_c.toFixed(1)}°C
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Create Mini-Server */}
            <form onSubmit={handleQuickCreateHostServer} className="card" style={{ padding: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>
                Crea Mini-Server su questo Dispositivo
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Preset leggeri ottimizzati per smartphone e tablet riciclati.
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <input
                  className="input"
                  placeholder="Nome Mini-Server"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {MOBILE_HOST_PRESETS.map((p, idx) => (
                    <button
                      key={p.template_id}
                      type="button"
                      onClick={() => setNewPresetIdx(idx)}
                      style={{
                        textAlign: 'left',
                        padding: 10,
                        borderRadius: 8,
                        cursor: 'pointer',
                        color: 'inherit',
                        border:
                          newPresetIdx === idx
                            ? '1px solid #f5b932'
                            : '1px solid var(--border-subtle)',
                        background:
                          newPresetIdx === idx
                            ? 'rgba(245, 185, 50, 0.12)'
                            : 'rgba(255,255,255,0.02)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{p.label}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {p.desc}
                      </div>
                    </button>
                  ))}
                </div>

                <button type="submit" className="btn btn-primary" disabled={hostBusy}>
                  <Plus size={15} />
                  <span>{hostBusy ? 'Creazione...' : 'Crea & Avvia Mini-Server'}</span>
                </button>
              </div>
            </form>

            {/* Expose Mini-Server & Pair as Multi-Node Agent */}
            <div className="card" style={{ padding: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                Esposizione & Collegamento al Pannello Principale
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontSize: 12.5 }}>
                    <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Shield size={14} color="#f5b932" /> Tunnel Remoto (Zero Porte)
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {summary?.tunnel_running
                        ? summary.effective_public_url || 'Tunnel attivo'
                        : 'Esponi il mini-server fuori dal Wi-Fi'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn ${summary?.tunnel_running ? 'btn-danger' : 'btn-primary'}`}
                    style={{ fontSize: 12, padding: '6px 10px' }}
                    disabled={hostBusy}
                    onClick={toggleTunnelFromMobile}
                  >
                    {summary?.tunnel_running ? 'Ferma' : 'Avvia Tunnel'}
                  </button>
                </div>

                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 12.5 }}>
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Network size={14} color="#f5b932" /> Ruolo Nodo Agent
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        Attuale: <strong>{summary?.node_self?.role || 'controller'}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: 12, padding: '6px 10px' }}
                      disabled={hostBusy}
                      onClick={toggleHostAgentRole}
                    >
                      {summary?.node_self?.role === 'agent' ? 'Passa a Controller' : 'Attiva Agent'}
                    </button>
                  </div>

                  {summary?.node_self && (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'rgba(255,255,255,0.03)',
                        fontSize: 11.5,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ wordBreak: 'break-all' }}>
                          URL: <code>{summary.effective_public_url || summary.lan_url || originUrl}</code>
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '3px 6px' }}
                          onClick={() =>
                            copyText(
                              'nurl',
                              summary.effective_public_url || summary.lan_url || originUrl
                            )
                          }
                        >
                          {copiedKey === 'nurl' ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ wordBreak: 'break-all' }}>
                          Token: <code>{summary.node_self.pairing_token}</code>
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '3px 6px' }}
                          onClick={() => copyText('ntok', summary.node_self!.pairing_token)}
                        >
                          {copiedKey === 'ntok' ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Android Termux 1-Click Installer */}
            <div className="card" style={{ padding: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 4 }}>
                Installa su Vecchio Smartphone / Tablet Android (Termux)
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Esegui questo comando su Termux per compilare GOLDSMP nativo ARM64 con wake-lock anti-sospensione:
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 10,
                  borderRadius: 8,
                  background: '#050508',
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  overflowX: 'auto',
                  color: '#f5b932',
                }}
              >
                {termuxOneLiner}
              </pre>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1, fontSize: 12 }}
                  onClick={() => copyText('termux', termuxOneLiner)}
                >
                  <Copy size={13} />
                  <span>Copia Comando</span>
                </button>
                <a
                  href="/api/mobile/host-installer.sh"
                  download="goldsmp-mobile-host.sh"
                  className="btn btn-primary"
                  style={{ flex: 1, fontSize: 12 }}
                >
                  <Download size={13} />
                  <span>Scarica Script</span>
                </a>
              </div>
            </div>
          </>
        )}

        {tab === 'servers' && (
          <>
            {summary?.system && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 10,
                }}
              >
                <div className="card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Cpu size={12} />
                    <span>CPU Host</span>
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: '#f5b932' }}>
                    {summary.system.cpu_usage_percent.toFixed(1)}%
                  </div>
                </div>
                <div className="card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>RAM Host</div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                    {Math.round(summary.system.used_memory_mb)} / {Math.round(summary.system.total_memory_mb)} MB
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Istanze ({summary?.instances.length || 0})</h3>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={loadSummary}
              >
                <RefreshCw size={13} />
                <span>Aggiorna</span>
              </button>
            </div>

            {(summary?.instances || []).map((inst) => (
              <div key={inst.id} className="card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{inst.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                      Porta :{inst.port} • {inst.active_players.length}/{inst.max_players} giocatori • {Math.round(inst.memory_mb)} MB
                    </div>
                  </div>
                  <span className={`status-badge status-${inst.status}`}>
                    <span className="status-dot" />
                    {inst.status}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '8px 6px', fontSize: 12 }}
                    disabled={busyId === inst.id || inst.status === 'running'}
                    onClick={() => handleAction(inst.id, 'start')}
                  >
                    <Play size={13} />
                    <span>Avvia</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '8px 6px', fontSize: 12 }}
                    disabled={busyId === inst.id}
                    onClick={() => handleAction(inst.id, 'restart')}
                  >
                    <RotateCcw size={13} />
                    <span>Riavvia</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ padding: '8px 6px', fontSize: 12 }}
                    disabled={busyId === inst.id || inst.status === 'stopped'}
                    onClick={() => handleAction(inst.id, 'stop')}
                  >
                    <Square size={13} />
                    <span>Stop</span>
                  </button>
                </div>
              </div>
            ))}
          </>
        )}

        {tab === 'console' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
            <select
              className="input"
              value={consoleInstId}
              onChange={(e) => setConsoleInstId(e.target.value)}
            >
              {(summary?.instances || []).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.status})
                </option>
              ))}
            </select>

            <div
              style={{
                flex: 1,
                minHeight: 300,
                maxHeight: '55dvh',
                overflowY: 'auto',
                background: '#050508',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: 10,
                fontFamily: 'var(--font-mono)',
                fontSize: 11.5,
                lineHeight: 1.45,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {consoleLines.length === 0 ? (
                <span style={{ color: 'var(--text-muted)' }}>In attesa di output console...</span>
              ) : (
                consoleLines.map((l, idx) => <div key={idx}>{l}</div>)
              )}
              <div ref={consoleEndRef} />
            </div>

            <form onSubmit={sendCommand} style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder="Invia comando console..."
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                <Send size={15} />
              </button>
            </form>
          </div>
        )}

        {tab === 'notifications' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
              <div
                className="card"
                style={{
                  padding: 12,
                  borderColor: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12.5 }}>
                  Attiva le notifiche native sul telefono per ricevere avvisi istantanei.
                </div>
                <button type="button" className="btn btn-primary" style={{ fontSize: 12 }} onClick={requestPushPerm}>
                  Attiva
                </button>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Notifiche ({notifs.length})</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: 12, padding: '5px 10px' }}
                  onClick={() =>
                    api('/api/notifications/test', { method: 'POST', body: JSON.stringify({}) }).then(() =>
                      onNotify('Notifica test inviata')
                    )
                  }
                >
                  Test
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: 12, padding: '5px 10px' }}
                  onClick={markAllRead}
                >
                  <CheckCheck size={13} />
                  <span>Segna lette</span>
                </button>
              </div>
            </div>

            {notifs.length === 0 ? (
              <div className="card" style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)' }}>
                Nessuna notifica ricevuta.
              </div>
            ) : (
              notifs.map((n) => (
                <div
                  key={n.id}
                  className="card"
                  style={{
                    padding: 12,
                    borderColor: n.is_read ? 'var(--border-subtle)' : 'rgba(245, 185, 50, 0.5)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <div style={{ marginTop: 2 }}>{severityIcon(n.severity)}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{n.title}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                        {n.body}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                        {new Date(n.created_at).toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'connect' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card" style={{ padding: 14 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Stato Connessione Remota</h3>
              <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>URL Remoto (Tunnel / DNS):</span>
                  <div style={{ fontWeight: 600, color: '#4ade80', wordBreak: 'break-all' }}>
                    {summary?.effective_public_url || 'Non configurato'}
                  </div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>URL LAN Locale:</span>
                  <div style={{ fontFamily: 'var(--font-mono)' }}>{summary?.lan_url || 'N/D'}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Push Background (ntfy):</span>
                  <div>
                    {summary?.ntfy_enabled ? (
                      <span style={{ color: '#4ade80' }}>
                        Attivo ({summary.ntfy_server}/{summary.ntfy_topic})
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-secondary)' }}>Non attivo (configurabile da Desktop)</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <button type="button" className="btn btn-primary" onClick={onExitMobile}>
              <Monitor size={15} />
              <span>Passa al Pannello Desktop Completo</span>
            </button>
          </div>
        )}
      </main>

      {/* Bottom Native-Like Navigation Bar */}
      <nav
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          height: 64,
          background: 'rgba(12, 12, 18, 0.96)',
          backdropFilter: 'blur(12px)',
          borderTop: '1px solid rgba(245, 185, 50, 0.2)',
          display: 'grid',
          gridTemplateColumns: `repeat(${navTabs.length}, 1fr)`,
          zIndex: 40,
        }}
      >
        {navTabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              style={{
                background: 'none',
                border: 'none',
                color: active ? '#f5b932' : '#94a3b8',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: active ? 700 : 500,
                position: 'relative',
                cursor: 'pointer',
              }}
            >
              <div style={{ position: 'relative' }}>
                <Icon size={19} />
                {item.badge && item.badge > 0 ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: -5,
                      right: -9,
                      background: '#ef4444',
                      color: '#fff',
                      borderRadius: 99,
                      fontSize: 9.5,
                      padding: '0 5px',
                      fontWeight: 700,
                    }}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
