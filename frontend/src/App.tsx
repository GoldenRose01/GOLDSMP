import React, { useEffect, useMemo, useState } from 'react';
import { api, clearAllSessionData, getToken, setToken } from './api/client';
import {
  AppTemplate,
  HostSystemInfo,
  Instance,
  LicenseStatus,
  PanelSettings,
  SentinelStatus,
  UpdateStatus,
  User,
} from './types';
import { LoginView } from './components/LoginView';
import { CreateInstanceModal } from './components/CreateInstanceModal';
import { InstancesPage } from './pages/InstancesPage';
import { InstanceDetailPage, InstanceTabId } from './pages/InstanceDetailPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuditLogPage, SentinelPage, SettingsPage, UsersPage, WebhooksPage } from './pages/OpsPages';
import {
  LicenseActivationGate,
  LicenseAndProducerPage,
  NodeConnectionGate,
  NodesPage,
} from './pages/NodesAndLicensePages';
import { RemoteAndMobilePage } from './pages/RemoteAndMobilePage';
import { MobileAppView } from './pages/MobileAppView';
import { formatRamValue, useRamUnit } from './utils/ramUnit';
import {
  Activity,
  Archive,
  ArrowLeft,
  BarChart3,
  Bell,
  CalendarClock,
  FileClock,
  Folder,
  Globe,
  HardDrive,
  KeyRound,
  LogOut,
  Menu,
  Network,
  Package,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Terminal,
  Users,
  Webhook,
  X,
  Zap,
} from 'lucide-react';

