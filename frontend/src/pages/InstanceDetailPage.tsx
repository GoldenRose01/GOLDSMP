import React, { useEffect, useRef, useState } from 'react';
import { api, consoleWsUrl, formatBytes, formatDuration, getToken } from '../api/client';
import {
  AppTemplate,
  BackupEntry,
  ConsoleLine,
  FileEntry,
  FtpInfo,
  GDrivePublicStatus,
  InstalledModEntry,
  Instance,
  McLoaderStatus,
  MetricPoint,
  ModrinthAuthStatus,
  ModrinthHit,
  ScheduledTask,
  User,
} from '../types';
import { Gauge } from '../components/Gauge';
import { SparkChart } from '../components/SparkChart';
import { formatRamValue, mbToUnitNumber, unitNumberToMb, useRamUnit } from '../utils/ramUnit';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  HardDrive,
  KeyRound,
  Package,
  Play,
  Plus,
  RotateCw,
  Save,
  Search,
  Send,
  Settings,
  Skull,
  Square,
  Terminal,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';

export type InstanceTabId =
  | 'status'
  | 'console'
  | 'loader'
  | 'horizon'
  | 'webservice'
  | 'config'
  | 'files'
  | 'ftp'
  | 'access'
  | 'mods'
  | 'backups'
  | 'scheduler';

interface InstanceDetailPageProps {
  instanceId: string;
  templates: AppTemplate[];
  activeTab?: InstanceTabId;
  onTabChange?: (tab: InstanceTabId) => void;
  onBack: () => void;
  onRefreshInstances: () => void;
  onNotify: (msg: string) => void;
}

