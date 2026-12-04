import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { IssuedLicense, LicenseStatus, NodeOverview, NodeSelfConfig } from '../types';
import {
  CheckCircle2,
  Copy,
  Cpu,
  KeyRound,
  LogOut,
  Network,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Server,
  ShieldCheck,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';

// --- LICENSE ACTIVATION GATE (shown when no valid device-bound license is active) ---
export const LicenseActivationGate: React.FC<{
  license: LicenseStatus;
  onActivated: (next: LicenseStatus) => void;
  onLogout: () => void;
  onNotify: (m: string) => void;
}> = ({ license, onActivated, onLogout, onNotify }) => {
  const [keyInput, setKeyInput] = useState('');
  const [offlineToken, setOfflineToken] = useState('');
  const [offlineMode, setOfflineMode] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState('');
  const [showProducer, setShowProducer] = useState(false);
  const [genTier, setGenTier] = useState<'basic' | 'full' | 'node'>('full');
  const [genNote, setGenNote] = useState('');
  const [generatedKey, setGeneratedKey] = useState('');

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    setError('');
    setActivating(true);
    try {
      const next = await api<LicenseStatus>('/api/license/activate', {
        method: 'POST',
        body: JSON.stringify({ key: keyInput.trim() }),
      });
      onNotify(`Licenza ${next.tier.toUpperCase()} attivata con successo!`);
      onActivated(next);
    } catch (err: any) {
      setError(err.message || 'Errore attivazione licenza');
    } finally {
      setActivating(false);
    }
  };

  const handleImportOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlineToken.trim()) return;
    setError('');
    setActivating(true);
    try {
      const next = await api<LicenseStatus>('/api/license/import', {
        method: 'POST',
        body: JSON.stringify({ token: offlineToken.trim() }),
      });
      onNotify(`Licenza offline ${next.tier.toUpperCase()} importata con successo!`);
      onActivated(next);
    } catch (err: any) {
      setError(err.message || 'Errore importazione licenza offline');
    } finally {
      setActivating(false);
    }
  };

  const handleProducerMint = async () => {
    try {
      const issued = await api<IssuedLicense>('/api/producer/keys', {
        method: 'POST',
        body: JSON.stringify({ tier: genTier, note: genNote || 'Generata da Producer Studio' }),
      });
      setGeneratedKey(issued.key);
      setKeyInput(issued.key);
      onNotify(`Chiave ${issued.tier.toUpperCase()} generata e pronta per l'attivazione!`);
    } catch (err: any) {
      setError(err.message || 'Errore generazione chiave');
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background:
          'radial-gradient(circle at 50% 0%, rgba(245, 185, 50, 0.12), transparent 58%), var(--bg-app)',
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: 620, padding: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="brand-mark" style={{ width: 42, height: 42 }}>
              <KeyRound size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: 20, fontWeight: 700, color: '#fff6dc' }}>
                Attivazione Licenza GOLDSMP
              </h1>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Chiave monouso legata al dispositivo • Upgrade componenti PC supportato
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout} title="Esci">
            <LogOut size={14} />
          </button>
        </div>

        {license.reason && (
          <div
            style={{
              background: 'var(--warning-soft)',
              border: '1px solid rgba(245, 185, 50, 0.35)',
              color: 'var(--accent-hover)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              fontSize: 12.5,
              marginBottom: 14,
            }}
          >
            {license.reason}
          </div>
        )}

        <div className="grid-3" style={{ marginBottom: 16 }}>
          <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--arc-cyan)' }}>Tier BASIC</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
              Fino a <strong>4 istanze</strong> server • Attivazione singola su 1 dispositivo.
            </div>
          </div>
          <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-input)', border: '1px solid rgba(245, 185, 50, 0.35)' }}>
            <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--accent)' }}>Tier FULL</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
              <strong>Istanze illimitate</strong> + Gestione <strong>Multi-Nodo</strong> (Controller + Agent).
            </div>
          </div>
          <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-input)', border: '1px solid rgba(92, 210, 255, 0.35)' }}>
            <div style={{ fontWeight: 700, fontSize: 13.5, color: '#8ae2ff' }}>Tier NODE</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
              Solo <strong>Nodo Agent</strong>: richiede connessione a un server <strong>FULL</strong> attivo, altrimenti senza funzionalità.
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 14, fontSize: 12, color: 'var(--text-secondary)' }}>
          ID Dispositivo (ancorato al sistema operativo — cambiare CPU/RAM/GPU non blocca la licenza):{' '}
          <code style={{ color: 'var(--accent-hover)' }}>{license.device_id}</code>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className={`btn btn-sm ${!offlineMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => { setOfflineMode(false); setError(''); }}
            style={{ flex: 1 }}
          >
            Attivazione Online (1a volta)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${offlineMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => { setOfflineMode(true); setError(''); }}
            style={{ flex: 1 }}
          >
            Importa Licenza Offline (.lic)
          </button>
        </div>

        {!offlineMode ? (
          <form onSubmit={handleActivate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="field">
              <label htmlFor="input-license-key">Chiave di Licenza (monouso)</label>
              <input
                id="input-license-key"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="GSMP-FULL-XXXXXXXX-XXXXXXXX-XXXXXXXX"
                style={{ fontFamily: 'var(--font-mono)' }}
                required
              />
            </div>

            {error && (
              <div style={{ background: 'var(--danger-soft)', color: 'var(--danger)', padding: '9px 12px', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}>
                {error}
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={activating} style={{ width: '100%' }}>
              <ShieldCheck size={16} />
              {activating ? 'Attivazione in corso...' : 'Attiva Licenza su Questo Dispositivo'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleImportOffline} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="field">
              <label htmlFor="input-offline-lic">Token Offline (GSMP1...) o contenuto di license.lic</label>
              <textarea
                id="input-offline-lic"
                rows={4}
                value={offlineToken}
                onChange={(e) => setOfflineToken(e.target.value)}
                placeholder="GSMP1.eyJ2ZXJzaW9uIjoxLC..."
                style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
                required
              />
            </div>

            {error && (
              <div style={{ background: 'var(--danger-soft)', color: 'var(--danger)', padding: '9px 12px', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}>
                {error}
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={activating} style={{ width: '100%' }}>
              <ShieldCheck size={16} />
              {activating ? 'Verifica firma Ed25519...' : 'Verifica & Attiva Licenza Offline'}
            </button>
          </form>
        )}

        {license.producer_enabled && (
          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowProducer((v) => !v)}
              style={{ width: '100%' }}
            >
              <Zap size={14} color="var(--accent)" />
              {showProducer ? 'Nascondi Producer Key Studio' : 'Produttore: Genera Nuova Chiave'}
            </button>
            {showProducer && (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select value={genTier} onChange={(e) => setGenTier(e.target.value as 'basic' | 'full' | 'node')}>
                    <option value="basic">BASIC (Max 4 Istanze)</option>
                    <option value="full">FULL (Illimitate + Multi-Nodo)</option>
                    <option value="node">NODE (Solo Nodo per Server FULL)</option>
                  </select>
                  <input
                    style={{ flex: 1, minWidth: 160 }}
                    placeholder="Nota cliente (opzionale)"
                    value={genNote}
                    onChange={(e) => setGenNote(e.target.value)}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleProducerMint}>
                    Genera Chiave
                  </button>
                </div>
                {generatedKey && (
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--success)' }}>
                    Chiave creata: {generatedKey}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// --- LICENSE & PRODUCER KEY STUDIO PAGE ---
export const LicenseAndProducerPage: React.FC<{
  license: LicenseStatus | null;
  onLicenseUpdated: (next: LicenseStatus) => void;
  onNotify: (m: string) => void;
}> = ({ license, onLicenseUpdated, onNotify }) => {
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [issuedKeys, setIssuedKeys] = useState<IssuedLicense[]>([]);
  const [genTier, setGenTier] = useState<'basic' | 'full' | 'node'>('full');
  const [genNote, setGenNote] = useState('');
  const [genDeviceId, setGenDeviceId] = useState('');

  const loadProducerKeys = async () => {
    if (!license?.producer_enabled) return;
    try {
      setIssuedKeys(await api<IssuedLicense[]>('/api/producer/keys'));
    } catch {}
  };

  useEffect(() => {
    loadProducerKeys();
  }, [license?.producer_enabled]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    setBusy(true);
    try {
      const next = await api<LicenseStatus>('/api/license/activate', {
        method: 'POST',
        body: JSON.stringify({ key: keyInput.trim() }),
      });
      setKeyInput('');
      onLicenseUpdated(next);
      onNotify(`Licenza ${next.tier.toUpperCase()} attivata!`);
      loadProducerKeys();
    } catch (err: any) {
      onNotify(`Errore: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Licenza Dispositivo &amp; Producer Studio</h1>
          <p>
            Gestione chiave monouso legata al dispositivo ({license?.device_id || '...'}).
          </p>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Stato Licenza Attuale</span>
          <span className={`status-badge ${license?.active ? 'status-running' : 'status-stopped'}`}>
            <span className="status-dot" />
            {license?.active ? `${license.tier.toUpperCase()} ATTIVA` : 'NON ATTIVA'}
          </span>
        </div>

        <div className="grid-4" style={{ marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Piano / Tier</div>
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--accent)' }}>
              {license?.tier === 'full'
                ? 'FULL (Illimitato)'
                : license?.tier === 'basic'
                ? 'BASIC (Max 4 Istanze)'
                : license?.tier === 'node'
                ? `NODE (${license.node_connected ? `Collegato a ${license.connected_controller || 'FULL'}` : 'In attesa di Server FULL'})`
                : 'Nessuno'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Chiave Attivata</div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13 }}>{license?.key_masked || '--'}</div>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>ID Dispositivo (OS Anchor)</div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{license?.device_id || '--'}</div>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Data Attivazione</div>
            <div style={{ fontSize: 12.5 }}>{license?.activated_at ? new Date(license.activated_at).toLocaleString() : '--'}</div>
          </div>
        </div>

        <form onSubmit={handleActivate} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            style={{ flex: 1, minWidth: 240, fontFamily: 'var(--font-mono)' }}
            placeholder="Inserisci nuova chiave (es. per upgrade da BASIC/NODE a FULL)..."
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !keyInput.trim()}>
            <KeyRound size={15} /> {busy ? 'Attivazione...' : 'Attiva / Aggiorna Chiave'}
          </button>
        </form>
      </div>

      {license?.producer_enabled && (
        <div className="card">
          <div className="card-header">
            <span className="card-title">Producer Key Studio — Genera &amp; Gestisci Chiavi</span>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            <select value={genTier} onChange={(e) => setGenTier(e.target.value as 'basic' | 'full' | 'node')}>
              <option value="basic">BASIC (Max 4 Istanze)</option>
              <option value="full">FULL (Istanze Infinite + Multi-Nodo)</option>
              <option value="node">NODE (Solo Nodo per Server FULL)</option>
            </select>
            <input
              style={{ flex: '1 1 180px', minWidth: 160, fontFamily: 'var(--font-mono)' }}
              placeholder="ID Dispositivo cliente (opzionale, blocco offline)"
              value={genDeviceId}
              onChange={(e) => setGenDeviceId(e.target.value)}
            />
            <input
              style={{ flex: '1 1 180px', minWidth: 160 }}
              placeholder="Nota cliente / ordine (es. Mario Rossi)"
              value={genNote}
              onChange={(e) => setGenNote(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  const res = await api<IssuedLicense>('/api/producer/keys', {
                    method: 'POST',
                    body: JSON.stringify({
                      tier: genTier,
                      note: genNote,
                      target_device_id: genDeviceId.trim() || undefined,
                    }),
                  });
                  setGenNote('');
                  setGenDeviceId('');
                  onNotify(`Chiave ${res.tier.toUpperCase()} creata!`);
                  loadProducerKeys();
                } catch (err: any) {
                  onNotify(err.message);
                }
              }}
            >
              <Plus size={15} /> Genera Chiave Monouso
            </button>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Chiave</th>
                  <th>Tier</th>
                  <th>Stato</th>
                  <th>Dispositivo Legato</th>
                  <th>Nota</th>
                  <th>Azioni</th>
                </tr>
              </thead>
              <tbody>
                {issuedKeys.map((k) => (
                  <tr key={k.key}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{k.key}</td>
                    <td>
                      <span className="status-badge status-starting">{k.tier.toUpperCase()}</span>
                    </td>
                    <td>
                      {k.revoked ? (
                        <span style={{ color: 'var(--danger)' }}>Revocata</span>
                      ) : k.bound_device_id ? (
                        <span style={{ color: 'var(--success)' }}>Attivata (1/1)</span>
                      ) : (
                        <span style={{ color: 'var(--arc-cyan)' }}>Disponibile</span>
                      )}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                      {k.bound_device_id || '—'}
                    </td>
                    <td>{k.note || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            navigator.clipboard?.writeText(k.key);
                            onNotify('Chiave copiata!');
                          }}
                        >
                          <Copy size={12} />
                        </button>
                        {!k.revoked && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={async () => {
                              await api('/api/producer/keys/revoke', {
                                method: 'POST',
                                body: JSON.stringify({ key: k.key }),
                              });
                              onNotify('Chiave revocata');
                              loadProducerKeys();
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// --- MULTI-NODE CONTROLLER + AGENT PAGE (AMP ADS STYLE) ---
export const NodesPage: React.FC<{
  license: LicenseStatus | null;
  onNotify: (m: string) => void;
}> = ({ license, onNotify }) => {
  const [nodes, setNodes] = useState<NodeOverview[]>([]);
  const [selfCfg, setSelfCfg] = useState<NodeSelfConfig | null>(null);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newToken, setNewToken] = useState('');
  const [pairing, setPairing] = useState(false);

  const loadAll = async () => {
    try {
      const [list, self] = await Promise.all([
        api<NodeOverview[]>('/api/nodes'),
        api<NodeSelfConfig>('/api/nodes/self').catch(() => null),
      ]);
      setNodes(list);
      if (self) setSelfCfg(self);
    } catch {}
  };

  useEffect(() => {
    loadAll();
    const t = setInterval(loadAll, 6000);
    return () => clearInterval(t);
  }, []);

  const saveSelf = async (rotateToken = false) => {
    if (!selfCfg) return;
    try {
      const updated = await api<NodeSelfConfig>('/api/nodes/self', {
        method: 'PUT',
        body: JSON.stringify({
          role: selfCfg.role,
          node_name: selfCfg.node_name,
          rotate_token: rotateToken,
        }),
      });
      setSelfCfg(updated);
      onNotify(rotateToken ? 'Pairing Token rigenerato!' : 'Configurazione nodo salvata!');
      loadAll();
    } catch (err: any) {
      onNotify(err.message);
    }
  };

  const handlePairNode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairing(true);
    try {
      await api<NodeOverview>('/api/nodes', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          url: newUrl.trim(),
          pairing_token: newToken.trim(),
        }),
      });
      setNewName('');
      setNewUrl('');
      setNewToken('');
      onNotify('Dispositivo collegato al Controller Principale!');
      loadAll();
    } catch (err: any) {
      onNotify(`Errore pairing: ${err.message}`);
    } finally {
      setPairing(false);
    }
  };

  const handleRemoteAction = async (nodeId: string, instId: string, action: 'start' | 'stop' | 'restart') => {
    try {
      await api(`/api/nodes/${nodeId}/instances/${instId}/${action}`, { method: 'POST' });
      onNotify(`Comando ${action} inviato al nodo`);
      loadAll();
    } catch (err: any) {
      onNotify(err.message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Nodi Multi-Dispositivo (Controller + Agent)</h1>
          <p>
            Collega più server/PC GOLDSMP in un unico pannello riconoscendo il Controller Principale.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
          <RefreshCw size={14} /> Aggiorna Nodi
        </button>
      </div>

      {/* Self Node Role & Pairing Token */}
      {selfCfg && (
        <div className="card">
          <div className="card-header">
            <span className="card-title">
              <Network size={16} color="var(--accent)" /> Identità di Questo Dispositivo
            </span>
            <span className={`status-badge ${selfCfg.role === 'controller' ? 'status-running' : 'status-starting'}`}>
              <span className="status-dot" />
              {selfCfg.role === 'controller' ? 'NODO PRINCIPALE (CONTROLLER)' : 'NODO SECONDARIO (AGENT)'}
            </span>
          </div>
          <div className="grid-3">
            <div className="field">
              <label>Nome Nodo</label>
              <input
                value={selfCfg.node_name}
                onChange={(e) => setSelfCfg({ ...selfCfg, node_name: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Ruolo nella Rete</label>
              <select
                value={selfCfg.role}
                onChange={(e) => setSelfCfg({ ...selfCfg, role: e.target.value as 'controller' | 'agent' })}
              >
                <option value="controller">Controller Principale (ADS Master)</option>
                <option value="agent">Agent Secondario (Target Worker)</option>
              </select>
            </div>
            <div className="field">
              <label>Pairing Token (per collegare questo nodo)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input readOnly value={selfCfg.pairing_token} style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }} />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(selfCfg.pairing_token);
                    onNotify('Pairing Token copiato!');
                  }}
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => saveSelf(true)}
                  title="Rigenera Token"
                >
                  <RotateCw size={13} />
                </button>
              </div>
            </div>
          </div>
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => saveSelf(false)}>
              Salva Ruolo Dispositivo
            </button>
          </div>
        </div>
      )}

      {/* Pair Remote Node Form (FULL Tier) */}
      <form onSubmit={handlePairNode} className="card">
        <div className="card-header">
          <span className="card-title">Collega Nuovo Dispositivo Remoto (Agent)</span>
          {license?.tier !== 'full' && (
            <span style={{ fontSize: 12, color: 'var(--warning)' }}>Richiede Licenza FULL</span>
          )}
        </div>
        <div className="grid-4" style={{ alignItems: 'end' }}>
          <div className="field">
            <label>Nome Nodo</label>
            <input
              placeholder="Es. VPS-Game-EU2"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>URL GOLDSMP Remoto</label>
            <input
              placeholder="https://nodo2.esempio.it:8080"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>Pairing Token del Nodo Remoto</label>
            <input
              type="password"
              placeholder="Token copiato dal nodo remoto"
              value={newToken}
              onChange={(e) => setNewToken(e.target.value)}
              required
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={pairing || license?.tier !== 'full'}
          >
            <Plus size={15} /> {pairing ? 'Verifica...' : 'Collega Dispositivo'}
          </button>
        </div>
      </form>

      {/* Nodes Overview + Remote Instances */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {nodes.map((node) => (
          <div key={node.id} className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Server size={17} color={node.is_primary ? 'var(--accent)' : 'var(--arc-cyan)'} />
                <span className="card-title">{node.name}</span>
                {node.is_primary && (
                  <span className="status-badge status-running">
                    <CheckCircle2 size={11} /> PRINCIPALE
                  </span>
                )}
                <span className={`status-badge ${node.online ? 'status-running' : 'status-stopped'}`}>
                  <span className="status-dot" />
                  {node.online ? 'ONLINE' : 'OFFLINE'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                <span><Cpu size={12} style={{ verticalAlign: 'middle' }} /> {node.cpu_usage_percent.toFixed(1)}%</span>
                <span>RAM {node.used_memory_mb}/{node.total_memory_mb} MB</span>
                <span>{node.running_count}/{node.instances_count} attive</span>
                {node.id !== 'local' && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await api(`/api/nodes/${node.id}`, { method: 'DELETE' });
                      onNotify('Nodo scollegato');
                      loadAll();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            {node.error && (
              <div style={{ color: 'var(--danger)', fontSize: 12.5, marginBottom: 10 }}>{node.error}</div>
            )}

            {node.instances.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Nessuna istanza su questo nodo.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {node.instances.map((inst) => {
                  const isRunning = inst.status === 'running' || inst.status === 'starting';
                  return (
                    <div key={inst.id} className="compact-instance-row" style={{ cursor: 'default' }}>
                      <div>
                        <div style={{ fontWeight: 700, color: '#fff6dc' }}>{inst.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                          {inst.template_id} • :{inst.port}
                        </div>
                      </div>
                      <span className={`status-badge status-${inst.status}`}>
                        <span className="status-dot" />
                        {inst.status}
                      </span>
                      <span className="compact-hide-mobile" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        CPU {inst.cpu_percent.toFixed(1)}%
                      </span>
                      <span className="compact-hide-mobile" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        {inst.memory_mb.toFixed(0)} / {inst.max_memory_mb} MB
                      </span>
                      <span className="compact-hide-mobile" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {inst.active_players.length}/{inst.max_players}
                      </span>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {isRunning ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleRemoteAction(node.id, inst.id, 'stop')}
                          >
                            <Square size={12} /> Stop
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => handleRemoteAction(node.id, inst.id, 'start')}
                          >
                            <Play size={12} /> Avvia
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// --- NODE CONNECTION GATE (shown when tier === 'node' and not connected to a FULL controller) ---
export const NodeConnectionGate: React.FC<{
  license: LicenseStatus;
  onLicenseUpdated: (next: LicenseStatus) => void;
  onLogout: () => void;
  onNotify: (m: string) => void;
}> = ({ license, onLicenseUpdated, onLogout, onNotify }) => {
  const [selfCfg, setSelfCfg] = useState<NodeSelfConfig | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSelf = async () => {
    try {
      setSelfCfg(await api<NodeSelfConfig>('/api/nodes/self'));
    } catch {}
  };

  const checkConnection = async () => {
    try {
      const next = await api<LicenseStatus>('/api/license/status');
      onLicenseUpdated(next);
    } catch {}
  };

  useEffect(() => {
    loadSelf();
    const timer = setInterval(checkConnection, 5000);
    return () => clearInterval(timer);
  }, []);

  const rotateToken = async () => {
    if (!selfCfg) return;
    try {
      const updated = await api<NodeSelfConfig>('/api/nodes/self', {
        method: 'PUT',
        body: JSON.stringify({
          role: 'agent',
          node_name: selfCfg.node_name,
          rotate_token: true,
        }),
      });
      setSelfCfg(updated);
      onNotify('Pairing Token rigenerato!');
    } catch (err: any) {
      onNotify(err.message);
    }
  };

  const handleUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    setBusy(true);
    try {
      const next = await api<LicenseStatus>('/api/license/activate', {
        method: 'POST',
        body: JSON.stringify({ key: keyInput.trim() }),
      });
      setKeyInput('');
      onNotify(`Licenza ${next.tier.toUpperCase()} attivata!`);
      onLicenseUpdated(next);
    } catch (err: any) {
      onNotify(`Errore: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background:
          'radial-gradient(circle at 50% 0%, rgba(92, 210, 255, 0.12), transparent 58%), var(--bg-app)',
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: 600, padding: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="brand-mark" style={{ width: 42, height: 42 }}>
              <Network size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: 19, fontWeight: 700, color: '#fff6dc' }}>
                Modalità NODE — Connessione a Server FULL Richiesta
              </h1>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Licenza attiva: <code>{license.key_masked || 'NODE'}</code> • Tutte le funzionalità sono bloccate finché non è collegato a un Controller FULL
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout} title="Esci">
            <LogOut size={14} />
          </button>
        </div>

        <div
          style={{
            background: 'var(--warning-soft)',
            border: '1px solid rgba(245, 185, 50, 0.35)',
            color: 'var(--accent-hover)',
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 12.5,
            marginBottom: 16,
          }}
        >
          Collega questo nodo dal pannello di un server GOLDSMP con licenza <strong>FULL</strong> (sezione <strong>Nodi Multi-Dispositivo</strong>) usando l&apos;URL di questo server e il Pairing Token qui sotto.
        </div>

        {selfCfg && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
            <div className="field">
              <label>Nome Nodo</label>
              <input readOnly value={selfCfg.node_name} />
            </div>
            <div className="field">
              <label>Pairing Token (copialo sul server FULL)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input readOnly value={selfCfg.pairing_token} style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }} />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(selfCfg.pairing_token);
                    onNotify('Pairing Token copiato!');
                  }}
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={rotateToken}
                  title="Rigenera Token"
                >
                  <RotateCw size={13} />
                </button>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
          <button type="button" className="btn btn-primary" onClick={checkConnection} style={{ flex: 1 }}>
            <RefreshCw size={14} /> Verifica Connessione al Server FULL
          </button>
        </div>

        <form onSubmit={handleUpgrade} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
          <input
            style={{ flex: 1, minWidth: 220, fontFamily: 'var(--font-mono)', fontSize: 12.5 }}
            placeholder="Oppure inserisci una chiave BASIC o FULL..."
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !keyInput.trim()}>
            <KeyRound size={14} /> {busy ? 'Attivazione...' : 'Cambia Licenza'}
          </button>
        </form>
      </div>
    </div>
  );
};
