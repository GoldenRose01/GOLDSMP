import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  MobilePushConfig,
  NotificationEntry,
  RemoteAccessConfig,
  RemoteAccessStatus,
} from '../types';
import {
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Play,
  RefreshCw,
  Server,
  Shield,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';

interface RemoteAndMobilePageProps {
  onNotify: (msg: string) => void;
  onOpenMobileApp: () => void;
}

const EVENT_OPTIONS = [
  { id: '*', label: 'Tutti gli eventi' },
  { id: 'instance_crashed', label: 'Crash Istanza' },
  { id: 'instance_started', label: 'Avvio Istanza' },
  { id: 'instance_stopped', label: 'Arresto Istanza' },
  { id: 'player_joined', label: 'Giocatore Connesso' },
  { id: 'player_left', label: 'Giocatore Disconnesso' },
  { id: 'sentinel_alert', label: 'Allarme Sentinel' },
  { id: 'backup_created', label: 'Backup Completato' },
  { id: 'tunnel_started', label: 'Tunnel Remoto Attivo' },
  { id: 'ddns_updated', label: 'DNS Dinamico Aggiornato' },
];

export const RemoteAndMobilePage: React.FC<RemoteAndMobilePageProps> = ({
  onNotify,
  onOpenMobileApp,
}) => {
  const [tab, setTab] = useState<'remote' | 'mobile'>('remote');
  const [status, setStatus] = useState<RemoteAccessStatus | null>(null);
  const [cfg, setCfg] = useState<RemoteAccessConfig | null>(null);
  const [pushCfg, setPushCfg] = useState<MobilePushConfig | null>(null);
  const [notifs, setNotifs] = useState<NotificationEntry[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [busy, setBusy] = useState(false);
  const [installingCf, setInstallingCf] = useState(false);
  const [syncingDdns, setSyncingDdns] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const loadAll = async () => {
    try {
      const [rem, mCfg, nRes] = await Promise.all([
        api<RemoteAccessStatus>('/api/remote/status'),
        api<MobilePushConfig>('/api/mobile/config'),
        api<{ notifications: NotificationEntry[]; unread_count: number }>('/api/notifications?limit=25'),
      ]);
      setStatus(rem);
      setCfg((prev) => prev || rem.config);
      setPushCfg((prev) => prev || mCfg);
      setNotifs(nRes.notifications || []);
      setUnreadCount(nRes.unread_count || 0);
    } catch (e: any) {
      onNotify(e.message || 'Errore caricamento accesso remoto');
    }
  };

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      api<RemoteAccessStatus>('/api/remote/status')
        .then((rem) => setStatus(rem))
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const copyText = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    onNotify('Copiato negli appunti');
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const saveRemoteConfig = async () => {
    if (!cfg) return;
    setBusy(true);
    try {
      const updated = await api<RemoteAccessStatus>('/api/remote/config', {
        method: 'PUT',
        body: JSON.stringify(cfg),
      });
      setStatus(updated);
      setCfg(updated.config);
      onNotify('Configurazione Accesso Remoto salvata');
    } catch (e: any) {
      onNotify(e.message || 'Errore salvataggio');
    } finally {
      setBusy(false);
    }
  };

  const handleInstallCloudflared = async () => {
    setInstallingCf(true);
    try {
      const res = await api<{ ok: boolean; path: string }>('/api/remote/tunnel/install', {
        method: 'POST',
      });
      onNotify(`cloudflared installato in ${res.path}`);
      await loadAll();
    } catch (e: any) {
      onNotify(e.message || 'Errore installazione cloudflared');
    } finally {
      setInstallingCf(false);
    }
  };

  const handleStartTunnel = async () => {
    if (cfg) {
      await api<RemoteAccessStatus>('/api/remote/config', {
        method: 'PUT',
        body: JSON.stringify(cfg),
      }).catch(() => {});
    }
    setBusy(true);
    try {
      const res = await api<RemoteAccessStatus>('/api/remote/tunnel/start', { method: 'POST' });
      setStatus(res);
      onNotify('Tunnel remoto avviato! Attendi qualche secondo per l\'URL pubblico...');
    } catch (e: any) {
      onNotify(e.message || 'Errore avvio tunnel');
    } finally {
      setBusy(false);
    }
  };

  const handleStopTunnel = async () => {
    setBusy(true);
    try {
      const res = await api<RemoteAccessStatus>('/api/remote/tunnel/stop', { method: 'POST' });
      setStatus(res);
      onNotify('Tunnel remoto arrestato');
    } catch (e: any) {
      onNotify(e.message || 'Errore arresto tunnel');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncDdns = async () => {
    if (cfg) {
      await api<RemoteAccessStatus>('/api/remote/config', {
        method: 'PUT',
        body: JSON.stringify(cfg),
      }).catch(() => {});
    }
    setSyncingDdns(true);
    try {
      const res = await api<{ ok: boolean; message: string }>('/api/remote/ddns/sync', {
        method: 'POST',
      });
      onNotify(res.message);
      await loadAll();
    } catch (e: any) {
      onNotify(e.message || 'Errore sincronizzazione DDNS');
    } finally {
      setSyncingDdns(false);
    }
  };

  const saveMobileConfig = async () => {
    if (!pushCfg) return;
    setBusy(true);
    try {
      const updated = await api<MobilePushConfig>('/api/mobile/config', {
        method: 'PUT',
        body: JSON.stringify(pushCfg),
      });
      setPushCfg(updated);
      onNotify('Impostazioni Notifiche Mobile salvate');
    } catch (e: any) {
      onNotify(e.message || 'Errore salvataggio notifiche mobile');
    } finally {
      setBusy(false);
    }
  };

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      onNotify('Notifiche browser non supportate su questo dispositivo');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      onNotify('Notifiche OS / PWA abilitate!');
    } else {
      onNotify(`Permesso notifiche: ${perm}`);
    }
  };

  const sendTestNotification = async () => {
    try {
      await api('/api/notifications/test', { method: 'POST', body: JSON.stringify({}) });
      onNotify('Notifica di test inviata!');
      setTimeout(loadAll, 500);
    } catch (e: any) {
      onNotify(e.message || 'Errore invio test');
    }
  };

  const toggleEvent = (eventId: string) => {
    if (!pushCfg) return;
    if (eventId === '*') {
      setPushCfg({ ...pushCfg, notify_events: ['*'] });
      return;
    }
    let next = pushCfg.notify_events.filter((e) => e !== '*');
    if (next.includes(eventId)) {
      next = next.filter((e) => e !== eventId);
    } else {
      next = [...next, eventId];
    }
    if (next.length === 0) next = ['*'];
    setPushCfg({ ...pushCfg, notify_events: next });
  };

  const mobileBaseUrl =
    status?.effective_public_url ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const mobileAppUrl = `${mobileBaseUrl.replace(/\/$/, '')}/mobile`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>
            Accesso Remoto & App Mobile
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            Collegati fuori dalla LAN senza aprire porte sul router (Tunnel/Relay), configura il tuo DNS/DDNS e installa l'App Mobile con notifiche push.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`btn ${tab === 'remote' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('remote')}
          >
            <Globe size={15} />
            <span>Tunnel & DNS</span>
          </button>
          <button
            type="button"
            className={`btn ${tab === 'mobile' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('mobile')}
          >
            <Smartphone size={15} />
            <span>App Mobile & Push</span>
            {unreadCount > 0 && (
              <span
                style={{
                  background: '#ef4444',
                  color: '#fff',
                  borderRadius: 99,
                  fontSize: 10,
                  padding: '1px 6px',
                  fontWeight: 700,
                }}
              >
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onOpenMobileApp}
            title="Apri interfaccia App Mobile dedicata"
          >
            <ExternalLink size={15} />
            <span>Apri App Mobile</span>
          </button>
        </div>
      </div>

      {/* Summary Banner */}
      <div className="grid-4" style={{ gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            URL Pubblico Attivo
          </div>
          <div
            style={{
              marginTop: 6,
              fontSize: 13,
              fontWeight: 600,
              color: status?.effective_public_url ? '#4ade80' : 'var(--text-secondary)',
              wordBreak: 'break-all',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span>{status?.effective_public_url || 'Non configurato'}</span>
            {status?.effective_public_url && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '3px 6px', fontSize: 11 }}
                onClick={() => copyText('eff', status.effective_public_url!)}
              >
                {copiedKey === 'eff' ? <Check size={12} /> : <Copy size={12} />}
              </button>
            )}
          </div>
        </div>

        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Stato Tunnel (Zero Porte)
          </div>
          <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className={`status-badge ${status?.tunnel_running ? 'status-running' : 'status-stopped'}`}
            >
              <span className="status-dot" />
              {status?.tunnel_running ? 'ATTIVO' : 'SPENTO'}
            </span>
            {status?.tunnel_pid && (
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                PID {status.tunnel_pid}
              </span>
            )}
          </div>
        </div>

        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            IP Pubblico / LAN
          </div>
          <div style={{ marginTop: 6, fontSize: 12.5, fontFamily: 'var(--font-mono)' }}>
            <div>WAN: {status?.public_ip || 'Rilevamento...'}</div>
            <div style={{ color: 'var(--text-secondary)' }}>
              LAN: {status?.lan_url || `:${status?.panel_port || 8080}`}
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            App Mobile & Push
          </div>
          <div style={{ marginTop: 6, fontSize: 12.5 }}>
            <div>
              Notifiche:{' '}
              <strong style={{ color: pushCfg?.enabled ? '#4ade80' : '#f87171' }}>
                {pushCfg?.enabled ? 'Attive' : 'Disattive'}
              </strong>
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
              Push Background (ntfy): {pushCfg?.ntfy_enabled ? 'ON' : 'OFF'}
            </div>
          </div>
        </div>
      </div>

      {tab === 'remote' && cfg && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Mode Selector */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>Modalità di Accesso Remoto</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Scegli se esporre GOLDSMP tramite Tunnel cifrato (senza aprire porte sul router), tramite il tuo DNS/Dominio, oppure entrambi.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={saveRemoteConfig}
              >
                <CheckCircle2 size={15} />
                <span>Salva Configurazione</span>
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginTop: 14 }}>
              {[
                { id: 'tunnel', title: 'Tunnel / Relay', desc: 'Zero porte aperte sul router (Cloudflare / Relay)' },
                { id: 'dns', title: 'DNS / Dominio Personale', desc: 'Usa il tuo dominio + DDNS automatico' },
                { id: 'both', title: 'Entrambi (Tunnel + DNS)', desc: 'Massima ridondanza fuori e dentro la LAN' },
                { id: 'disabled', title: 'Solo LAN Locale', desc: 'Nessuna esposizione esterna automatica' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCfg({ ...cfg, mode: opt.id as RemoteAccessConfig['mode'] })}
                  style={{
                    textAlign: 'left',
                    padding: 12,
                    borderRadius: 'var(--radius-sm)',
                    border:
                      cfg.mode === opt.id
                        ? '1px solid var(--accent)'
                        : '1px solid var(--border-subtle)',
                    background:
                      cfg.mode === opt.id ? 'rgba(245, 185, 50, 0.12)' : 'rgba(255,255,255,0.02)',
                    color: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{opt.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Tunnel / Relay Section */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Shield size={18} color="var(--accent)" />
                <div>
                  <h3 style={{ margin: 0, fontSize: 15 }}>
                    Tunnel Sicuro (Fuori LAN senza aprire porte sul router)
                  </h3>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Crea un tunnel HTTPS cifrato in uscita verso Cloudflare Edge o il tuo relay personale.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {!status?.cloudflared_installed && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={installingCf}
                    onClick={handleInstallCloudflared}
                  >
                    <Download size={14} />
                    <span>
                      {installingCf ? 'Installazione...' : 'Installa cloudflared (1-Click)'}
                    </span>
                  </button>
                )}
                {status?.tunnel_running ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={handleStopTunnel}
                  >
                    <Square size={14} />
                    <span>Arresta Tunnel</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={handleStartTunnel}
                  >
                    <Play size={14} />
                    <span>Avvia Tunnel</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid-2" style={{ gap: 14, marginTop: 14 }}>
              <div>
                <label className="form-label">Provider Tunnel / Relay</label>
                <select
                  className="input"
                  value={cfg.tunnel_provider}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      tunnel_provider: e.target.value as RemoteAccessConfig['tunnel_provider'],
                    })
                  }
                >
                  <option value="cloudflared_quick">
                    Cloudflare Quick Tunnel (Gratis, Zero Account, URL Istantaneo)
                  </option>
                  <option value="cloudflared_token">
                    Cloudflare Zero Trust Tunnel (Token + Dominio Fisso)
                  </option>
                  <option value="custom_relay">
                    Relay Personalizzato (frpc / ngrok / ssh -R / tailscale)
                  </option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 22 }}>
                <input
                  id="chk-tunnel-autostart"
                  type="checkbox"
                  checked={cfg.tunnel_auto_start}
                  onChange={(e) => setCfg({ ...cfg, tunnel_auto_start: e.target.checked })}
                />
                <label htmlFor="chk-tunnel-autostart" style={{ fontSize: 13, cursor: 'pointer' }}>
                  Avvia automaticamente il Tunnel all'avvio di GOLDSMP
                </label>
              </div>
            </div>

            {cfg.tunnel_provider === 'cloudflared_token' && (
              <div style={{ marginTop: 12 }}>
                <label className="form-label">Cloudflare Tunnel Token</label>
                <input
                  className="input"
                  type="password"
                  placeholder="eyJhIjoi..."
                  value={cfg.tunnel_token}
                  onChange={(e) => setCfg({ ...cfg, tunnel_token: e.target.value })}
                />
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  Copia il token dal pannello Cloudflare Zero Trust → Networks → Tunnels. Imposta il dominio pubblico nella sezione DNS qui sotto per mostrarlo nell'App Mobile.
                </div>
              </div>
            )}

            {cfg.tunnel_provider === 'custom_relay' && (
              <div style={{ marginTop: 12 }}>
                <label className="form-label">Comando Relay / Reverse Tunnel</label>
                <input
                  className="input"
                  placeholder={`es. ssh -N -R 8080:127.0.0.1:${status?.panel_port || 8080} user@tuo-vps.it`}
                  value={cfg.custom_relay_cmd}
                  onChange={(e) => setCfg({ ...cfg, custom_relay_cmd: e.target.value })}
                />
              </div>
            )}

            {status?.tunnel_public_url && (
              <div
                style={{
                  marginTop: 14,
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(34, 197, 94, 0.1)',
                  border: '1px solid rgba(34, 197, 94, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Link2 size={16} color="#4ade80" />
                  <span style={{ fontSize: 13 }}>
                    Tunnel Attivo: <strong>{status.tunnel_public_url}</strong>
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => copyText('tun', status.tunnel_public_url!)}
                  >
                    <Copy size={13} />
                    <span>Copia URL</span>
                  </button>
                  <a
                    href={status.tunnel_public_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary"
                  >
                    <ExternalLink size={13} />
                    <span>Apri</span>
                  </a>
                </div>
              </div>
            )}

            {status && status.tunnel_logs.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Terminal size={13} />
                  <span>Log Tunnel</span>
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: 10,
                    borderRadius: 'var(--radius-sm)',
                    background: '#08080c',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 11,
                    fontFamily: 'var(--font-mono)',
                    maxHeight: 150,
                    overflowY: 'auto',
                    color: '#cbd5e1',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {status.tunnel_logs.slice(-25).join('\n')}
                </pre>
              </div>
            )}
          </div>

          {/* DNS / DDNS Section */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Cloud size={18} color="var(--accent)" />
                <div>
                  <h3 style={{ margin: 0, fontSize: 15 }}>
                    Accesso tramite DNS / Dominio Personale & DDNS Automatico
                  </h3>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Mantieni il tuo setup DNS attuale (reverse proxy / port-forward / Cloudflare) con aggiornamento automatico dell'IP dinamico.
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-secondary"
                disabled={syncingDdns}
                onClick={handleSyncDdns}
              >
                <RefreshCw size={14} />
                <span>{syncingDdns ? 'Sincronizzazione...' : 'Sincronizza DDNS Ora'}</span>
              </button>
            </div>

            <div className="grid-3" style={{ gap: 12, marginTop: 14 }}>
              <div>
                <label className="form-label">Dominio DNS Pubblico</label>
                <input
                  className="input"
                  placeholder="es. panel.miodominio.it"
                  value={cfg.dns_domain}
                  onChange={(e) => setCfg({ ...cfg, dns_domain: e.target.value })}
                />
              </div>
              <div>
                <label className="form-label">Protocollo</label>
                <select
                  className="input"
                  value={cfg.dns_protocol}
                  onChange={(e) =>
                    setCfg({ ...cfg, dns_protocol: e.target.value as 'https' | 'http' })
                  }
                >
                  <option value="https">HTTPS (consigliato)</option>
                  <option value="http">HTTP</option>
                </select>
              </div>
              <div>
                <label className="form-label">Porta Pubblica</label>
                <input
                  className="input"
                  type="number"
                  value={cfg.dns_port}
                  onChange={(e) => setCfg({ ...cfg, dns_port: Number(e.target.value) || 443 })}
                />
              </div>
            </div>

            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                id="chk-ddns-enabled"
                type="checkbox"
                checked={cfg.ddns_enabled}
                onChange={(e) => setCfg({ ...cfg, ddns_enabled: e.target.checked })}
              />
              <label htmlFor="chk-ddns-enabled" style={{ fontSize: 13, cursor: 'pointer' }}>
                Abilita aggiornamento automatico IP dinamico (DDNS)
              </label>
            </div>

            {cfg.ddns_enabled && (
              <div className="grid-2" style={{ gap: 12, marginTop: 12 }}>
                <div>
                  <label className="form-label">Provider DDNS</label>
                  <select
                    className="input"
                    value={cfg.ddns_provider}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        ddns_provider: e.target.value as RemoteAccessConfig['ddns_provider'],
                      })
                    }
                  >
                    <option value="cloudflare">Cloudflare DNS API (Record A)</option>
                    <option value="duckdns">DuckDNS</option>
                    <option value="custom">URL DDNS Personalizzato (No-IP / Fritz / Custom)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label">Intervallo Controllo IP (secondi)</label>
                  <input
                    className="input"
                    type="number"
                    min={60}
                    value={cfg.ddns_interval_secs}
                    onChange={(e) =>
                      setCfg({ ...cfg, ddns_interval_secs: Math.max(60, Number(e.target.value) || 300) })
                    }
                  />
                </div>

                {cfg.ddns_provider === 'cloudflare' && (
                  <>
                    <div>
                      <label className="form-label">Cloudflare Zone ID</label>
                      <input
                        className="input"
                        placeholder="Zone ID"
                        value={cfg.ddns_zone_id}
                        onChange={(e) => setCfg({ ...cfg, ddns_zone_id: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="form-label">Nome Record (es. panel.miodominio.it)</label>
                      <input
                        className="input"
                        placeholder="panel.miodominio.it"
                        value={cfg.ddns_record_name}
                        onChange={(e) => setCfg({ ...cfg, ddns_record_name: e.target.value })}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label className="form-label">Cloudflare API Token (permesso Zone.DNS:Edit)</label>
                      <input
                        className="input"
                        type="password"
                        value={cfg.ddns_token}
                        onChange={(e) => setCfg({ ...cfg, ddns_token: e.target.value })}
                      />
                    </div>
                  </>
                )}

                {cfg.ddns_provider === 'duckdns' && (
                  <>
                    <div>
                      <label className="form-label">Sottodominio DuckDNS (senza .duckdns.org)</label>
                      <input
                        className="input"
                        placeholder="mioserver"
                        value={cfg.ddns_record_name}
                        onChange={(e) => setCfg({ ...cfg, ddns_record_name: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="form-label">DuckDNS Token</label>
                      <input
                        className="input"
                        type="password"
                        value={cfg.ddns_token}
                        onChange={(e) => setCfg({ ...cfg, ddns_token: e.target.value })}
                      />
                    </div>
                  </>
                )}

                {cfg.ddns_provider === 'custom' && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="form-label">URL Aggiornamento DDNS (usa {'{ip}'} come segnaposto)</label>
                    <input
                      className="input"
                      placeholder="https://user:pass@dynupdate.no-ip.com/nic/update?hostname=miohost.ddns.net&myip={ip}"
                      value={cfg.ddns_custom_url}
                      onChange={(e) => setCfg({ ...cfg, ddns_custom_url: e.target.value })}
                    />
                  </div>
                )}
              </div>
            )}

            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-secondary)' }}>
              Stato DDNS: <strong>{status?.last_ddns_status || 'In attesa'}</strong>
              {status?.last_ddns_sync && ` (${new Date(status.last_ddns_sync).toLocaleString()})`}
            </div>
          </div>
        </div>
      )}

      {tab === 'mobile' && pushCfg && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Dedicated Mobile App Launch & Install Card (2 Versions: Client + Host Mini-Server) */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'rgba(245, 185, 50, 0.14)',
                  border: '1px solid var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Smartphone size={22} color="var(--accent)" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>Due Versioni dell'App Mobile GOLDSMP (PWA + Host)</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Usa la versione <strong>Client</strong> sul tuo telefono principale oppure la versione <strong>Host Mini-Server</strong> per trasformare un vecchio tablet o smartphone in un server dedicato.
                </p>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 12 }}>
              <div
                style={{
                  padding: 14,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'rgba(255,255,255,0.02)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>1. Versione Client (Telecomando & Push)</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Controlla i tuoi server da fuori casa, apri la console live e ricevi notifiche in tempo reale su iOS e Android.
                </div>
                <div style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                  URL: <code style={{ color: 'var(--accent)' }}>{mobileAppUrl}</code>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => copyText('mob', mobileAppUrl)}
                  >
                    {copiedKey === 'mob' ? <Check size={14} /> : <Copy size={14} />}
                    <span>Copia Link</span>
                  </button>
                  <button type="button" className="btn btn-primary" onClick={onOpenMobileApp}>
                    <Smartphone size={14} />
                    <span>Apri Client</span>
                  </button>
                </div>
              </div>

              <div
                style={{
                  padding: 14,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid rgba(245, 185, 50, 0.35)',
                  background: 'rgba(245, 185, 50, 0.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>2. Versione Host (Tablet / Telefono Mini-Server)</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Hosta mini-server (Horizon MC, Minecraft Paper, Bot Node/Python) su un vecchio dispositivo Android (Termux) con telemetria batteria, wake-lock e collegamento Multi-Nodo.
                </div>
                <div style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                  URL: <code style={{ color: 'var(--accent)' }}>{mobileAppUrl}?mode=host</code>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => copyText('mobhost', `${mobileAppUrl}?mode=host`)}
                  >
                    {copiedKey === 'mobhost' ? <Check size={14} /> : <Copy size={14} />}
                    <span>Copia Link</span>
                  </button>
                  <a
                    href="/api/mobile/host-installer.sh"
                    download="goldsmp-mobile-host.sh"
                    className="btn btn-secondary"
                  >
                    <Download size={14} />
                    <span>Script Termux</span>
                  </a>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      window.history.pushState({}, '', '/mobile?mode=host');
                      onOpenMobileApp();
                    }}
                  >
                    <Server size={14} />
                    <span>Apri Host</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Push Notifications Configuration */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Bell size={18} color="var(--accent)" />
                <div>
                  <h3 style={{ margin: 0, fontSize: 15 }}>Notifiche Real-Time & Push Background (iOS / Android)</h3>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Notifiche istantanee nell'app via SSE + Push nativi su telefono bloccato tramite ntfy.sh.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={sendTestNotification}>
                  <Bell size={14} />
                  <span>Invia Test</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={saveMobileConfig}
                >
                  <CheckCircle2 size={14} />
                  <span>Salva Impostazioni Push</span>
                </button>
              </div>
            </div>

            <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={pushCfg.enabled}
                  onChange={(e) => setPushCfg({ ...pushCfg, enabled: e.target.checked })}
                />
                <span>Abilita Centro Notifiche & Stream SSE</span>
              </label>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={requestBrowserNotifications}
              >
                <Wifi size={14} />
                <span>
                  Permesso Notifiche OS ({notifPermission === 'granted' ? 'Attivo' : notifPermission})
                </span>
              </button>
            </div>

            {/* Background Push via ntfy */}
            <div
              style={{
                marginTop: 16,
                padding: 14,
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'rgba(255,255,255,0.02)',
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={pushCfg.ntfy_enabled}
                  onChange={(e) => setPushCfg({ ...pushCfg, ntfy_enabled: e.target.checked })}
                />
                <span>Push Background su Smartphone bloccato (ntfy.sh / Self-Hosted)</span>
              </label>
              <p style={{ margin: '4px 0 12px', fontSize: 12, color: 'var(--text-secondary)' }}>
                Installa l'app gratuita <strong>ntfy</strong> su Google Play / App Store e iscriviti al topic qui sotto per ricevere notifiche push anche con browser chiuso.
              </p>

              <div className="grid-3" style={{ gap: 12 }}>
                <div>
                  <label className="form-label">Server ntfy</label>
                  <input
                    className="input"
                    value={pushCfg.ntfy_server}
                    onChange={(e) => setPushCfg({ ...pushCfg, ntfy_server: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Topic Privato</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      value={pushCfg.ntfy_topic}
                      onChange={(e) => setPushCfg({ ...pushCfg, ntfy_topic: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => copyText('topic', pushCfg.ntfy_topic)}
                    >
                      <Copy size={13} />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="form-label">Token Bearer (opzionale)</label>
                  <input
                    className="input"
                    type="password"
                    placeholder="Solo se usi server ntfy privato"
                    value={pushCfg.ntfy_token}
                    onChange={(e) => setPushCfg({ ...pushCfg, ntfy_token: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Event Filters */}
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>Eventi da notificare</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {EVENT_OPTIONS.map((ev) => {
                  const active =
                    pushCfg.notify_events.includes('*')
                      ? ev.id === '*'
                      : pushCfg.notify_events.includes(ev.id);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => toggleEvent(ev.id)}
                      className={`btn ${active ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ padding: '5px 10px', fontSize: 12 }}
                    >
                      {ev.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Recent Notifications Preview */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Ultime Notifiche Registrate</h3>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: 12, padding: '5px 10px' }}
                onClick={async () => {
                  await api('/api/notifications', { method: 'DELETE' });
                  loadAll();
                }}
              >
                <Trash2 size={13} />
                <span>Svuota</span>
              </button>
            </div>
            {notifs.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Nessuna notifica recente. Usa "Invia Test" per verificare.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                {notifs.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{n.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{n.body}</div>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {new Date(n.created_at).toLocaleTimeString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