type NavPage = 'instances' | 'nodes' | 'sentinel' | 'analytics' | 'remote' | 'webhooks' | 'users' | 'audit' | 'license' | 'settings';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [license, setLicense] = useState<LicenseStatus | null>(null);
  const [licenseChecked, setLicenseChecked] = useState(false);
  const [settings, setSettings] = useState<PanelSettings | null>(null);
  const [sysInfo, setSysInfo] = useState<HostSystemInfo | null>(null);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [templates, setTemplates] = useState<AppTemplate[]>([]);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [sentinelStatus, setSentinelStatus] = useState<SentinelStatus | null>(null);

  const [mobileMode, setMobileMode] = useState<boolean>(
    typeof window !== 'undefined' && window.location.pathname.startsWith('/mobile')
  );
  const [page, setPage] = useState<NavPage>('instances');
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [instanceTab, setInstanceTab] = useState<InstanceTabId>('status');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // AMP-style Global Quick Search & RAM Unit (MB <-> GB)
  const [quickQuery, setQuickQuery] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [ramUnit, setRamUnit, toggleRamUnit] = useRamUnit();

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    const onUnauthorized = () => {
      clearAllSessionData();
      setUser(null);
      setSelectedInstanceId(null);
      setInstances([]);
      setAuthChecked(true);
    };
    window.addEventListener('goldsmp-unauthorized', onUnauthorized);

    api<PanelSettings>('/api/settings')
      .then((s) => {
        setSettings(s);
        if (s.accent_color) {
          document.documentElement.style.setProperty('--accent', s.accent_color);
        }
      })
      .catch(() => {});

    if (getToken()) {
      api<User>('/api/auth/me')
        .then((u) => setUser(u))
        .catch(() => clearAllSessionData())
        .finally(() => setAuthChecked(true));
    } else {
      clearAllSessionData();
      setAuthChecked(true);
    }

    return () => {
      window.removeEventListener('goldsmp-unauthorized', onUnauthorized);
    };
  }, []);

  // Keyboard shortcut Ctrl+K / Cmd+K for AMP-style quick jump
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setQuickOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const refreshCore = async () => {
    if (!user) return;
    try {
      const [insts, info, sent] = await Promise.all([
        api<Instance[]>('/api/instances'),
        api<HostSystemInfo>('/api/system/info'),
        api<SentinelStatus>('/api/sentinel/status').catch(() => null),
      ]);
      setInstances(insts);
      setSysInfo(info);
      if (sent) setSentinelStatus(sent);
    } catch {}
  };

  useEffect(() => {
    if (!user) {
      setLicense(null);
      setLicenseChecked(false);
      return;
    }
    api<LicenseStatus>('/api/license/status')
      .then(setLicense)
      .catch(() => {})
      .finally(() => setLicenseChecked(true));

    api<AppTemplate[]>('/api/templates').then(setTemplates).catch(() => {});
    api<UpdateStatus>('/api/updater/status').then(setUpdateStatus).catch(() => {});
    refreshCore();
    const timer = setInterval(() => {
      if (!document.hidden) {
        refreshCore();
      }
    }, 4000);
    const updaterTimer = setInterval(() => {
      if (!document.hidden) {
        api<UpdateStatus>('/api/updater/status').then(setUpdateStatus).catch(() => {});
        api<LicenseStatus>('/api/license/status').then(setLicense).catch(() => {});
      }
    }, 30000);
    const onVisible = () => {
      if (!document.hidden) {
        refreshCore();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      clearInterval(updaterTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user]);

  const selectedInstance = useMemo(
    () => instances.find((i) => i.id === selectedInstanceId) || null,
    [instances, selectedInstanceId]
  );

  const openInstance = (id: string, tab: InstanceTabId = 'status') => {
    setSelectedInstanceId(id);
    setInstanceTab(tab);
    setQuickOpen(false);
    setQuickQuery('');
    setMobileMenuOpen(false);
  };

  const navItems: { id: NavPage; label: string; icon: React.ElementType }[] = [
    { id: 'instances', label: 'Istanze', icon: Server },
    { id: 'nodes', label: 'Nodi Multi-Server', icon: Network },
    { id: 'sentinel', label: 'Coolify Sentinel', icon: ShieldCheck },
    { id: 'analytics', label: 'Analytics & Geo', icon: BarChart3 },
    { id: 'remote', label: 'Accesso Remoto & Mobile', icon: Smartphone },
    { id: 'webhooks', label: 'Webhook', icon: Webhook },
    { id: 'users', label: 'Utenti & Ruoli', icon: Users },
    { id: 'audit', label: 'Audit Log', icon: FileClock },
    { id: 'license', label: 'Licenza & Chiavi', icon: KeyRound },
    { id: 'settings', label: 'Impostazioni & OAuth', icon: Settings },
  ];

  // AMP-style Instance Sidebar Menu items
  const instanceNavItems: { id: InstanceTabId; label: string; icon: React.ElementType }[] = selectedInstance
    ? [
        { id: 'status', label: 'Stato & Metriche', icon: Activity },
        { id: 'console', label: 'Console Live', icon: Terminal },
        ...(selectedInstance.template_id === 'minecraft-java'
          ? [{ id: 'loader' as InstanceTabId, label: 'Loader & Versione', icon: Package }]
          : []),
        ...(selectedInstance.template_id === 'horizon-mc' || selectedInstance.category === 'horizon'
          ? [{ id: 'horizon' as InstanceTabId, label: 'Horizon MC (Rust)', icon: Zap }]
          : []),
        ...(selectedInstance.template_id === 'github-webservice' || selectedInstance.category === 'webservice'
          ? [{ id: 'webservice' as InstanceTabId, label: 'GitHub Web Service', icon: Globe }]
          : []),
        { id: 'config', label: 'Configurazione', icon: Settings },
        { id: 'files', label: 'File Manager', icon: Folder },
        { id: 'ftp', label: 'FTP & Cartelle', icon: HardDrive },
        { id: 'mods', label: 'Mod & Plugin', icon: Package },
        { id: 'backups', label: 'Backup', icon: Archive },
        { id: 'scheduler', label: 'Scheduler', icon: CalendarClock },
        { id: 'access', label: 'Accessi (+)', icon: Users },
      ]
    : [];

  const logout = () => {
    setToken(null);
    clearAllSessionData();
    setSelectedInstanceId(null);
    setInstances([]);
    setLicense(null);
    setUser(null);
  };

  const showRefreshBanner =
    updateStatus && (updateStatus.ui_hot_updated || updateStatus.state === 'ready_refresh');

  const quickResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const list: { label: string; sub: string; action: () => void }[] = [];
    for (const inst of instances) {
      if (!q || inst.name.toLowerCase().includes(q) || inst.template_id.toLowerCase().includes(q)) {
        list.push({
          label: inst.name,
          sub: `Istanza (${inst.status}) • :${inst.port}`,
          action: () => openInstance(inst.id, 'status'),
        });
        if (q.includes('cons') || q.includes('term')) {
          list.push({
            label: `${inst.name} → Console Live`,
            sub: 'Apri terminale WebSocket',
            action: () => openInstance(inst.id, 'console'),
          });
        }
        if (q.includes('ftp') || q.includes('file')) {
          list.push({
            label: `${inst.name} → FTP & File Manager`,
            sub: 'Gestisci cartella server, world, mods',
            action: () => openInstance(inst.id, 'ftp'),
          });
        }
      }
    }
    for (const n of navItems) {
      if (!q || n.label.toLowerCase().includes(q)) {
        list.push({
          label: n.label,
          sub: 'Sezione Pannello ADS',
          action: () => {
            setSelectedInstanceId(null);
            setPage(n.id);
            setQuickOpen(false);
            setQuickQuery('');
            setMobileMenuOpen(false);
          },
        });
      }
    }
    return list.slice(0, 10);
  }, [quickQuery, instances]);

  if (!authChecked) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          color: 'var(--text-secondary)',
        }}
      >
        <div className="brand-mark" style={{ width: 44, height: 44 }}>
          <Zap size={22} />
        </div>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>
          Verifica sessione GOLDSMP...
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView settings={settings} onLogin={(u) => setUser(u)} />;
  }

  if (!licenseChecked) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          color: 'var(--text-secondary)',
        }}
      >
        <div className="brand-mark" style={{ width: 44, height: 44 }}>
          <KeyRound size={22} />
        </div>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>
          Verifica licenza dispositivo...
        </div>
      </div>
    );
  }

  if (license && !license.active) {
    return (
      <>
        <LicenseActivationGate
          license={license}
          onActivated={(next) => setLicense(next)}
          onLogout={logout}
          onNotify={notify}
        />
        {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  if (license && license.active && license.tier === 'node' && !license.node_connected) {
    return (
      <>
        <NodeConnectionGate
          license={license}
          onLicenseUpdated={(next) => setLicense(next)}
          onLogout={logout}
          onNotify={notify}
        />
        {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  if (mobileMode) {
    return (
      <>
        <MobileAppView
          onExitMobile={() => {
            window.history.pushState({}, '', '/');
            setMobileMode(false);
          }}
          onLogout={logout}
          onNotify={notify}
        />
        {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  const sentinelDotColor =
    sentinelStatus?.agent_state === 'critical'
      ? 'var(--danger)'
      : sentinelStatus?.agent_state === 'warning'
      ? 'var(--warning)'
      : sentinelStatus?.agent_state === 'paused'
      ? 'var(--text-muted)'
      : 'var(--success)';

  return (
    <div className="app-shell">
      {/* Mobile Off-Canvas Backdrop */}
      <div
        className={`mobile-sidebar-backdrop ${mobileMenuOpen ? 'open' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
      />

      {/* AMP-style Context-Switching Left Sidebar */}
      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div
          className="sidebar-brand"
          style={{ cursor: 'pointer', justifyContent: 'space-between' }}
          onClick={() => {
            setSelectedInstanceId(null);
            setPage('instances');
            setMobileMenuOpen(false);
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div className="brand-mark">
              <Zap size={18} />
            </div>
            <div className="brand-info">
              <span className="brand-name">{settings?.panel_name || 'GOLDSMP'}</span>
              <span className="brand-sub">
                v{updateStatus?.active_ui_version || sysInfo?.panel_version || '2.1.0'} • ADS Rust
              </span>
            </div>
          </div>
          <button
            type="button"
            className="mobile-menu-btn"
            style={{ width: 30, height: 30 }}
            onClick={(e) => {
              e.stopPropagation();
              setMobileMenuOpen(false);
            }}
            aria-label="Chiudi menu"
          >
            <X size={15} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {selectedInstance ? (
            <>
              {/* AMP-style Return to Instances button */}
              <div style={{ padding: '2px 4px 10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setSelectedInstanceId(null);
                    setMobileMenuOpen(false);
                  }}
                  style={{ width: '100%', justifyContent: 'flex-start', padding: '9px 12px' }}
                >
                  <ArrowLeft size={15} />
                  <span>Torna alle Istanze</span>
                </button>
              </div>

              {/* Active Instance Context Header */}
              <div
                style={{
                  margin: '0 4px 10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(245, 185, 50, 0.08)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 13.5,
                    color: '#fff6dc',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {selectedInstance.name}
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 4,
                    fontSize: 11,
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>:{selectedInstance.port}</span>
                  <span className={`status-badge status-${selectedInstance.status}`} style={{ padding: '1px 7px', fontSize: 10 }}>
                    <span className="status-dot" />
                    {selectedInstance.status}
                  </span>
                </div>
              </div>

              <div className="nav-section-label">Menu Istanza</div>
              {instanceNavItems.map((item) => {
                const Icon = item.icon;
                const active = instanceTab === item.id;
                return (
                  <button
                    key={item.id}
                    className={`nav-item ${active ? 'active' : ''}`}
                    onClick={() => {
                      setInstanceTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Icon size={16} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </>
          ) : (
            <>
              <div style={{ padding: '2px 4px 10px' }}>
                <button
                  id="btn-sidebar-create-instance"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setShowCreateModal(true);
                    setMobileMenuOpen(false);
                  }}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: 13.5,
                  }}
                >
                  <Plus size={16} strokeWidth={2.5} />
                  <span>Crea Nuova Istanza</span>
                </button>
              </div>

              <div className="nav-section-label">Gestione & Sentinel</div>
              {navItems.slice(0, 5).map((item) => {
                const Icon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    id={`nav-item-${item.id}`}
                    key={item.id}
                    className={`nav-item ${active ? 'active' : ''}`}
                    onClick={() => {
                      setPage(item.id);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Icon size={17} />
                    <span style={{ flex: 1 }}>{item.label}</span>
                    {item.id === 'sentinel' && (
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background: sentinelDotColor,
                        }}
                      />
                    )}
                  </button>
                );
              })}

              <div className="nav-section-label">Amministrazione</div>
              {navItems.slice(5).map((item) => {
                const Icon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    id={`nav-item-${item.id}`}
                    key={item.id}
                    className={`nav-item ${active ? 'active' : ''}`}
                    onClick={() => {
                      setPage(item.id);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <span
            id="btn-sidebar-ram-unit"
            className="ram-pill"
            onClick={toggleRamUnit}
            style={{ cursor: 'pointer' }}
            title="Clicca per cambiare unità RAM tra MB e GB"
          >
            {sysInfo
              ? `${formatRamValue(sysInfo.panel_memory_mb, ramUnit, ramUnit === 'GB' ? 3 : 1)} RAM`
              : 'Rust Engine'}
          </span>
          <button id="btn-logout" className="btn btn-secondary btn-sm" onClick={logout} title="Esci">
            <LogOut size={14} />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              id="btn-mobile-menu-toggle"
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Apri menu"
            >
              <Menu size={18} />
            </button>

            <span className="topbar-title">
              {selectedInstance
                ? `${selectedInstance.name}`
                : navItems.find((n) => n.id === page)?.label}
            </span>

            {/* AMP-style Quick Search / Jump bar */}
            <div style={{ position: 'relative' }}>
              <button
                id="btn-quick-search-toggle"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setQuickOpen((v) => !v)}
                style={{
                  gap: 8,
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 12,
                  padding: '5px 10px',
                }}
              >
                <Search size={13} />
                <span className="quick-search-text">Cerca...</span>
                <span
                  className="quick-search-kbd"
                  style={{
                    fontSize: 10,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  Ctrl+K
                </span>
              </button>

              {quickOpen && (
                <div
                  className="card"
                  style={{
                    position: 'absolute',
                    top: '115%',
                    left: 0,
                    width: 'min(340px, 86vw)',
                    padding: 10,
                    zIndex: 80,
                    border: '1px solid var(--border-strong)',
                  }}
                >
                  <input
                    id="input-quick-search"
                    autoFocus
                    style={{ width: '100%', marginBottom: 8 }}
                    placeholder="Digita istanza, sentinel, console, ftp..."
                    value={quickQuery}
                    onChange={(e) => setQuickQuery(e.target.value)}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 260, overflowY: 'auto' }}>
                    {quickResults.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        className="nav-item"
                        style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 1, padding: '7px 10px' }}
                        onClick={r.action}
                      >
                        <span style={{ fontSize: 13, fontWeight: 600, color: '#fff6dc' }}>{r.label}</span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.sub}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="topbar-right">
            {/* Coolify Sentinel Live Status Pill */}
            <button
              id="btn-topbar-sentinel"
              type="button"
              className="sentinel-pill"
              onClick={() => {
                setSelectedInstanceId(null);
                setPage('sentinel');
              }}
              title="Coolify Sentinel Watchdog & Health Checks"
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: sentinelDotColor,
                }}
              />
              <span>Sentinel</span>
              {sentinelStatus && sentinelStatus.total_auto_heals > 0 && (
                <span style={{ color: 'var(--accent-hover)' }}>
                  ({sentinelStatus.total_auto_heals} heal)
                </span>
              )}
            </button>

            <button
              id="btn-topbar-create-instance"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowCreateModal(true)}
              style={{
                padding: '6px 12px',
              }}
            >
              <Plus size={14} strokeWidth={2.5} />
              <span className="quick-search-text">Nuova Istanza</span>
            </button>

            <div className="pill-group" title="Switch unità visualizzazione e input RAM (MB / GB)">
              <button
                type="button"
                className={`pill-btn ${ramUnit === 'MB' ? 'active' : ''}`}
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => setRamUnit('MB')}
              >
                MB
              </button>
              <button
                type="button"
                className={`pill-btn ${ramUnit === 'GB' ? 'active' : ''}`}
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => setRamUnit('GB')}
              >
                GB
              </button>
            </div>
            {sysInfo && (
              <div className="host-chip" onClick={toggleRamUnit} style={{ cursor: 'pointer' }} title="Clicca per alternare MB / GB">
                <span>
                  CPU <strong>{sysInfo.cpu_usage_percent.toFixed(0)}%</strong>
                </span>
                <span>
                  RAM{' '}
                  <strong>
                    {ramUnit === 'GB'
                      ? `${(sysInfo.used_memory_mb / 1024).toFixed(1)}/${(sysInfo.total_memory_mb / 1024).toFixed(1)} GB`
                      : `${sysInfo.used_memory_mb.toFixed(0)}/${sysInfo.total_memory_mb.toFixed(0)} MB`}
                  </strong>
                </span>
                <span>
                  Disk{' '}
                  <strong>
                    {sysInfo.used_disk_gb.toFixed(0)}/{sysInfo.total_disk_gb.toFixed(0)}G
                  </strong>
                </span>
              </div>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSelectedInstanceId(null);
                setPage('settings');
              }}
              title="Stato Aggiornamenti & Notifiche"
            >
              <Bell size={14} color={showRefreshBanner ? 'var(--accent)' : undefined} />
            </button>
            <span className="topbar-username" style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>
              {user.username}
            </span>
          </div>
        </header>

        {selectedInstance && (
          <div className="mobile-instance-tabs" role="tablist" aria-label="Menu Istanza Mobile">
            <button
              type="button"
              className="mobile-tab-chip"
              onClick={() => setSelectedInstanceId(null)}
            >
              <ArrowLeft size={13} />
              <span>Istanze</span>
            </button>
            {instanceNavItems.map((item) => {
              const Icon = item.icon;
              const active = instanceTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`mobile-tab-chip ${active ? 'active' : ''}`}
                  onClick={() => setInstanceTab(item.id)}
                >
                  <Icon size={13} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {showRefreshBanner && (
          <div
            style={{
              background: 'var(--accent-soft)',
              borderBottom: '1px solid var(--accent)',
              padding: '10px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: 13, color: 'var(--text-primary)' }}>
              <strong>Aggiornamento v{updateStatus.latest_version || updateStatus.active_ui_version} scaricato automaticamente!</strong>{' '}
              <span style={{ color: 'var(--text-secondary)' }}>
                Nessun server è stato interrotto: premi <strong>Aggiorna Pagina</strong> per caricare la nuova versione.
              </span>
            </div>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={14} /> Aggiorna Pagina (F5)
            </button>
          </div>
        )}

        <main className="content-scroll">
          {selectedInstanceId ? (
            <InstanceDetailPage
              instanceId={selectedInstanceId}
              templates={templates}
              activeTab={instanceTab}
              onTabChange={setInstanceTab}
              onBack={() => setSelectedInstanceId(null)}
              onRefreshInstances={refreshCore}
              onNotify={notify}
            />
          ) : page === 'instances' ? (
            <InstancesPage
              instances={instances}
              sysInfo={sysInfo}
              sentinel={sentinelStatus}
              onRefresh={refreshCore}
              onSelectInstance={(id, tab) => openInstance(id, tab)}
              onOpenCreate={() => setShowCreateModal(true)}
              onOpenSentinel={() => setPage('sentinel')}
              onNotify={notify}
            />
          ) : page === 'nodes' ? (
            <NodesPage license={license} onNotify={notify} />
          ) : page === 'sentinel' ? (
            <SentinelPage
              onSelectInstance={(id) => openInstance(id, 'status')}
              onNotify={notify}
            />
          ) : page === 'analytics' ? (
            <AnalyticsPage instances={instances} onNotify={notify} />
          ) : page === 'remote' ? (
            <RemoteAndMobilePage
              onNotify={notify}
              onOpenMobileApp={() => {
                window.history.pushState({}, '', '/mobile');
                setMobileMode(true);
              }}
            />
          ) : page === 'webhooks' ? (
            <WebhooksPage settings={settings} onNotify={notify} />
          ) : page === 'users' ? (
            <UsersPage onNotify={notify} />
          ) : page === 'audit' ? (
            <AuditLogPage />
          ) : page === 'license' ? (
            <LicenseAndProducerPage
              license={license}
              onLicenseUpdated={(next) => setLicense(next)}
              onNotify={notify}
            />
          ) : (
            <SettingsPage
              settings={settings}
              sysInfo={sysInfo}
              license={license}
              onLicenseUpdated={(next) => setLicense(next)}
              onSaved={(s) => {
                setSettings(s);
                document.documentElement.style.setProperty('--accent', s.accent_color);
              }}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {showCreateModal && (
        <CreateInstanceModal
          templates={templates}
          onClose={() => setShowCreateModal(false)}
          onCreated={(inst) => {
            setShowCreateModal(false);
            notify(`Istanza "${inst.name}" creata!`);
            refreshCore();
            openInstance(inst.id, 'status');
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default App;