export const InstanceDetailPage: React.FC<InstanceDetailPageProps> = ({
  instanceId,
  templates,
  activeTab,
  onTabChange,
  onBack,
  onRefreshInstances,
  onNotify,
}) => {
  const [internalTab, setInternalTab] = useState<InstanceTabId>(activeTab || 'status');
  const tab = activeTab ?? internalTab;
  const setTab = (next: InstanceTabId) => {
    setInternalTab(next);
    if (onTabChange) onTabChange(next);
  };
  const [inst, setInst] = useState<Instance | null>(null);
  const [metrics, setMetrics] = useState<MetricPoint[]>([]);
  const [ftpInfo, setFtpInfo] = useState<FtpInfo | null>(null);
  const [panelUsers, setPanelUsers] = useState<User[]>([]);
  const [horizonInstalling, setHorizonInstalling] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [ramUnit, setRamUnit] = useRamUnit();

  // Dedicated Loader & Version tab state
  const [loaderStatus, setLoaderStatus] = useState<McLoaderStatus | null>(null);
  const [loaderPick, setLoaderPick] = useState<string>('paper');
  const [versionPick, setVersionPick] = useState<string>('latest');
  const [jarDownloading, setJarDownloading] = useState(false);

  // Per-instance user creation form
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newScope, setNewScope] = useState<'this' | 'all'>('this');

  // Console state
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [cmdInput, setCmdInput] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const consoleEndRef = useRef<HTMLDivElement | null>(null);

  // Config state
  const [cfgName, setCfgName] = useState('');
  const [cfgPort, setCfgPort] = useState(25565);
  const [cfgExec, setCfgExec] = useState('');
  const [cfgArgs, setCfgArgs] = useState('');
  const [cfgMaxMem, setCfgMaxMem] = useState(2048);
  const [cfgMaxPlayers, setCfgMaxPlayers] = useState(30);
  const [cfgAutoStart, setCfgAutoStart] = useState(false);
  const [cfgAutoRestart, setCfgAutoRestart] = useState(true);
  const [cfgEnvText, setCfgEnvText] = useState('');
  const [cfgSettings, setCfgSettings] = useState<Record<string, string>>({});
  const [cfgCat, setCfgCat] = useState<string>('all');
  const [cfgSearch, setCfgSearch] = useState<string>('');

  // Files state
  const [curPath, setCurPath] = useState('');
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [dlUrl, setDlUrl] = useState('');
  const [dlName, setDlName] = useState('');

  // Mods state (MC Version filtering + Modrinth Account Login + Personal Mods Upload)
  const [modQuery, setModQuery] = useState('');
  const [modType, setModType] = useState('mod');
  const [modMcVersionFilter, setModMcVersionFilter] = useState<string>('');
  const [modHits, setModHits] = useState<ModrinthHit[]>([]);
  const [modLoading, setModLoading] = useState(false);
  const [modsFolder, setModsFolder] = useState<'mods' | 'plugins'>('mods');
  const [installedMods, setInstalledMods] = useState<InstalledModEntry[]>([]);
  const [modsScanning, setModsScanning] = useState(false);
  const [modsUpdating, setModsUpdating] = useState(false);
  const [modrinthAuth, setModrinthAuth] = useState<ModrinthAuthStatus | null>(null);
  const [modrinthTokenInput, setModrinthTokenInput] = useState('');
  const [personalProjects, setPersonalProjects] = useState<ModrinthHit[]>([]);
  const [uploadingModFile, setUploadingModFile] = useState(false);
  const modFileInputRef = useRef<HTMLInputElement | null>(null);

  // Backups & Google Drive state
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backupName, setBackupName] = useState('');
  const [gdrive, setGdrive] = useState<GDrivePublicStatus | null>(null);
  const [gdClientId, setGdClientId] = useState('');
  const [gdClientSecret, setGdClientSecret] = useState('');
  const [gdRedirectUri, setGdRedirectUri] = useState(
    `${window.location.origin}/api/gdrive/callback`
  );
  const [gdServerFolder, setGdServerFolder] = useState('GOLDSMP-Server');
  const [gdMaxBackups, setGdMaxBackups] = useState(5);
  const [gdEnabled, setGdEnabled] = useState(true);

  // Scheduler state
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [taskName, setTaskName] = useState('');
  const [taskInterval, setTaskInterval] = useState(3600);
  const [taskAction, setTaskAction] = useState<'command' | 'restart' | 'backup'>('backup');
  const [taskPayload, setTaskPayload] = useState('');

  const loadInstance = async () => {
    try {
      const data = await api<Instance>(`/api/instances/${instanceId}`);
      setInst(data);
    } catch {
      onBack();
    }
  };

  const loadMetrics = async () => {
    try {
      const pts = await api<MetricPoint[]>(
        `/api/analytics/metrics?instance_id=${encodeURIComponent(instanceId)}&range=1h`
      );
      setMetrics(pts);
    } catch {}
  };

  useEffect(() => {
    loadInstance();
    loadMetrics();
    const timer = setInterval(() => {
      loadInstance();
      loadMetrics();
    }, 3500);
    return () => clearInterval(timer);
  }, [instanceId]);

  useEffect(() => {
    if (inst && !cfgName) {
      setCfgName(inst.name);
      setCfgPort(inst.port);
      setCfgExec(inst.executable);
      setCfgArgs(inst.args.join(' '));
      setCfgMaxMem(inst.max_memory_mb);
      setCfgMaxPlayers(inst.max_players);
      setCfgAutoStart(inst.auto_start);
      setCfgAutoRestart(inst.auto_restart);
      setCfgEnvText(
        Object.entries(inst.env_vars || {})
          .map(([k, v]) => `${k}=${v}`)
          .join('\n')
      );
      setCfgSettings(inst.settings || {});
      if (inst.settings?.['mc_version'] && inst.settings['mc_version'] !== 'latest') {
        setModMcVersionFilter(inst.settings['mc_version']);
      }
      if ((inst.settings?.['mc_loader'] || 'paper') === 'fabric') {
        setModType('mod');
        setModsFolder('mods');
      } else if (inst.template_id === 'minecraft-java') {
        setModType('plugin');
        setModsFolder('plugins');
      }
    }
  }, [inst]);

  // Console WebSocket
  useEffect(() => {
    if (tab !== 'console') return;
    setLines([]);
    const ws = new WebSocket(consoleWsUrl(instanceId));
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const line: ConsoleLine = JSON.parse(ev.data);
        setLines((prev) => [...prev.slice(-450), line]);
      } catch {}
    };
    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [tab, instanceId]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  // Tab data loaders
  useEffect(() => {
    if (tab === 'status') {
      loadFtpInfo();
      if (inst?.template_id === 'minecraft-java') {
        loadLoaderInfo();
      }
    }
    if (tab === 'loader') {
      loadLoaderInfo(loaderPick);
    }
    if (tab === 'files' || tab === 'ftp' || tab === 'horizon') {
      loadFiles(curPath);
      loadFtpInfo();
    }
    if (tab === 'access') loadPanelUsers();
    if (tab === 'backups') loadBackups();
    if (tab === 'scheduler') loadTasks();
    if (tab === 'mods') {
      loadInstalledMods(modsFolder, false);
      loadModrinthAuth();
      if (modHits.length === 0) searchMods();
    }
  }, [tab, curPath, modsFolder]);

  const loadModrinthAuth = async () => {
    try {
      const st = await api<ModrinthAuthStatus>('/api/modrinth/auth/status');
      setModrinthAuth(st);
      if (st.connected) {
        const projs = await api<ModrinthHit[]>('/api/modrinth/projects/personal').catch(() => []);
        setPersonalProjects(projs);
      } else {
        setPersonalProjects([]);
      }
    } catch {}
  };

  const handleUploadPersonalModFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingModFile(true);
    try {
      const fd = new FormData();
      fd.append('folder', modsFolder);
      for (let i = 0; i < fileList.length; i++) {
        fd.append('file', fileList[i]);
      }
      const token = getToken();
      const res = await fetch(`/api/instances/${instanceId}/mods/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      if (!res.ok) {
        throw new Error(await res.text());
      }
      const data = await res.json();
      onNotify(
        `Caricate ${data.uploaded?.length || 1} mod personali in /${data.folder || modsFolder}!`
      );
      await loadInstalledMods(modsFolder, false);
    } catch (err: any) {
      onNotify(`Errore caricamento mod personale: ${err.message}`);
    } finally {
      setUploadingModFile(false);
      if (modFileInputRef.current) modFileInputRef.current.value = '';
    }
  };

  const loadLoaderInfo = async (overrideLoader?: string) => {
    try {
      const q = overrideLoader ? `?loader=${encodeURIComponent(overrideLoader)}` : '';
      const info = await api<McLoaderStatus>(
        `/api/instances/${instanceId}/minecraft/loader-info${q}`
      );
      setLoaderStatus(info);
      if (!overrideLoader) {
        setLoaderPick(info.active_loader || 'paper');
        setVersionPick(info.active_version || info.available_versions[0] || 'latest');
        if (info.active_version && info.active_version !== 'latest' && !modMcVersionFilter) {
          setModMcVersionFilter(info.active_version);
        }
      }
    } catch {}
  };

  const loadInstalledMods = async (folder: string, checkUpdates: boolean) => {
    setModsScanning(true);
    try {
      const list = await api<InstalledModEntry[]>(
        `/api/instances/${instanceId}/mods/installed?folder=${encodeURIComponent(folder)}&check_updates=${checkUpdates ? 'true' : 'false'}`
      );
      setInstalledMods(list);
      if (checkUpdates) {
        const outdated = list.filter((m) => m.update_available).length;
        onNotify(
          outdated > 0
            ? `Modrinth: trovati ${outdated} aggiornamenti stabili (MC ${inst?.settings?.['mc_version'] || 'latest'}) in ${folder}/!`
            : `Tutte le mod in ${folder}/ risultano aggiornate per la versione MC del server.`
        );
      }
    } catch (err: any) {
      onNotify(`Errore scansione mod: ${err.message}`);
    } finally {
      setModsScanning(false);
    }
  };

  const loadFtpInfo = async () => {
    try {
      const info = await api<FtpInfo>(`/api/instances/${instanceId}/ftp`);
      setFtpInfo(info);
    } catch {}
  };

  const loadPanelUsers = async () => {
    try {
      const list = await api<User[]>('/api/users');
      setPanelUsers(list);
    } catch {}
  };

  const loadFiles = async (p: string) => {
    try {
      const list = await api<FileEntry[]>(
        `/api/instances/${instanceId}/files?path=${encodeURIComponent(p)}`
      );
      setFiles(list);
    } catch (err: any) {
      onNotify(err.message);
    }
  };

  const loadBackups = async () => {
    const [list, gd] = await Promise.all([
      api<BackupEntry[]>(`/api/instances/${instanceId}/backups`),
      api<GDrivePublicStatus>('/api/gdrive/status').catch(() => null),
    ]);
    setBackups(list);
    if (gd) {
      setGdrive(gd);
      setGdClientId(gd.client_id || '');
      setGdRedirectUri(gd.redirect_uri || `${window.location.origin}/api/gdrive/callback`);
      setGdServerFolder(gd.server_folder_name || 'GOLDSMP-Server');
      setGdMaxBackups(gd.max_backups_per_instance || 5);
      setGdEnabled(gd.enabled);
    }
  };

  const loadTasks = async () => {
    const list = await api<ScheduledTask[]>(`/api/tasks?instance_id=${instanceId}`);
    setTasks(list);
  };

  const searchMods = async (overrideMcVer?: string) => {
    setModLoading(true);
    try {
      const verParam =
        overrideMcVer !== undefined
          ? overrideMcVer
          : modMcVersionFilter || inst?.settings?.['mc_version'] || '';
      const mcQuery =
        verParam && verParam !== 'latest' && verParam !== 'all'
          ? `&mc_version=${encodeURIComponent(verParam)}`
          : '';
      const hits = await api<ModrinthHit[]>(
        `/api/mods/search?q=${encodeURIComponent(modQuery)}&project_type=${modType}${mcQuery}`
      );
      setModHits(hits);
    } catch (err: any) {
      onNotify(`Modrinth: ${err.message}`);
    } finally {
      setModLoading(false);
    }
  };

  const powerAction = async (action: 'start' | 'stop' | 'restart' | 'kill') => {
    try {
      await api(`/api/instances/${instanceId}/${action}`, { method: 'POST' });
      onNotify(`Comando ${action.toUpperCase()} eseguito`);
      loadInstance();
      onRefreshInstances();
    } catch (err: any) {
      onNotify(`Errore: ${err.message}`);
    }
  };

  const sendConsoleCmd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = cmdInput.trim();
    if (!cmd) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(cmd);
    } else {
      await api(`/api/instances/${instanceId}/command`, {
        method: 'POST',
        body: JSON.stringify({ command: cmd }),
      });
    }
    setCmdInput('');
  };

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const env_vars: Record<string, string> = {};
      for (const line of cfgEnvText.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq > 0) {
          env_vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
        }
      }
      await api(`/api/instances/${instanceId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: cfgName,
          port: Number(cfgPort),
          executable: cfgExec,
          args: cfgArgs.trim() ? cfgArgs.trim().split(/\s+/) : [],
          max_memory_mb: Number(cfgMaxMem),
          max_players: Number(cfgMaxPlayers),
          auto_start: cfgAutoStart,
          auto_restart: cfgAutoRestart,
          env_vars,
          settings: cfgSettings,
        }),
      });
      onNotify('Configurazione completa salvata e sincronizzata su disco');
      loadInstance();
      onRefreshInstances();
    } catch (err: any) {
      onNotify(`Errore: ${err.message}`);
    }
  };

  const openFile = async (entry: FileEntry) => {
    if (entry.is_dir) {
      setCurPath(entry.path);
      setEditingPath(null);
      return;
    }
    try {
      const res = await api<{ path: string; content: string }>(
        `/api/instances/${instanceId}/files/content?path=${encodeURIComponent(entry.path)}`
      );
      setEditingPath(res.path);
      setEditingContent(res.content);
    } catch (err: any) {
      onNotify(err.message);
    }
  };

  const saveFile = async () => {
    if (!editingPath) return;
    await api(`/api/instances/${instanceId}/files/content`, {
      method: 'PUT',
      body: JSON.stringify({ path: editingPath, content: editingContent }),
    });
    onNotify(`File ${editingPath} salvato`);
  };

  // Triple-confirmation delete modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteStep, setDeleteStep] = useState<1 | 2 | 3>(1);
  const [deleteAckChecked, setDeleteAckChecked] = useState(false);
  const [deleteFilesChecked, setDeleteFilesChecked] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const openDeleteModal = () => {
    setDeleteStep(1);
    setDeleteAckChecked(false);
    setDeleteFilesChecked(false);
    setDeleteConfirmText('');
    setDeleteModalOpen(true);
  };

  const executeFinalDelete = async () => {
    if (deleteConfirmText.trim() !== 'CONFERMA') return;
    setDeleting(true);
    try {
      await api(
        `/api/instances/${instanceId}?delete_files=${deleteFilesChecked ? 'true' : 'false'}`,
        { method: 'DELETE' }
      );
      setDeleteModalOpen(false);
      onNotify(
        deleteFilesChecked
          ? 'Istanza e file eliminati definitivamente'
          : 'Istanza eliminata dal pannello'
      );
      onRefreshInstances();
      onBack();
    } catch (err: any) {
      onNotify(`Errore eliminazione: ${err.message}`);
    } finally {
      setDeleting(false);
    }
  };

  if (!inst) {
    return <div className="card">Caricamento istanza...</div>;
  }

  const tpl = templates.find((t) => t.id === inst.template_id);
  const isRunning = inst.status === 'running' || inst.status === 'starting';
  const memPct = inst.max_memory_mb ? (inst.memory_mb / inst.max_memory_mb) * 100 : 0;
  const playersPct = inst.max_players ? (inst.active_players.length / inst.max_players) * 100 : 0;

  return (
    <div>
      {/* Header */}
      <div className="page-header" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-secondary btn-sm" onClick={onBack}>
            <ArrowLeft size={15} /> Istanze
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h1>{inst.name}</h1>
              <span className={`status-badge status-${inst.status}`}>
                <span className="status-dot" />
                {inst.status}
              </span>
            </div>
            <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              {inst.template_id} • Porta {inst.port} • PID {inst.pid ?? '--'} • Uptime {formatDuration(inst.uptime_secs)}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-success" disabled={isRunning} onClick={() => powerAction('start')}>
            <Play size={14} /> Avvia
          </button>
          <button className="btn btn-warning" disabled={!isRunning} onClick={() => powerAction('restart')}>
            <RotateCw size={14} /> Riavvia
          </button>
          <button className="btn btn-danger" disabled={!isRunning} onClick={() => powerAction('stop')}>
            <Square size={14} /> Stop
          </button>
          <button className="btn btn-secondary" disabled={!isRunning} onClick={() => powerAction('kill')} title="SIGKILL">
            <Skull size={14} /> Kill
          </button>
          <button className="btn btn-danger" onClick={openDeleteModal} title="Elimina istanza (tripla conferma)">
            <Trash2 size={14} /> Elimina
          </button>
        </div>
      </div>

      {/* AMP-style Sub-navigation */}
      <div className="subtabs">
        {[
          { id: 'status', label: 'Stato & Metriche', icon: Activity },
          { id: 'console', label: 'Console Live', icon: Terminal },
          ...(inst.template_id === 'minecraft-java'
            ? [{ id: 'loader', label: 'Loader & Versione', icon: Download }]
            : []),
          ...(inst.template_id === 'horizon-mc' || inst.category === 'horizon'
            ? [{ id: 'horizon', label: 'Horizon MC (Rust)', icon: Zap }]
            : []),
          ...(inst.template_id === 'github-webservice' || inst.category === 'webservice'
            ? [{ id: 'webservice', label: 'GitHub Web Service', icon: Globe }]
            : []),
          { id: 'config', label: 'Configurazione', icon: Settings },
          { id: 'files', label: 'File Manager', icon: Folder },
          { id: 'ftp', label: 'FTP & Cartelle', icon: HardDrive },
          { id: 'access', label: 'Accessi (+)', icon: Users },
          { id: 'mods', label: 'Mod & Plugin', icon: Package },
          { id: 'backups', label: 'Backup', icon: Archive },
          { id: 'scheduler', label: 'Scheduler', icon: CalendarClock },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={`subtab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id as InstanceTabId)}
            >
              <Icon size={15} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: STATUS (HOME DELL'ISTANZA CON SERVER COPIA-INCOLLA + GAUGE + GRAFICI) */}
      {tab === 'status' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Prominent Copy-Paste Server Address Card on Instance Home */}
          <div
            className="card"
            style={{
              padding: '16px 20px',
              border: '1px solid rgba(245, 185, 50, 0.45)',
              background:
                'linear-gradient(135deg, rgba(245, 185, 50, 0.14) 0%, rgba(15, 15, 22, 0.96) 65%)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: '1 1 360px' }}>
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 13,
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'var(--accent-hover)',
                    marginBottom: 6,
                  }}
                >
                  Indirizzo Server (Clicca o Copia-Incolla nel Gioco)
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    readOnly
                    value={`${window.location.hostname || '127.0.0.1'}:${inst.port}`}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => {
                      e.currentTarget.select();
                      navigator.clipboard?.writeText(
                        `${window.location.hostname || '127.0.0.1'}:${inst.port}`
                      );
                      setCopiedIp(true);
                      setTimeout(() => setCopiedIp(false), 2200);
                      onNotify('Indirizzo server copiato negli appunti!');
                    }}
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 'clamp(13.5px, 2vw, 16px)',
                      fontWeight: 700,
                      color: '#fff6dc',
                      background: 'rgba(0, 0, 0, 0.45)',
                      border: '1px solid var(--border-strong)',
                      padding: '8px 14px',
                      width: 'min(290px, 100%)',
                      flex: '1 1 200px',
                      cursor: 'pointer',
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        `${window.location.hostname || '127.0.0.1'}:${inst.port}`
                      );
                      setCopiedIp(true);
                      setTimeout(() => setCopiedIp(false), 2200);
                      onNotify('Indirizzo server copiato negli appunti!');
                    }}
                  >
                    {copiedIp ? <Check size={15} /> : <Copy size={15} />}
                    {copiedIp ? 'Copiato!' : 'Copia IP:Porta'}
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 18,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 12.5,
                }}
              >
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>ACCESSO FTP</div>
                  <strong style={{ color: 'var(--arc-cyan)' }}>
                    ftp://{window.location.hostname || '127.0.0.1'}:{ftpInfo?.port || 2121}
                  </strong>
                </div>
                {inst.template_id === 'minecraft-java' && (
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>LOADER & JAR</div>
                    <strong
                      style={{
                        color: loaderStatus?.jar_exists ? 'var(--success)' : 'var(--warning)',
                      }}
                    >
                      {(inst.settings['mc_loader'] || 'paper').toUpperCase()}{' '}
                      {inst.settings['mc_version'] || 'latest'}{' '}
                      {loaderStatus
                        ? loaderStatus.jar_exists
                          ? `(${formatBytes(loaderStatus.jar_size_bytes)})`
                          : '(JAR mancante)'
                        : ''}
                    </strong>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  {inst.template_id === 'minecraft-java' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setTab('loader')}
                    >
                      <Download size={13} /> Loader & Versione
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setTab('console')}
                  >
                    <Terminal size={13} /> Console Live
                  </button>
                </div>
              </div>
            </div>

            {/* Automatic getsockopt / Port / JAR Diagnostics for Minecraft */}
            {(inst.category === 'minecraft' || inst.category === 'horizon') && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  fontSize: 12.5,
                }}
              >
                {inst.port < 25560 || inst.port > 25569 ? (
                  <div style={{ color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <AlertTriangle size={15} />
                    <span>
                      <strong>Attenzione (Errore getsockopt / Connection Refused):</strong> la porta{' '}
                      <code>{inst.port}</code> è fuori dal range <code>25560–25569</code> aperto sul tuo router!
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={async () => {
                        try {
                          await api(`/api/instances/${instanceId}`, {
                            method: 'PUT',
                            body: JSON.stringify({ port: 25565 }),
                          });
                          onNotify('Porta impostata a 25565 (server.properties aggiornato)! Riavvia il server.');
                          loadInstance();
                          onRefreshInstances();
                        } catch (err: any) {
                          onNotify(err.message);
                        }
                      }}
                    >
                      Imposta Porta 25565 Ora
                    </button>
                  </div>
                ) : inst.template_id === 'minecraft-java' && loaderStatus && !loaderStatus.jar_exists ? (
                  <div style={{ color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <AlertTriangle size={15} />
                    <span>
                      <strong>File server.jar mancante:</strong> vai nella tab{' '}
                      <strong>Loader &amp; Versione</strong> o premi <strong>Avvia</strong> per scaricarlo automaticamente.
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setTab('loader')}
                    >
                      Scarica server.jar
                    </button>
                  </div>
                ) : (
                  <div style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      Porta <code>{inst.port}</code> nel range router <code>25560–25569</code>.{' '}
                      {inst.status !== 'running'
                        ? 'Il server è spento: premi Avvia e attendi "Done (...)!" in Console prima di entrare (altrimenti Minecraft mostra getsockopt).'
                        : 'Se dalla stessa rete di casa ricevi getsockopt col dominio DuckDNS, entra usando l\'IP LAN locale del server (es. 192.168.1.x:' +
                          inst.port +
                          ').'}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid-4 gauges-grid">
            <Gauge
              label="Utilizzo CPU"
              value={inst.cpu_percent}
              displayValue={`${inst.cpu_percent.toFixed(1)}%`}
              sublabel="Processo nativo"
            />
            <Gauge
              label={`Memoria RAM (${ramUnit})`}
              value={memPct}
              displayValue={formatRamValue(inst.memory_mb, ramUnit)}
              sublabel={`di ${formatRamValue(inst.max_memory_mb, ramUnit)}`}
              color="var(--success)"
            />
            <Gauge
              label="Giocatori Online"
              value={playersPct}
              displayValue={`${inst.active_players.length} / ${inst.max_players}`}
              sublabel="Tracking live"
              color="#38bdf8"
            />
            <Gauge
              label="Spazio Disco"
              value={Math.min(100, inst.disk_mb / 50)}
              displayValue={`${inst.disk_mb.toFixed(1)} MB`}
              sublabel="Directory istanza"
              color="#f59e0b"
            />
          </div>

          <div className="grid-2">
            <SparkChart
              title="Storico CPU Istanza (1h)"
              unit="%"
              data={metrics.map((m) => ({ timestamp: m.timestamp, value: m.cpu_percent }))}
              maxOverride={100}
            />
            <SparkChart
              title={`Storico RAM Istanza (1h) [${ramUnit}]`}
              unit={ramUnit}
              color="#10b981"
              data={metrics.map((m) => ({
                timestamp: m.timestamp,
                value: ramUnit === 'GB' ? Number((m.memory_mb / 1024).toFixed(2)) : m.memory_mb,
              }))}
            />
          </div>

          <div className="card">
            <div className="card-header">
              <span className="card-title">Giocatori Connessi ({inst.active_players.length})</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Rilevamento automatico dai log in tempo reale
              </span>
            </div>
            {inst.active_players.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                Nessun giocatore connesso al momento.
              </p>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {inst.active_players.map((p) => (
                  <span
                    key={p}
                    style={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-subtle)',
                      padding: '5px 12px',
                      borderRadius: 99,
                      fontSize: 13,
                      fontWeight: 500,
                    }}
                  >
                    {p}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CONSOLE */}
      {tab === 'console' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card" style={{ padding: '12px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontFamily: 'var(--font-display)', textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--accent)' }}>
                Comandi Rapidi Console:
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { label: 'Stato / TPS', cmd: 'status' },
                  { label: 'Help', cmd: 'help' },
                  { label: 'Save-All', cmd: 'save-all' },
                  { label: 'Whitelist On', cmd: 'whitelist on' },
                  { label: 'Whitelist Off', cmd: 'whitelist off' },
                  { label: 'Simula Join Player', cmd: 'simjoin StarkGold 79.12.45.8' },
                  { label: 'Simula Leave', cmd: 'simleave StarkGold' },
                ].map((q) => (
                  <button
                    key={q.cmd}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!isRunning}
                    onClick={async () => {
                      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                        wsRef.current.send(q.cmd);
                      } else {
                        await api(`/api/instances/${instanceId}/command`, {
                          method: 'POST',
                          body: JSON.stringify({ command: q.cmd }),
                        });
                      }
                    }}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="console-box">
            <div className="console-output">
              {lines.length === 0 && (
                <div style={{ color: 'var(--text-muted)' }}>
                  Console connessa via WebSocket. Avvia l&apos;istanza per visualizzare l&apos;output in tempo reale...
                </div>
              )}
              {lines.map((l, idx) => (
                <div key={idx} className="console-line">
                  <span className="console-ts">[{l.timestamp}]</span>
                  <span className={`console-stream-${l.stream}`}>{l.message}</span>
                </div>
              ))}
              <div ref={consoleEndRef} />
            </div>
            <form className="console-input-bar" onSubmit={sendConsoleCmd}>
              <input
                placeholder={
                  isRunning
                    ? 'Invia comando a stdin (es. help, status, say Ciao, op <player>, whitelist add <player>)...'
                    : 'Avvia il server per inviare comandi...'
                }
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
                disabled={!isRunning}
              />
              <button type="submit" className="btn btn-primary" disabled={!isRunning}>
                <Send size={14} /> Invia
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB DEDICATA: LOADER & VERSIONE (PAPER / PURPUR / FABRIC / VANILLA + SCARICA SUBITO) */}
      {tab === 'loader' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Download size={18} color="var(--accent)" />
                <span className="card-title">
                  Loader & Versione Minecraft — Scarica & Carica Subito server.jar
                </span>
                {loaderStatus && (
                  <span
                    className={`status-badge ${
                      loaderStatus.jar_exists ? 'status-running' : 'status-crashed'
                    }`}
                  >
                    <span className="status-dot" />
                    {loaderStatus.jar_exists
                      ? `server.jar Presente (${formatBytes(loaderStatus.jar_size_bytes)})`
                      : 'server.jar Non Trovato'}
                  </span>
                )}
              </div>
            </div>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 18 }}>
              Seleziona il <strong>Loader</strong> (PaperMC per plugin, Fabric per mod <code>/mods</code>, Purpur o
              Vanilla ufficiale Mojang), scegli la <strong>Versione</strong> e premi{' '}
              <strong>Scarica &amp; Carica server.jar Subito</strong>: il file viene scaricato direttamente nella
              cartella dell&apos;istanza con <code>eula=true</code> già attivo.
            </p>

            {/* 4 Loader Visual Cards */}
            <div className="grid-4" style={{ marginBottom: 18 }}>
              {[
                {
                  id: 'paper',
                  title: 'PaperMC',
                  sub: 'Consigliato per Plugin (/plugins) e massime prestazioni',
                  badge: 'PLUGIN • HIGH TPS',
                },
                {
                  id: 'fabric',
                  title: 'Fabric Loader',
                  sub: 'Consigliato per Mod (/mods) e ottimizzazioni Lithium/Sodium',
                  badge: 'MODS • LEGGERO',
                },
                {
                  id: 'purpur',
                  title: 'PurpurMC',
                  sub: 'Fork avanzato di Paper con centinaia di opzioni gameplay extra',
                  badge: 'PAPER FORK • EXTRA',
                },
                {
                  id: 'vanilla',
                  title: 'Mojang Vanilla',
                  sub: 'Server ufficiale originale Mojang 100% puro senza modifiche',
                  badge: 'UFFICIALE MOJANG',
                },
              ].map((l) => {
                const active = loaderPick === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setLoaderPick(l.id);
                      loadLoaderInfo(l.id);
                    }}
                    className="card"
                    style={{
                      textAlign: 'left',
                      padding: 15,
                      cursor: 'pointer',
                      border: active
                        ? '2px solid var(--accent)'
                        : '1px solid var(--border-subtle)',
                      background: active
                        ? 'linear-gradient(135deg, rgba(245, 185, 50, 0.2), rgba(15, 15, 22, 0.95))'
                        : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 15, color: '#fff4d2' }}>{l.title}</span>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontFamily: 'var(--font-mono)',
                          padding: '2px 6px',
                          borderRadius: 99,
                          background: 'rgba(245, 185, 50, 0.14)',
                          color: 'var(--accent-hover)',
                        }}
                      >
                        {l.badge}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.38 }}>
                      {l.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Version Selector + Immediate Download Button */}
            <div
              className="card"
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border-strong)',
                padding: 18,
              }}
            >
              <div className="grid-3" style={{ alignItems: 'flex-end' }}>
                <div className="field">
                  <label>Seleziona Versione Disponibile ({loaderPick.toUpperCase()})</label>
                  <select
                    value={versionPick}
                    onChange={(e) => setVersionPick(e.target.value)}
                  >
                    <option value="latest">latest (Ultima stabile disponibile)</option>
                    {(loaderStatus?.available_versions || []).map((v) => (
                      <option key={v} value={v}>
                        Minecraft {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Oppure digita Versione Manuale (es. 26.3 / 1.21.4)</label>
                  <input
                    value={versionPick}
                    onChange={(e) => setVersionPick(e.target.value)}
                    placeholder="latest"
                  />
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%', padding: '10px 18px', fontSize: 14 }}
                    disabled={jarDownloading}
                    onClick={async () => {
                      setJarDownloading(true);
                      try {
                        const res = await api<{
                          loader: string;
                          mc_version: string;
                          build_info: string;
                          size_bytes: number;
                        }>(`/api/instances/${instanceId}/minecraft/install-jar`, {
                          method: 'POST',
                          body: JSON.stringify({
                            loader: loaderPick,
                            version: versionPick || 'latest',
                          }),
                        });
                        setCfgSettings((s) => ({
                          ...s,
                          mc_loader: res.loader,
                          mc_version: res.mc_version,
                        }));
                        onNotify(
                          `server.jar installato: ${res.loader.toUpperCase()} ${res.mc_version} (${res.build_info}, ${formatBytes(res.size_bytes)})!`
                        );
                        await loadLoaderInfo(res.loader);
                        loadInstance();
                      } catch (err: any) {
                        onNotify(`Errore download server.jar: ${err.message}`);
                      } finally {
                        setJarDownloading(false);
                      }
                    }}
                  >
                    <Download size={16} />
                    {jarDownloading
                      ? 'Download in corso...'
                      : `Scarica & Carica server.jar Subito`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: COMPLETE CONFIGURATION MENU */}
      {tab === 'config' && (
        <form onSubmit={saveConfig} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <span className="card-title">Parametri di Avvio, Risorse, Lifecycle & Ambiente</span>
              <button type="submit" className="btn btn-primary">
                <Save size={14} /> Salva & Applica Configurazione
              </button>
            </div>
            <div className="grid-3" style={{ marginBottom: 14 }}>
              <div className="field">
                <label>Nome Istanza</label>
                <input value={cfgName} onChange={(e) => setCfgName(e.target.value)} />
              </div>
              <div className="field">
                <label>Porta Principale</label>
                <input type="number" value={cfgPort} onChange={(e) => setCfgPort(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>Slot Giocatori Massimi</label>
                <input
                  type="number"
                  value={cfgMaxPlayers}
                  onChange={(e) => setCfgMaxPlayers(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <label>RAM Massima Allocata ({ramUnit})</label>
                  <div className="pill-group" style={{ padding: 1 }}>
                    <button
                      type="button"
                      className={`pill-btn ${ramUnit === 'MB' ? 'active' : ''}`}
                      style={{ padding: '1px 7px', fontSize: 10.5 }}
                      onClick={() => setRamUnit('MB')}
                    >
                      MB
                    </button>
                    <button
                      type="button"
                      className={`pill-btn ${ramUnit === 'GB' ? 'active' : ''}`}
                      style={{ padding: '1px 7px', fontSize: 10.5 }}
                      onClick={() => setRamUnit('GB')}
                    >
                      GB
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step={ramUnit === 'GB' ? 0.5 : 256}
                  min={ramUnit === 'GB' ? 0.5 : 256}
                  value={mbToUnitNumber(cfgMaxMem, ramUnit)}
                  onChange={(e) => setCfgMaxMem(unitNumberToMb(Number(e.target.value), ramUnit))}
                />
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                  {[2048, 4096, 8192, 16384].map((mb) => (
                    <button
                      key={mb}
                      type="button"
                      className={`btn btn-sm ${cfgMaxMem === mb ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ padding: '1px 6px', fontSize: 10 }}
                      onClick={() => setCfgMaxMem(mb)}
                    >
                      {ramUnit === 'GB' ? `${mb / 1024} GB` : `${mb} MB`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>Eseguibile Nativo</label>
                <input value={cfgExec} onChange={(e) => setCfgExec(e.target.value)} />
              </div>
              <div className="field">
                <label>Directory di Lavoro</label>
                <input value={inst.work_dir} disabled />
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 14 }}>
              <div className="field">
                <label>Argomenti Riga di Comando (usa {'{PORT}'}, {'{MAX_MEMORY}'}, {'{MAX_PLAYERS}'})</label>
                <input value={cfgArgs} onChange={(e) => setCfgArgs(e.target.value)} />
                {inst.template_id === 'minecraft-java' && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setCfgArgs(
                          '-Xms1024M -Xmx{MAX_MEMORY}M -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -jar server.jar nogui'
                        )
                      }
                    >
                      Applica Preset JVM Aikar&apos;s Flags
                    </button>
                  </div>
                )}
              </div>
              <div className="field">
                <label>Variabili d&apos;Ambiente (KEY=VALUE, una per riga)</label>
                <textarea
                  rows={2}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
                  placeholder="RUST_LOG=info&#10;TZ=Europe/Rome"
                  value={cfgEnvText}
                  onChange={(e) => setCfgEnvText(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={cfgAutoRestart}
                  onChange={(e) => setCfgAutoRestart(e.target.checked)}
                />
                Watchdog Auto-Restart in caso di crash
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={cfgAutoStart}
                  onChange={(e) => setCfgAutoStart(e.target.checked)}
                />
                Auto-Start all&apos;avvio del nodo GOLDSMP
              </label>
            </div>
          </div>

          {inst.template_id === 'minecraft-java' && (
            <div className="card" style={{ borderColor: 'rgba(34, 197, 94, 0.35)' }}>
              <div className="card-header" style={{ flexWrap: 'wrap' }}>
                <span className="card-title">
                  <Download size={16} color="var(--success)" /> Auto-Installer & Cambio Motore server.jar (Paper / Purpur / Fabric / Vanilla)
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={horizonInstalling}
                  onClick={async () => {
                    setHorizonInstalling(true);
                    try {
                      const loader = cfgSettings['mc_loader'] || 'paper';
                      const version = cfgSettings['mc_version'] || 'latest';
                      const res = await api<{
                        loader: string;
                        mc_version: string;
                        build_info: string;
                        size_bytes: number;
                      }>(`/api/instances/${instanceId}/minecraft/install-jar`, {
                        method: 'POST',
                        body: JSON.stringify({ loader, version }),
                      });
                      onNotify(
                        `Scaricato server.jar: ${res.loader.toUpperCase()} ${res.mc_version} (${res.build_info})!`
                      );
                    } catch (err: any) {
                      onNotify(`Errore download server.jar: ${err.message}`);
                    } finally {
                      setHorizonInstalling(false);
                    }
                  }}
                >
                  <Download size={14} />{' '}
                  {horizonInstalling
                    ? 'Download server.jar in corso...'
                    : `Scarica / Aggiorna server.jar (${(cfgSettings['mc_loader'] || 'paper').toUpperCase()})`}
                </button>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 12 }}>
                Ogni nuova istanza Minecraft Java scarica automaticamente <code>server.jar</code> alla creazione e al primo avvio.
                Usa questo pannello se vuoi cambiare motore (es. passare da <strong>Paper</strong> a <strong>Fabric</strong>,{' '}
                <strong>Purpur</strong> o <strong>Vanilla</strong>) o aggiornare la versione di Minecraft.
              </p>
              <div className="grid-2">
                <div className="field">
                  <label>Motore Server (Loader)</label>
                  <select
                    value={cfgSettings['mc_loader'] || 'paper'}
                    onChange={(e) =>
                      setCfgSettings((s) => ({ ...s, mc_loader: e.target.value }))
                    }
                  >
                    <option value="paper">PaperMC (Consigliato per Plugin & Performance)</option>
                    <option value="purpur">Purpur (Fork di Paper con opzioni extra)</option>
                    <option value="fabric">Fabric Server (Consigliato per Mod /mods)</option>
                    <option value="vanilla">Mojang Vanilla Ufficiale</option>
                  </select>
                </div>
                <div className="field">
                  <label>Versione Minecraft (latest o specifica es. 1.21.4 / 26.3)</label>
                  <input
                    value={cfgSettings['mc_version'] || 'latest'}
                    onChange={(e) =>
                      setCfgSettings((s) => ({ ...s, mc_version: e.target.value }))
                    }
                    placeholder="latest"
                  />
                </div>
              </div>
            </div>
          )}

          {tpl && tpl.settings_schema.length > 0 && (() => {
            const cats = Array.from(new Set(tpl.settings_schema.map((s) => s.category)));
            const filteredSchema = tpl.settings_schema.filter((f) => {
              const matchCat = cfgCat === 'all' || f.category === cfgCat;
              const q = cfgSearch.toLowerCase();
              const matchQ =
                !q ||
                f.label.toLowerCase().includes(q) ||
                f.key.toLowerCase().includes(q) ||
                f.description.toLowerCase().includes(q);
              return matchCat && matchQ;
            });

            return (
              <div className="card">
                <div className="card-header" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
                  <div>
                    <span className="card-title">
                      Controllo Completo Impostazioni — {tpl.name} ({tpl.settings_schema.length} opzioni)
                    </span>
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                      Ogni modifica viene scritta automaticamente nel file di configurazione nativo del server.
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      placeholder="Filtra opzione (es. view, port, rcon, pvp)..."
                      value={cfgSearch}
                      onChange={(e) => setCfgSearch(e.target.value)}
                      style={{ minWidth: 230 }}
                    />
                    <button type="submit" className="btn btn-primary btn-sm">
                      <Save size={14} /> Salva ({filteredSchema.length})
                    </button>
                  </div>
                </div>

                {/* Category Sub-Tabs */}
                <div className="pill-group" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`pill-btn ${cfgCat === 'all' ? 'active' : ''}`}
                    onClick={() => setCfgCat('all')}
                  >
                    Tutte ({tpl.settings_schema.length})
                  </button>
                  {cats.map((c) => (
                    <button
                      type="button"
                      key={c}
                      className={`pill-btn ${cfgCat === c ? 'active' : ''}`}
                      onClick={() => setCfgCat(c)}
                    >
                      {c} ({tpl.settings_schema.filter((s) => s.category === c).length})
                    </button>
                  ))}
                </div>

                <div className="grid-3">
                  {filteredSchema.map((field) => (
                    <div key={field.key} className="field">
                      <label style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <span>{field.label}</span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {field.key}
                        </span>
                      </label>
                      {field.field_type === 'select' && field.options ? (
                        <select
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        >
                          {field.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.field_type === 'boolean' ? (
                        <select
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        >
                          <option value="true">Attivo (true)</option>
                          <option value="false">Disattivo (false)</option>
                        </select>
                      ) : (
                        <input
                          type={field.field_type === 'number' ? 'number' : 'text'}
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        />
                      )}
                      <span className="field-hint">{field.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="card" style={{ borderColor: 'rgba(239, 68, 68, 0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 600, color: 'var(--danger)' }}>Zona Pericolosa</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Rimuove questa istanza dal pannello (richiede tripla conferma con digitazione di CONFERMA).
                </div>
              </div>
              <button type="button" className="btn btn-danger" onClick={openDeleteModal}>
                <Trash2 size={14} /> Elimina Istanza
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB HORIZON MC (RUST) DEDICATED MENU */}
      {tab === 'horizon' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Zap size={18} color="var(--accent)" />
                <span className="card-title">Horizon MC Server (Rust 26.3 Engine) — Gestione Rapida</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={horizonInstalling}
                  onClick={async () => {
                    setHorizonInstalling(true);
                    try {
                      const res = await api<{ message: string }>(
                        `/api/instances/${instanceId}/horizon/install`,
                        { method: 'POST' }
                      );
                      onNotify(res.message);
                      loadFiles(curPath);
                    } catch (err: any) {
                      onNotify(err.message);
                    } finally {
                      setHorizonInstalling(false);
                    }
                  }}
                >
                  <Download size={14} />{' '}
                  {horizonInstalling
                    ? 'Verifica/Download in corso...'
                    : 'Scarica / Aggiorna Release Ufficiale Horizon'}
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    setTab('files');
                    setCurPath('');
                    try {
                      const res = await api<{ path: string; content: string }>(
                        `/api/instances/${instanceId}/files/content?path=server.toml`
                      );
                      setEditingPath(res.path);
                      setEditingContent(res.content);
                    } catch {}
                  }}
                >
                  <FileText size={14} /> Apri server.toml
                </button>
              </div>
            </div>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
              <strong>Horizon MC</strong> è la riscrittura nativa in Rust di Minecraft Java Edition 26.3:
              zero JVM, consumo RAM dimezzato, compatibile sia con client Horizon sia con client Vanilla Java 26.3,
              mondi Vanilla e mod <code>.hmod</code>.
            </p>

            <div className="grid-4" style={{ marginBottom: 16 }}>
              {[
                { label: 'Cartella Mondo (world/)', folder: 'world', desc: 'Salvataggi, region e level.dat' },
                { label: 'Mod Native (mods/)', folder: 'mods', desc: 'Mod Horizon .hmod e addon' },
                { label: 'Datapack (datapacks/)', folder: 'datapacks', desc: 'Datapack Vanilla & Horizon' },
                { label: 'Accesso FTP Diretto', folder: '__ftp__', desc: `Porta ${ftpInfo?.port || 2121} (${ftpInfo?.username || 'inst'})` },
              ].map((item) => (
                <button
                  key={item.folder}
                  type="button"
                  className="card"
                  style={{
                    textAlign: 'left',
                    padding: 14,
                    cursor: 'pointer',
                    border: '1px solid var(--border-subtle)',
                  }}
                  onClick={() => {
                    if (item.folder === '__ftp__') {
                      setTab('ftp');
                    } else {
                      setCurPath(item.folder);
                      setTab('files');
                    }
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--accent-hover)', fontSize: 13.5 }}>
                    {item.label}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {item.desc}
                  </div>
                </button>
              ))}
            </div>

            {tpl && (
              <form onSubmit={saveConfig}>
                <div className="card-header" style={{ marginTop: 8 }}>
                  <span className="card-title">Configurazione Rapida server.toml</span>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Save size={14} /> Salva in server.toml
                  </button>
                </div>
                <div className="grid-3">
                  {tpl.settings_schema.map((field) => (
                    <div key={field.key} className="field">
                      <label>{field.label}</label>
                      {field.field_type === 'select' && field.options ? (
                        <select
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        >
                          {field.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.field_type === 'boolean' ? (
                        <select
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        >
                          <option value="true">Attivo (true)</option>
                          <option value="false">Disattivo (false)</option>
                        </select>
                      ) : (
                        <input
                          type={field.field_type === 'number' ? 'number' : 'text'}
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        />
                      )}
                      <span className="field-hint">{field.description}</span>
                    </div>
                  ))}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB GITHUB WEB SERVICE AUTO-DEPLOYER */}
      {tab === 'webservice' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Globe size={18} color="var(--arc-cyan)" />
                <span className="card-title">GitHub Web Service — Auto-Clone, Build & Run</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    try {
                      const res = await api<{ message: string }>(
                        `/api/instances/${instanceId}/github/sync`,
                        { method: 'POST' }
                      );
                      onNotify(res.message);
                      loadInstance();
                    } catch (err: any) {
                      onNotify(err.message);
                    }
                  }}
                >
                  <RotateCw size={14} /> Git Pull, Rebuild & Riavvia Ora
                </button>
                <a
                  href={`http://${window.location.hostname || 'localhost'}:${inst.port}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <Globe size={14} /> Apri Web Service (:{inst.port})
                </a>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setCurPath('repo');
                    setTab('files');
                  }}
                >
                  <Folder size={14} /> Esplora File Repo (/repo)
                </button>
              </div>
            </div>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Questo servizio clona automaticamente la repository GitHub indicata, rileva lo stack
              (<strong>Node.js / Next / Vite</strong>, <strong>Python</strong>, <strong>Rust</strong>,{' '}
              <strong>Go</strong> o <strong>Static HTML</strong>), installa le dipendenze e mantiene attivo il web
              server sulla porta <strong>:{inst.port}</strong>.
            </p>

            {tpl && (
              <form onSubmit={saveConfig}>
                <div className="grid-3" style={{ marginBottom: 14 }}>
                  {tpl.settings_schema.map((field) => (
                    <div key={field.key} className="field">
                      <label>{field.label}</label>
                      {field.field_type === 'select' && field.options ? (
                        <select
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        >
                          {field.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.field_type === 'boolean' ? (
                        <select
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        >
                          <option value="true">Attivo (true)</option>
                          <option value="false">Disattivo (false)</option>
                        </select>
                      ) : (
                        <input
                          type={field.field_type === 'number' ? 'number' : 'text'}
                          value={cfgSettings[field.key] ?? field.default_value}
                          onChange={(e) =>
                            setCfgSettings((s) => ({ ...s, [field.key]: e.target.value }))
                          }
                        />
                      )}
                      <span className="field-hint">{field.description}</span>
                    </div>
                  ))}
                </div>
                <button type="submit" className="btn btn-primary">
                  <Save size={14} /> Salva Configurazione Repository & Pipeline
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB FTP & CARTELLE ISTANZA */}
      {tab === 'ftp' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <HardDrive size={18} color="var(--accent)" />
                <span className="card-title">Server FTP Nativo dell&apos;Istanza (FileZilla / WinSCP / Cyberduck)</span>
              </div>
              <button
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  const updated = await api<FtpInfo>(`/api/instances/${instanceId}/ftp/rotate`, {
                    method: 'POST',
                  });
                  setFtpInfo(updated);
                  onNotify('Nuova password FTP generata');
                }}
              >
                <KeyRound size={14} /> Rigenera Password FTP
              </button>
            </div>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Ogni istanza ha un accesso FTP isolato (chroot nella directory dell&apos;istanza) per caricare e
              gestire direttamente la cartella del server, il <strong>mondo (world/)</strong>, le{' '}
              <strong>mod (mods/)</strong>, i <strong>plugin (plugins/)</strong> e i file di configurazione.
            </p>

            {ftpInfo && (
              <div className="grid-4" style={{ marginBottom: 16, fontFamily: 'var(--font-mono)', fontSize: 13 }}>
                <div className="card" style={{ padding: 14 }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>HOST / PROTOCOLLO</div>
                  <div style={{ fontWeight: 700, marginTop: 4 }}>
                    ftp://{window.location.hostname || ftpInfo.host}
                  </div>
                </div>
                <div className="card" style={{ padding: 14 }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>PORTA FTP</div>
                  <div style={{ fontWeight: 700, color: 'var(--accent-hover)', marginTop: 4 }}>
                    {ftpInfo.port}
                  </div>
                </div>
                <div className="card" style={{ padding: 14 }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>USERNAME FTP</div>
                  <div style={{ fontWeight: 700, marginTop: 4 }}>{ftpInfo.username}</div>
                </div>
                <div className="card" style={{ padding: 14 }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>PASSWORD FTP</div>
                  <div style={{ fontWeight: 700, color: 'var(--arc-cyan)', marginTop: 4 }}>
                    {ftpInfo.password}
                  </div>
                </div>
              </div>
            )}

            {ftpInfo && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  URL Rapido FileZilla / Terminale:
                </div>
                <pre
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    padding: 12,
                    borderRadius: 'var(--radius-sm)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 12.5,
                    color: 'var(--accent-hover)',
                    overflowX: 'auto',
                  }}
                >
                  {`ftp://${ftpInfo.username}:${ftpInfo.password}@${window.location.hostname || ftpInfo.host}:${ftpInfo.port}/`}
                </pre>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <span className="card-title">Accesso Rapido Cartelle Server (Root, Mondo, Mod, Plugin)</span>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setCurPath('');
                  setTab('files');
                }}
              >
                <Folder size={14} /> Cartella Root Server (/)
              </button>
              {['world', 'mods', 'plugins', 'datapacks', 'logs'].map((folder) => (
                <button
                  key={folder}
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    try {
                      await api(`/api/instances/${instanceId}/files/mkdir`, {
                        method: 'POST',
                        body: JSON.stringify({ path: folder }),
                      });
                    } catch {}
                    setCurPath(folder);
                    setTab('files');
                  }}
                >
                  <Folder size={14} /> /{folder}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB ACCESSI & PERMESSI ISTANZA (+) */}
      {tab === 'access' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header">
              <span className="card-title">
                Crea Nuovo Utente per "{inst.name}" o Intero Server (con Invio Email Automatico)
              </span>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
              Alla creazione viene inviata automaticamente una mail al possessore con oggetto{' '}
              <strong>&quot;Il tuo account per GOLDSMP è attivo&quot;</strong>. Puoi limitare l&apos;utente solo a
              questa istanza oppure dargli accesso all&apos;intero server.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                placeholder="Username"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
              />
              <input
                placeholder="Email proprietario (riceverà la mail)"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                style={{ minWidth: 230 }}
              />
              <input
                type="password"
                placeholder="Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <select value={newScope} onChange={(e) => setNewScope(e.target.value as any)}>
                <option value="this">Solo questa istanza ({inst.name})</option>
                <option value="all">Intero Server (Tutte le istanze)</option>
              </select>
              <button
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  if (!newUsername.trim() || !newPassword) return;
                  try {
                    const perms =
                      newScope === 'all'
                        ? ['*']
                        : [`instance:${instanceId}`, 'instances.read', 'instances.control', 'files.write'];
                    await api('/api/users', {
                      method: 'POST',
                      body: JSON.stringify({
                        username: newUsername.trim(),
                        email: newEmail.trim(),
                        password: newPassword,
                        role: newScope === 'all' ? 'admin' : 'operator',
                        permissions: perms,
                      }),
                    });
                    setNewUsername('');
                    setNewEmail('');
                    setNewPassword('');
                    onNotify(
                      `Utente creato! Inviata mail "Il tuo account per GOLDSMP è attivo"`
                    );
                    loadPanelUsers();
                  } catch (err: any) {
                    onNotify(err.message);
                  }
                }}
              >
                <Plus size={14} /> Crea & Invia Email
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <span className="card-title">
                Utenti Esistenti — Premi (+) per abilitare utenti di altre istanze anche su "{inst.name}"
              </span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Ruolo</th>
                    <th>Accesso Attuale</th>
                    <th style={{ textAlign: 'right' }}>Permesso su "{inst.name}"</th>
                  </tr>
                </thead>
                <tbody>
                  {panelUsers.map((u) => {
                    const isGlobal =
                      u.role === 'superadmin' ||
                      u.role === 'admin' ||
                      u.permissions.includes('*');
                    const hasThis =
                      isGlobal || u.permissions.includes(`instance:${instanceId}`);
                    const otherInstances = u.permissions
                      .filter((p) => p.startsWith('instance:') && p !== `instance:${instanceId}`)
                      .map((p) => p.replace('instance:', '').slice(0, 8));

                    return (
                      <tr key={u.id}>
                        <td style={{ fontWeight: 600 }}>{u.username}</td>
                        <td>{u.email}</td>
                        <td>{u.role}</td>
                        <td style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
                          {isGlobal ? (
                            <span className="status-badge status-running">Intero Server (*)</span>
                          ) : hasThis ? (
                            <span className="status-badge status-starting">
                              Abilitato qui{' '}
                              {otherInstances.length > 0 && `(+${otherInstances.length} altre)`}
                            </span>
                          ) : (
                            <span className="status-badge status-stopped">
                              Altre istanze ({otherInstances.join(', ') || 'nessuna'})
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {isGlobal ? (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              Accesso Globale
                            </span>
                          ) : hasThis ? (
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={async () => {
                                await api(`/api/users/${u.id}/instances/${instanceId}`, {
                                  method: 'DELETE',
                                });
                                onNotify(`Rimosso accesso a ${u.username} per questa istanza`);
                                loadPanelUsers();
                              }}
                            >
                              Rimuovi da questa istanza
                            </button>
                          ) : (
                            <button
                              className="btn btn-primary btn-sm"
                              title="Aggiungi permesso anche per questa istanza"
                              onClick={async () => {
                                await api(`/api/users/${u.id}/instances`, {
                                  method: 'POST',
                                  body: JSON.stringify({ instance_id: instanceId }),
                                });
                                onNotify(`Aggiunto permesso (+) a ${u.username} per "${inst.name}"!`);
                                loadPanelUsers();
                              }}
                            >
                              <Plus size={14} /> Aggiungi a questa istanza
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: FILE MANAGER */}
      {tab === 'files' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="card-title">/{curPath}</span>
                {curPath && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const parts = curPath.split('/').filter(Boolean);
                      parts.pop();
                      setCurPath(parts.join('/'));
                    }}
                  >
                    .. Livello superiore
                  </button>
                )}
                {/* Quick jump buttons for Server / World / Mods / Plugins */}
                <div style={{ display: 'flex', gap: 4, marginLeft: 8, flexWrap: 'wrap' }}>
                  <button
                    className={`btn btn-sm ${curPath === '' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setCurPath('')}
                  >
                    Root /
                  </button>
                  {['world', 'mods', 'plugins'].map((qf) => (
                    <button
                      key={qf}
                      className={`btn btn-sm ${curPath === qf ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={async () => {
                        try {
                          await api(`/api/instances/${instanceId}/files/mkdir`, {
                            method: 'POST',
                            body: JSON.stringify({ path: qf }),
                          });
                        } catch {}
                        setCurPath(qf);
                      }}
                    >
                      /{qf}
                    </button>
                  ))}
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setTab('ftp')}
                    title="Credenziali FTP per FileZilla / WinSCP"
                  >
                    <HardDrive size={13} /> Credenziali FTP
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    const name = prompt('Nome nuova cartella:');
                    if (!name) return;
                    const p = curPath ? `${curPath}/${name}` : name;
                    await api(`/api/instances/${instanceId}/files/mkdir`, {
                      method: 'POST',
                      body: JSON.stringify({ path: p }),
                    });
                    loadFiles(curPath);
                  }}
                >
                  <FolderPlus size={14} /> Nuova Cartella
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const name = prompt('Nome nuovo file (es. config.yml):');
                    if (!name) return;
                    const p = curPath ? `${curPath}/${name}` : name;
                    setEditingPath(p);
                    setEditingContent('');
                  }}
                >
                  <FileText size={14} /> Nuovo File
                </button>
              </div>
            </div>

            {/* Download directly from URL (AMP feature!) */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <input
                style={{ flex: 2, minWidth: 200 }}
                placeholder="Scarica file da URL diretto (es. PaperMC jar, mod, script)..."
                value={dlUrl}
                onChange={(e) => setDlUrl(e.target.value)}
              />
              <input
                style={{ flex: 1, minWidth: 140 }}
                placeholder="Nome file (es. server.jar)"
                value={dlName}
                onChange={(e) => setDlName(e.target.value)}
              />
              <button
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  if (!dlUrl || !dlName) return;
                  const dest = curPath ? `${curPath}/${dlName}` : dlName;
                  try {
                    await api(`/api/instances/${instanceId}/files/download-url`, {
                      method: 'POST',
                      body: JSON.stringify({ url: dlUrl, dest_path: dest }),
                    });
                    onNotify(`Scaricato ${dest}`);
                    setDlUrl('');
                    setDlName('');
                    loadFiles(curPath);
                  } catch (err: any) {
                    onNotify(err.message);
                  }
                }}
              >
                <Download size={14} /> Scarica URL
              </button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Dimensione</th>
                    <th>Modificato</th>
                    <th style={{ textAlign: 'right' }}>Azioni</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => (
                    <tr key={f.path}>
                      <td>
                        <button
                          onClick={() => openFile(f)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                            color: f.is_dir ? 'var(--accent)' : 'var(--text-primary)',
                            fontWeight: f.is_dir ? 600 : 400,
                          }}
                        >
                          {f.is_dir ? <Folder size={15} /> : <FileText size={15} />}
                          {f.name}
                        </button>
                      </td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        {f.is_dir ? '--' : formatBytes(f.size)}
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                        {f.modified ? new Date(f.modified).toLocaleString() : '--'}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={async () => {
                            if (!confirm(`Eliminare ${f.name}?`)) return;
                            await api(
                              `/api/instances/${instanceId}/files?path=${encodeURIComponent(f.path)}`,
                              { method: 'DELETE' }
                            );
                            loadFiles(curPath);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {editingPath && (
            <div className="card">
              <div className="card-header">
                <span className="card-title" style={{ fontFamily: 'var(--font-mono)' }}>
                  Editor: {editingPath}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => setEditingPath(null)}>
                    Chiudi
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={saveFile}>
                    <Save size={14} /> Salva File
                  </button>
                </div>
              </div>
              <textarea
                className="code-editor"
                value={editingContent}
                onChange={(e) => setEditingContent(e.target.value)}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 5: INSTALLED MODS FOLDER MANAGER + MODRINTH ACCOUNT LOGIN + MC-VERSION STORE */}
      {tab === 'mods' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Modrinth Account Login + Personal & Private Mods + Direct Local Upload */}
          <div
            className="card"
            style={{
              border: '1px solid rgba(56, 189, 248, 0.35)',
              background:
                'linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, rgba(15, 15, 22, 0.96) 70%)',
            }}
          >
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <KeyRound size={18} color="var(--success)" />
                <span className="card-title">
                  Account Modrinth & Mod Personali / Private
                </span>
                <span
                  className={`status-badge ${
                    modrinthAuth?.connected ? 'status-running' : 'status-stopped'
                  }`}
                >
                  <span className="status-dot" />
                  {modrinthAuth?.connected
                    ? `Connesso come ${modrinthAuth.username}`
                    : 'Non autenticato'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  ref={modFileInputRef}
                  type="file"
                  multiple
                  accept=".jar,.hmod,.disabled"
                  style={{ display: 'none' }}
                  onChange={(e) => handleUploadPersonalModFiles(e.target.files)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={uploadingModFile}
                  onClick={() => modFileInputRef.current?.click()}
                >
                  <Plus size={14} />{' '}
                  {uploadingModFile
                    ? 'Caricamento...'
                    : `Carica File Mod Personale (.jar) in /${modsFolder}`}
                </button>
                {modrinthAuth?.connected && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      const st = await api<ModrinthAuthStatus>('/api/modrinth/auth/logout', {
                        method: 'POST',
                      });
                      setModrinthAuth(st);
                      setPersonalProjects([]);
                      onNotify('Account Modrinth disconnesso');
                    }}
                  >
                    Disconnetti Modrinth
                  </button>
                )}
              </div>
            </div>

            {!modrinthAuth?.connected ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Effettua il login con il tuo <strong>Personal Access Token (PAT) di Modrinth</strong> (crealo da{' '}
                  <a
                    href="https://modrinth.com/settings/pats"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--accent)', textDecoration: 'underline' }}
                  >
                    modrinth.com/settings/pats
                  </a>
                  ) per visualizzare e installare con 1 click le tue <strong>mod personali, bozze, non in elenco o private</strong>, oppure carica direttamente un file <code>.jar</code> dal tuo PC col pulsante qui sopra.
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="password"
                    style={{ flex: 1, minWidth: 280 }}
                    placeholder="Incolla Token Modrinth (es. mrp_...)"
                    value={modrinthTokenInput}
                    onChange={(e) => setModrinthTokenInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      if (!modrinthTokenInput.trim()) return;
                      try {
                        const st = await api<ModrinthAuthStatus>('/api/modrinth/auth/login', {
                          method: 'POST',
                          body: JSON.stringify({ token: modrinthTokenInput.trim() }),
                        });
                        setModrinthAuth(st);
                        setModrinthTokenInput('');
                        onNotify(`Login Modrinth effettuato come ${st.username}!`);
                        loadModrinthAuth();
                      } catch (err: any) {
                        onNotify(err.message);
                      }
                    }}
                  >
                    <KeyRound size={14} /> Login su Modrinth
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div
                  style={{
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    marginBottom: personalProjects.length > 0 ? 12 : 0,
                  }}
                >
                  Accesso autenticato attivo per <strong>{modrinthAuth.username}</strong> — trovate{' '}
                  <strong>{personalProjects.length}</strong> mod/progetti personali sul tuo account Modrinth (inclusi progetti privati, bozze o non pubblici):
                </div>
                {personalProjects.length > 0 && (
                  <div className="grid-2">
                    {personalProjects.map((p) => (
                      <div
                        key={p.project_id}
                        style={{
                          display: 'flex',
                          gap: 12,
                          padding: 12,
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-strong)',
                          alignItems: 'center',
                        }}
                      >
                        {p.icon_url ? (
                          <img
                            src={p.icon_url}
                            alt={p.title}
                            style={{ width: 42, height: 42, borderRadius: 8, objectFit: 'cover' }}
                          />
                        ) : (
                          <div className="instance-icon-box">
                            <Package size={18} />
                          </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontWeight: 700, fontSize: 13.5, color: '#fff4d2' }}>
                              {p.title}
                            </span>
                            {p.status && (
                              <span
                                style={{
                                  fontSize: 10,
                                  padding: '1px 6px',
                                  borderRadius: 99,
                                  background: 'rgba(245, 185, 50, 0.16)',
                                  color: 'var(--accent)',
                                  textTransform: 'uppercase',
                                  fontFamily: 'var(--font-mono)',
                                }}
                              >
                                {p.status}
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            try {
                              const res = await api<{ installed: string; folder: string }>(
                                `/api/instances/${instanceId}/mods/install`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    project_id: p.project_id,
                                    folder: modsFolder,
                                    mc_version:
                                      modMcVersionFilter || inst.settings['mc_version'] || undefined,
                                    loader: inst.settings['mc_loader'] || undefined,
                                  }),
                                }
                              );
                              onNotify(`Mod personale installata: ${res.installed}`);
                              loadInstalledMods(modsFolder, false);
                            } catch (err: any) {
                              onNotify(`Errore installazione: ${err.message}`);
                            }
                          }}
                        >
                          <Download size={13} /> Installa in /{modsFolder}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Autonomous Installed Mods Folder Manager */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Package size={18} color="var(--accent)" />
                <span className="card-title">
                  Cartella Mod Installate (/{modsFolder}) — {installedMods.length} file
                </span>
                <div className="pill-group">
                  <button
                    type="button"
                    className={`pill-btn ${modsFolder === 'mods' ? 'active' : ''}`}
                    onClick={() => setModsFolder('mods')}
                  >
                    /mods
                  </button>
                  <button
                    type="button"
                    className={`pill-btn ${modsFolder === 'plugins' ? 'active' : ''}`}
                    onClick={() => setModsFolder('plugins')}
                  >
                    /plugins
                  </button>
                </div>
                <span
                  style={{
                    fontSize: 11.5,
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--arc-cyan)',
                    padding: '2px 8px',
                    borderRadius: 6,
                    background: 'rgba(56, 189, 248, 0.1)',
                    border: '1px solid rgba(56, 189, 248, 0.28)',
                  }}
                >
                  Target Server: {(inst.settings['mc_loader'] || 'paper').toUpperCase()} • MC{' '}
                  {modMcVersionFilter || inst.settings['mc_version'] || 'latest'} (No Snapshot)
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={modsScanning}
                  onClick={() => loadInstalledMods(modsFolder, true)}
                >
                  <RotateCw size={14} />{' '}
                  {modsScanning
                    ? 'Verifica Modrinth (SHA-1)...'
                    : 'Controlla Aggiornamenti Stabili'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={modsUpdating || modsScanning}
                  onClick={async () => {
                    setModsUpdating(true);
                    try {
                      const res = await api<{ updated_count: number; updated_files: string[] }>(
                        `/api/instances/${instanceId}/mods/update`,
                        {
                          method: 'POST',
                          body: JSON.stringify({ folder: modsFolder, update_all: true }),
                        }
                      );
                      onNotify(
                        res.updated_count > 0
                          ? `Auto-Update completato: aggiornate ${res.updated_count} mod per MC ${inst.settings['mc_version'] || 'stabile'}!`
                          : 'Nessun aggiornamento stabile da applicare per la versione MC del server.'
                      );
                      await loadInstalledMods(modsFolder, true);
                    } catch (err: any) {
                      onNotify(`Errore auto-update: ${err.message}`);
                    } finally {
                      setModsUpdating(false);
                    }
                  }}
                >
                  <Download size={14} />{' '}
                  {modsUpdating ? 'Aggiornamento...' : 'Auto-Aggiorna Tutte le Mod'}
                </button>
              </div>
            </div>

            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
              GOLDSMP legge automaticamente la cartella <code>/{modsFolder}</code>, verifica gli hash{' '}
              <strong>SHA-1 su Modrinth</strong> e seleziona <strong>solo l&apos;ultima versione stabile compatibile con la versione Minecraft ({inst.settings['mc_version'] || 'stabile'}) e il loader ({inst.settings['mc_loader'] || 'paper'}) del server</strong>, ignorando le build per snapshot!
            </p>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>File Mod</th>
                    <th>Dimensione</th>
                    <th>Stato</th>
                    <th>Versione Modrinth (Filtro MC Server)</th>
                    <th style={{ textAlign: 'right' }}>Azioni</th>
                  </tr>
                </thead>
                <tbody>
                  {installedMods.map((m) => (
                    <tr key={m.filename}>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, fontWeight: 600 }}>
                        {m.filename}
                      </td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        {formatBytes(m.size_bytes)}
                      </td>
                      <td>
                        <span
                          className={`status-badge ${
                            m.enabled ? 'status-running' : 'status-stopped'
                          }`}
                        >
                          <span className="status-dot" />
                          {m.enabled ? 'Attiva' : 'Disattiva'}
                        </span>
                      </td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        {m.update_available ? (
                          <span style={{ color: 'var(--accent-hover)', fontWeight: 700 }}>
                            {m.current_version} → {m.latest_version} (Update!)
                          </span>
                        ) : m.current_version ? (
                          <span style={{ color: 'var(--success)' }}>
                            v{m.current_version} (Aggiornata)
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>
                            Mod personale o premi &quot;Controlla Aggiornamenti&quot;
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {m.update_available && m.latest_url && m.latest_filename && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              try {
                                await api(`/api/instances/${instanceId}/mods/update`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    folder: modsFolder,
                                    filename: m.filename,
                                    download_url: m.latest_url,
                                    new_filename: m.latest_filename,
                                    update_all: false,
                                  }),
                                });
                                onNotify(`Aggiornata: ${m.latest_filename}`);
                                loadInstalledMods(modsFolder, true);
                              } catch (err: any) {
                                onNotify(err.message);
                              }
                            }}
                          >
                            <Download size={12} /> Aggiorna
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            await api(`/api/instances/${instanceId}/mods/toggle`, {
                              method: 'POST',
                              body: JSON.stringify({ folder: modsFolder, filename: m.filename }),
                            });
                            loadInstalledMods(modsFolder, false);
                          }}
                        >
                          {m.enabled ? 'Disattiva' : 'Attiva'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={async () => {
                            if (!confirm(`Eliminare ${m.filename}?`)) return;
                            await api(
                              `/api/instances/${instanceId}/mods/installed?folder=${encodeURIComponent(modsFolder)}&filename=${encodeURIComponent(m.filename)}`,
                              { method: 'DELETE' }
                            );
                            loadInstalledMods(modsFolder, false);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {installedMods.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        Nessuna mod trovata in <code>/{modsFolder}</code>. Installane una da Modrinth qui sotto, usa il pulsante &quot;Carica File Mod Personale&quot; o accedi al tuo account Modrinth!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Modrinth 1-Click Store with Minecraft Version Filter */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <span className="card-title">
                Store Mod & Plugin (Modrinth 1-Click — Filtrato per Versione MC)
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select value={modType} onChange={(e) => setModType(e.target.value)}>
                  <option value="mod">Mod (Fabric/Forge/NeoForge)</option>
                  <option value="plugin">Plugin (Paper/Spigot/Purpur)</option>
                  <option value="datapack">Datapack</option>
                </select>
                <input
                  style={{ width: 135 }}
                  placeholder="Versione MC (es. 26.3, 1.21.4)"
                  title="Filtra le mod compatibili con la versione Minecraft del tuo server (evita snapshot)"
                  value={modMcVersionFilter}
                  onChange={(e) => setModMcVersionFilter(e.target.value)}
                />
                <input
                  placeholder="Cerca su Modrinth (es. Lithium, Essentials, LuckPerms)..."
                  value={modQuery}
                  onChange={(e) => setModQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && searchMods()}
                  style={{ minWidth: 240 }}
                />
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => searchMods()}
                  disabled={modLoading}
                >
                  <Search size={14} /> {modLoading ? 'Ricerca...' : 'Cerca'}
                </button>
              </div>
            </div>

            <div className="grid-2">
              {modHits.map((m) => (
                <div
                  key={m.project_id}
                  style={{
                    display: 'flex',
                    gap: 12,
                    padding: 12,
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    alignItems: 'center',
                  }}
                >
                  {m.icon_url ? (
                    <img
                      src={m.icon_url}
                      alt={m.title}
                      style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover' }}
                    />
                  ) : (
                    <div className="instance-icon-box">
                      <Package size={18} />
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{m.title}</div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {m.description}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      by {m.author} • {m.downloads.toLocaleString()} download
                    </div>
                  </div>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      try {
                        const targetFolder = modType === 'plugin' ? 'plugins' : 'mods';
                        const res = await api<{ installed: string; folder: string }>(
                          `/api/instances/${instanceId}/mods/install`,
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              project_id: m.project_id,
                              folder: targetFolder,
                              mc_version:
                                modMcVersionFilter || inst.settings['mc_version'] || undefined,
                              loader: inst.settings['mc_loader'] || undefined,
                            }),
                          }
                        );
                        onNotify(`Installato ${res.installed} in ${res.folder}/`);
                        if (targetFolder === modsFolder) {
                          loadInstalledMods(modsFolder, false);
                        }
                      } catch (err: any) {
                        onNotify(`Errore installazione: ${err.message}`);
                      }
                    }}
                  >
                    <Download size={13} /> Installa ({modMcVersionFilter || inst.settings['mc_version'] || 'Stabile'})
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: BACKUPS + GOOGLE DRIVE CLOUD SYNC & RETENTION (MAX X) */}
      {tab === 'backups' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Google Drive Cloud Backup & Retention Card */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Globe size={18} color="var(--arc-cyan)" />
                <span className="card-title">Google Drive Cloud Backup & Retention (Max {gdMaxBackups} per Istanza)</span>
                <span
                  className={`status-badge ${
                    gdrive?.connected ? 'status-running' : 'status-stopped'
                  }`}
                >
                  <span className="status-dot" />
                  {gdrive?.connected
                    ? `Connesso (${gdrive.connected_email || 'Google Drive'})`
                    : 'Non connesso'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <label
                  htmlFor="input-import-oauth-json-instance"
                  className="btn btn-secondary btn-sm"
                  style={{ cursor: 'pointer' }}
                  title="Importa il file client_secret.json / oauth_client.json di Google Cloud e salvalo nelle condizioni di installazione"
                >
                  Importa client_secret.json
                </label>
                <input
                  id="input-import-oauth-json-instance"
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const raw = await f.text();
                      const updated = await api<GDrivePublicStatus>('/api/gdrive/import-json', {
                        method: 'POST',
                        body: JSON.stringify({
                          raw_json: raw,
                          persist_install_file: true,
                        }),
                      });
                      setGdrive(updated);
                      setGdClientId(updated.client_id || '');
                      setGdRedirectUri(updated.redirect_uri || gdRedirectUri);
                      onNotify('Client OAuth importato e salvato nelle condizioni di installazione!');
                    } catch (err: any) {
                      onNotify(`Errore importazione JSON OAuth: ${err.message}`);
                    }
                  }}
                />
                <button
                  id="btn-save-gdrive-config"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    try {
                      const updated = await api<GDrivePublicStatus>('/api/gdrive/config', {
                        method: 'PUT',
                        body: JSON.stringify({
                          enabled: gdEnabled,
                          client_id: gdClientId,
                          client_secret: gdClientSecret || undefined,
                          redirect_uri: gdRedirectUri,
                          server_folder_name: gdServerFolder,
                          max_backups_per_instance: Number(gdMaxBackups) || 5,
                        }),
                      });
                      setGdrive(updated);
                      setGdClientSecret('');
                      onNotify('Configurazione Google Drive & Retention salvata!');
                    } catch (err: any) {
                      onNotify(err.message);
                    }
                  }}
                >
                  <Save size={14} /> Salva Configurazione
                </button>

                <button
                  id="btn-open-gdrive-direct-login"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    try {
                      await api('/api/gdrive/config', {
                        method: 'PUT',
                        body: JSON.stringify({
                          enabled: gdEnabled,
                          client_id: gdClientId,
                          client_secret: gdClientSecret || undefined,
                          redirect_uri: gdRedirectUri,
                          server_folder_name: gdServerFolder,
                          max_backups_per_instance: Number(gdMaxBackups) || 5,
                        }),
                      });
                    } catch {}
                    const popup = window.open(
                      '/api/gdrive/login',
                      'goldsmp_gdrive_login',
                      'width=680,height=760'
                    );
                    const timer = setInterval(async () => {
                      if (!popup || popup.closed) {
                        clearInterval(timer);
                        loadBackups();
                      }
                    }, 1200);
                  }}
                >
                  <KeyRound size={14} /> Login Diretto Google Drive (Pagina Opzioni Accesso)
                </button>

                {gdrive?.connected ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      const updated = await api<GDrivePublicStatus>('/api/gdrive/disconnect', {
                        method: 'POST',
                      });
                      setGdrive(updated);
                      onNotify('Google Drive disconnesso');
                    }}
                  >
                    Disconnetti Drive
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      try {
                        await api('/api/gdrive/config', {
                          method: 'PUT',
                          body: JSON.stringify({
                            enabled: gdEnabled,
                            client_id: gdClientId,
                            client_secret: gdClientSecret || undefined,
                            redirect_uri: gdRedirectUri,
                            server_folder_name: gdServerFolder,
                            max_backups_per_instance: Number(gdMaxBackups) || 5,
                          }),
                        });
                        const res = await api<{ url: string }>('/api/gdrive/auth-url');
                        const popup = window.open(
                          res.url,
                          'goldsmp_gdrive_oauth',
                          'width=680,height=760'
                        );
                        const timer = setInterval(() => {
                          if (!popup || popup.closed) {
                            clearInterval(timer);
                            loadBackups();
                          }
                        }, 1200);
                      } catch (err: any) {
                        onNotify(err.message);
                      }
                    }}
                  >
                    <Globe size={14} /> Connetti OAuth2 Rapido
                  </button>
                )}
              </div>
            </div>

            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 12 }}>
              I backup vengono salvati compressi in{' '}
              <code style={{ color: 'var(--accent-hover)' }}>
                {gdServerFolder || 'GOLDSMP-Server'}/{inst.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_backup/
              </code>{' '}
              su Google Drive e in locale. Al superamento di <strong>{gdMaxBackups}</strong> backup per istanza,
              il più vecchio viene <strong>eliminato automaticamente</strong> sia su disco che su Google Drive.
            </p>

            <div className="api-links-bar">
              <span className="api-links-label">Richiedi API Google Drive:</span>
              <a
                href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
                target="_blank"
                rel="noopener noreferrer"
                className="api-link-chip"
              >
                1. Abilita Drive API <ExternalLink size={12} />
              </a>
              <a
                href="https://console.cloud.google.com/apis/credentials/consent"
                target="_blank"
                rel="noopener noreferrer"
                className="api-link-chip"
              >
                2. Consenso OAuth <ExternalLink size={12} />
              </a>
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                className="api-link-chip"
              >
                3. Crea Client ID / Secret <ExternalLink size={12} />
              </a>
              <a
                href="https://developers.google.com/oauthplayground/?scope=https://www.googleapis.com/auth/drive.file"
                target="_blank"
                rel="noopener noreferrer"
                className="api-link-chip"
              >
                OAuth Playground (Token) <ExternalLink size={12} />
              </a>
            </div>

            <div className="grid-3" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Cartella Root Server su Drive (&lt;nome-server&gt;)</label>
                <input
                  value={gdServerFolder}
                  onChange={(e) => setGdServerFolder(e.target.value)}
                  placeholder="GOLDSMP-Server"
                />
              </div>
              <div className="field">
                <label>Max Backup da Mantenere per Istanza (X)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={gdMaxBackups}
                  onChange={(e) => setGdMaxBackups(Number(e.target.value))}
                />
              </div>
              <div className="field" style={{ justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={gdEnabled}
                    onChange={(e) => setGdEnabled(e.target.checked)}
                  />
                  Carica automaticamente su Google Drive ad ogni backup
                </label>
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Google OAuth2 Client ID</label>
                <input
                  value={gdClientId}
                  onChange={(e) => setGdClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                />
              </div>
              <div className="field">
                <label>
                  Google OAuth2 Client Secret {gdrive?.has_client_secret ? '(già salvato)' : ''}
                </label>
                <input
                  type="password"
                  value={gdClientSecret}
                  onChange={(e) => setGdClientSecret(e.target.value)}
                  placeholder={gdrive?.has_client_secret ? '•••••••• (lascia vuoto per mantenere)' : 'GOCSPX-...'}
                />
              </div>
              <div className="field">
                <label>OAuth2 Redirect URI</label>
                <input
                  value={gdRedirectUri}
                  onChange={(e) => setGdRedirectUri(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Local + Cloud Backup List */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <span className="card-title">
                Archivi Backup Istanza (.tar.gz) — Retention attiva: max {gdMaxBackups}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  placeholder="Nome backup (opzionale)..."
                  value={backupName}
                  onChange={(e) => setBackupName(e.target.value)}
                />
                <button
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    try {
                      await api(`/api/instances/${instanceId}/backups`, {
                        method: 'POST',
                        body: JSON.stringify({ name: backupName, notes: 'Backup manuale' }),
                      });
                      setBackupName('');
                      onNotify(
                        gdrive?.connected && gdEnabled
                          ? `Backup creato, sincronizzato su Google Drive e retention (max ${gdMaxBackups}) applicata!`
                          : `Backup creato e retention locale (max ${gdMaxBackups}) applicata!`
                      );
                      loadBackups();
                    } catch (err: any) {
                      onNotify(err.message);
                    }
                  }}
                >
                  <Archive size={14} /> Crea Backup Ora
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Archivio</th>
                    <th>Dimensione</th>
                    <th>Creato il</th>
                    <th style={{ textAlign: 'right' }}>Azioni</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((b) => (
                    <tr key={b.id}>
                      <td style={{ fontWeight: 500 }}>{b.name}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{b.filename}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        {formatBytes(b.size_bytes)}
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {new Date(b.created_at).toLocaleString()}
                      </td>
                      <td style={{ textAlign: 'right', display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {gdrive?.connected && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={async () => {
                              try {
                                const res = await api<{ remote_path: string }>(
                                  `/api/instances/${instanceId}/backups/${b.id}/upload-gdrive`,
                                  { method: 'POST' }
                                );
                                onNotify(`Caricato su Drive: ${res.remote_path}`);
                              } catch (err: any) {
                                onNotify(err.message);
                              }
                            }}
                          >
                            <Globe size={12} /> Carica su Drive
                          </button>
                        )}
                        <button
                          className="btn btn-warning btn-sm"
                          onClick={async () => {
                            if (!confirm(`Ripristinare ${b.name}? I file correnti verranno sovrascritti.`))
                              return;
                            await api(`/api/instances/${instanceId}/backups/${b.id}/restore`, {
                              method: 'POST',
                            });
                            onNotify('Backup ripristinato');
                          }}
                        >
                          Ripristina
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={async () => {
                            await api(`/api/instances/${instanceId}/backups/${b.id}`, {
                              method: 'DELETE',
                            });
                            loadBackups();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {backups.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        Nessun backup presente per questa istanza.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: INSTANCE SCHEDULER */}
      {tab === 'scheduler' && (
        <div className="card">
          <div className="card-header">
            <span className="card-title">Automazioni & Task Programmati</span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            <input
              placeholder="Nome task (es. Backup Notturno)"
              value={taskName}
              onChange={(e) => setTaskName(e.target.value)}
            />
            <select value={taskAction} onChange={(e) => setTaskAction(e.target.value as any)}>
              <option value="backup">Crea Backup</option>
              <option value="restart">Riavvia Server</option>
              <option value="command">Invia Comando Console</option>
            </select>
            <input
              type="number"
              style={{ width: 130 }}
              value={taskInterval}
              onChange={(e) => setTaskInterval(Number(e.target.value))}
              title="Intervallo in secondi"
            />
            {taskAction === 'command' && (
              <input
                placeholder="Comando (es. say Salvataggio...)"
                value={taskPayload}
                onChange={(e) => setTaskPayload(e.target.value)}
              />
            )}
            <button
              className="btn btn-primary btn-sm"
              onClick={async () => {
                if (!taskName.trim()) return;
                await api('/api/tasks', {
                  method: 'POST',
                  body: JSON.stringify({
                    instance_id: instanceId,
                    name: taskName,
                    trigger_type: 'interval',
                    interval_secs: Number(taskInterval),
                    action_type: taskAction,
                    action_payload: taskPayload,
                  }),
                });
                setTaskName('');
                setTaskPayload('');
                onNotify('Task schedulato creato');
                loadTasks();
              }}
            >
              Aggiungi Task
            </button>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Azione</th>
                  <th>Intervallo</th>
                  <th>Esecuzioni</th>
                  <th style={{ textAlign: 'right' }}>Azioni</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td style={{ fontWeight: 500 }}>{t.name}</td>
                    <td>{t.action_type} {t.action_payload && `(${t.action_payload})`}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                      Ogni {formatDuration(t.interval_secs || 0)}
                    </td>
                    <td>{t.run_count}</td>
                    <td style={{ textAlign: 'right', display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={async () => {
                          await api(`/api/tasks/${t.id}/run`, { method: 'POST' });
                          onNotify('Task eseguito');
                          loadTasks();
                        }}
                      >
                        Esegui Ora
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          await api(`/api/tasks/${t.id}`, { method: 'DELETE' });
                          loadTasks();
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* TRIPLE CONFIRMATION DELETE MODAL */}
      {deleteModalOpen && (
        <div className="modal-backdrop" onClick={() => !deleting && setDeleteModalOpen(false)}>
          <div
            className="modal"
            style={{ maxWidth: 520, borderColor: 'rgba(239, 68, 68, 0.45)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertTriangle size={20} color="var(--danger)" />
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--danger)' }}>
                    Eliminazione Istanza — Conferma {deleteStep} di 3
                  </h2>
                  <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Istanza: <strong>{inst.name}</strong> ({inst.template_id})
                  </p>
                </div>
              </div>
              <button
                className="btn btn-secondary btn-sm"
                disabled={deleting}
                onClick={() => setDeleteModalOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="modal-body">
              {/* Step progress bar */}
              <div style={{ display: 'flex', gap: 6 }}>
                {[1, 2, 3].map((step) => (
                  <div
                    key={step}
                    style={{
                      flex: 1,
                      height: 4,
                      borderRadius: 99,
                      background: step <= deleteStep ? 'var(--danger)' : 'var(--bg-input)',
                    }}
                  />
                ))}
              </div>

              {deleteStep === 1 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p style={{ fontSize: 13.5 }}>
                    Stai per avviare la procedura di eliminazione dell&apos;istanza{' '}
                    <strong>{inst.name}</strong>.
                  </p>
                  <div
                    style={{
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 12,
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div>Template: {inst.template_id}</div>
                    <div>Porta: {inst.port}</div>
                    <div>Stato attuale: {inst.status}</div>
                    <div>Directory: {inst.work_dir}</div>
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Se il processo è attivo, verrà terminato immediatamente prima della rimozione.
                  </p>
                </div>
              )}

              {deleteStep === 2 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div
                    style={{
                      background: 'var(--danger-soft)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 12,
                      fontSize: 13,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <strong>Attenzione:</strong> questa operazione rimuoverà definitivamente
                    l&apos;istanza e le sue configurazioni dal pannello GOLDSMP.
                  </div>

                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={deleteAckChecked}
                      onChange={(e) => setDeleteAckChecked(e.target.checked)}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      Confermo di aver capito che l&apos;eliminazione di <strong>{inst.name}</strong> è
                      irreversibile.
                    </span>
                  </label>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      fontSize: 13,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={deleteFilesChecked}
                      onChange={(e) => setDeleteFilesChecked(e.target.checked)}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      Elimina anche tutti i file e i salvataggi nella cartella su disco (
                      <code>{inst.work_dir}</code>).
                    </span>
                  </label>
                </div>
              )}

              {deleteStep === 3 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p style={{ fontSize: 13.5 }}>
                    Ultima verifica di sicurezza: scrivi esattamente{' '}
                    <strong style={{ color: 'var(--danger)', fontFamily: 'var(--font-mono)' }}>
                      CONFERMA
                    </strong>{' '}
                    nel campo qui sotto per eliminare definitivamente <strong>{inst.name}</strong>.
                  </p>
                  <div className="field">
                    <label>Digita CONFERMA (tutto maiuscolo)</label>
                    <input
                      autoFocus
                      placeholder="CONFERMA"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.06em' }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={deleting}
                onClick={() => setDeleteModalOpen(false)}
              >
                Annulla
              </button>

              {deleteStep === 1 && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setDeleteStep(2)}
                >
                  Conferma Passo 1/3
                </button>
              )}

              {deleteStep === 2 && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={!deleteAckChecked}
                  onClick={() => setDeleteStep(3)}
                >
                  Conferma Passo 2/3
                </button>
              )}

              {deleteStep === 3 && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={deleteConfirmText.trim() !== 'CONFERMA' || deleting}
                  onClick={executeFinalDelete}
                >
                  <Trash2 size={14} />{' '}
                  {deleting ? 'Eliminazione...' : 'Elimina Definitivamente (3/3)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
