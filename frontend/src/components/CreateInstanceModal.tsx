import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { AppTemplate, Instance } from '../types';
import { getGameArt } from '../utils/gameArtwork';
import { mbToUnitNumber, unitNumberToMb, useRamUnit } from '../utils/ramUnit';
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  Cpu,
  Gamepad2,
  Globe,
  Search,
  Settings,
  Sliders,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';

interface CreateInstanceModalProps {
  templates: AppTemplate[];
  onClose: () => void;
  onCreated: (inst: Instance) => void;
}

export const CreateInstanceModal: React.FC<CreateInstanceModalProps> = ({
  templates,
  onClose,
  onCreated,
}) => {
  const [step, setStep] = useState<'select' | 'configure'>('select');
  const [configTab, setConfigTab] = useState<'basic' | 'advanced'>('basic');

  const [catFilter, setCatFilter] = useState<string>('all');
  const [tplSearch, setTplSearch] = useState<string>('');
  const [selectedTpl, setSelectedTpl] = useState<AppTemplate | null>(templates[0] || null);
  const [name, setName] = useState(templates[0]?.name || '');
  const [port, setPort] = useState<number>(templates[0]?.default_port || 25565);
  const [maxMem, setMaxMem] = useState<number>(4096);
  const [ramUnit, setRamUnit] = useRamUnit();
  const [maxPlayers, setMaxPlayers] = useState<number>(30);
  const [autoStart, setAutoStart] = useState<boolean>(false);
  const [autoRestart, setAutoRestart] = useState<boolean>(true);
  const [executable, setExecutable] = useState<string>(templates[0]?.default_executable || '');
  const [args, setArgs] = useState<string>((templates[0]?.default_args || []).join(' '));
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [activeSettingsCategory, setActiveSettingsCategory] = useState<string>('all');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    const q = tplSearch.trim().toLowerCase();
    return templates.filter((t) => {
      const matchCat = catFilter === 'all' || t.category === catFilter;
      const matchSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [templates, catFilter, tplSearch]);

  const applyTemplateDefaults = (tpl: AppTemplate) => {
    setSelectedTpl(tpl);
    setPort(tpl.default_port);
    setName(tpl.name);
    setExecutable(tpl.default_executable);
    setArgs(tpl.default_args.join(' '));
    const defaults: Record<string, string> = {};
    for (const f of tpl.settings_schema) {
      defaults[f.key] = f.default_value;
    }
    setSettings(defaults);
    setActiveSettingsCategory('all');
  };

  const pickAndContinue = (tpl: AppTemplate) => {
    applyTemplateDefaults(tpl);
    setConfigTab('basic');
    setStep('configure');
  };

  useEffect(() => {
    if (templates.length > 0 && !selectedTpl) {
      applyTemplateDefaults(templates[0]);
    }
  }, [templates]);

  const categories = useMemo(() => {
    if (!selectedTpl) return [];
    const set = new Set<string>();
    for (const s of selectedTpl.settings_schema) {
      if (s.category) set.add(s.category);
    }
    return Array.from(set);
  }, [selectedTpl]);

  const visibleSchema = useMemo(() => {
    if (!selectedTpl) return [];
    if (activeSettingsCategory === 'all') return selectedTpl.settings_schema;
    return selectedTpl.settings_schema.filter((s) => s.category === activeSettingsCategory);
  }, [selectedTpl, activeSettingsCategory]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTpl) return;
    setError('');
    setCreating(true);
    try {
      const created = await api<Instance>('/api/instances', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim() || selectedTpl.name,
          template_id: selectedTpl.id,
          port: Number(port),
          max_memory_mb: Number(maxMem),
          max_players: Number(maxPlayers),
          auto_start: autoStart,
          auto_restart: autoRestart,
          executable: executable.trim() || selectedTpl.default_executable,
          args: args.trim() ? args.trim().split(/\s+/) : [],
          settings,
        }),
      });
      onCreated(created);
    } catch (err: any) {
      setError(err.message || 'Errore creazione istanza');
    } finally {
      setCreating(false);
    }
  };

  const selectedArt = selectedTpl ? getGameArt(selectedTpl.id, selectedTpl.category) : null;

  const renderBgLayer = (art: ReturnType<typeof getGameArt>, active?: boolean) => (
    <>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `url("${art.bgSvgDataUri}")`,
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'right center',
          backgroundSize: '210px auto',
          opacity: active ? 0.85 : 0.55,
          pointerEvents: 'none',
        }}
      />
      {art.bgImageUrl && (
        <img
          src={art.bgImageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'right center',
            opacity: active ? 0.36 : 0.24,
            pointerEvents: 'none',
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: active
            ? 'linear-gradient(105deg, rgba(16, 16, 24, 0.92) 0%, rgba(16, 16, 24, 0.72) 58%, rgba(16, 16, 24, 0.35) 100%)'
            : 'linear-gradient(105deg, rgba(14, 14, 21, 0.94) 0%, rgba(14, 14, 21, 0.80) 58%, rgba(14, 14, 21, 0.45) 100%)',
          pointerEvents: 'none',
        }}
      />
    </>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{
          maxWidth: 1020,
          width: '96%',
          maxHeight: '92dvh',
          border: '1px solid var(--border-strong)',
          boxShadow: 'var(--shadow-elevated)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean 2-Step Header */}
        <div
          className="modal-header"
          style={{
            background: 'linear-gradient(90deg, rgba(245, 185, 50, 0.1) 0%, transparent 80%)',
            padding: '16px 22px',
            flexWrap: 'wrap',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="brand-mark" style={{ width: 38, height: 38 }}>
              <Sparkles size={18} />
            </div>
            <div>
              <h2
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 20,
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  color: '#fff6dc',
                }}
              >
                {step === 'select'
                  ? '1. Scegli il Tipo di Server'
                  : `2. Configura — ${selectedTpl?.name || ''}`}
              </h2>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {step === 'select'
                  ? 'Seleziona il gioco o servizio da ospitare per passare alle impostazioni.'
                  : 'Personalizza i parametri principali oppure apri la scheda Avanzate.'}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="pill-group" style={{ padding: 3 }}>
              <button
                type="button"
                className={`pill-btn ${step === 'select' ? 'active' : ''}`}
                onClick={() => setStep('select')}
              >
                1. Tipo Server
              </button>
              <button
                type="button"
                className={`pill-btn ${step === 'configure' ? 'active' : ''}`}
                disabled={!selectedTpl}
                onClick={() => setStep('configure')}
              >
                2. Impostazioni
              </button>
            </div>
            <button id="btn-close-create-modal" type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* STEP 1: SELECT SERVER TYPE */}
        {step === 'select' && (
          <div className="modal-body" style={{ padding: '18px 22px', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', flexShrink: 0 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[
                  { id: 'all', label: 'Tutti i Motori' },
                  { id: 'horizon', label: 'Horizon MC (Rust 26.3)' },
                  { id: 'minecraft', label: 'Minecraft Java & Bedrock' },
                  { id: 'steamcmd', label: 'SteamCMD Dedicated' },
                  { id: 'webservice', label: 'GitHub Web Service' },
                  { id: 'ai', label: 'AI & LLM Locali' },
                  { id: 'generic', label: 'App Runner / DB / Custom' },
                ].map((c) => (
                  <button
                    id={`btn-modal-cat-${c.id}`}
                    type="button"
                    key={c.id}
                    className={`btn btn-sm ${catFilter === c.id ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setCatFilter(c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 220px', justifyContent: 'flex-end' }}>
                <div style={{ position: 'relative', flex: '1 1 180px', maxWidth: 280 }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    id="input-modal-template-search"
                    style={{ width: '100%', paddingLeft: 32 }}
                    placeholder="Cerca gioco, proxy, DB..."
                    value={tplSearch}
                    onChange={(e) => setTplSearch(e.target.value)}
                  />
                </div>
                <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--accent-hover)', whiteSpace: 'nowrap' }}>
                  {filtered.length} template
                </span>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(270px, 100%), 1fr))',
                gap: 12,
                paddingBottom: 6,
                flexShrink: 0,
              }}
            >
              {filtered.map((tpl) => {
                const active = selectedTpl?.id === tpl.id;
                const art = getGameArt(tpl.id, tpl.category);
                return (
                  <button
                    id={`btn-pick-tpl-${tpl.id}`}
                    type="button"
                    key={tpl.id}
                    onClick={() => pickAndContinue(tpl)}
                    style={{
                      position: 'relative',
                      overflow: 'hidden',
                      textAlign: 'left',
                      padding: '15px 16px',
                      borderRadius: 'var(--radius-md)',
                      background: 'hsl(240, 14%, 9%)',
                      border: active
                        ? '1px solid var(--border-focus)'
                        : '1px solid var(--border-subtle)',
                      boxShadow: active ? 'var(--shadow-elevated)' : 'var(--shadow-card)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                      minHeight: 126,
                      transition: 'transform 0.15s ease, border-color 0.15s ease',
                    }}
                  >
                    {renderBgLayer(art, active)}

                    <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14.5, color: '#fff6dc' }}>
                        {tpl.category === 'horizon' && <Zap size={16} color={art.accent} />}
                        {tpl.category === 'minecraft' && <Boxes size={16} color={art.accent} />}
                        {tpl.category === 'steamcmd' && <Gamepad2 size={16} color={art.accent} />}
                        {tpl.category === 'webservice' && <Globe size={16} color={art.accent} />}
                        {tpl.category === 'ai' && <Sparkles size={16} color={art.accent} />}
                        {tpl.category === 'generic' && <Cpu size={16} color={art.accent} />}
                        <span>{tpl.name}</span>
                      </div>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontFamily: 'var(--font-mono)',
                          padding: '2px 7px',
                          borderRadius: 99,
                          background: 'rgba(0,0,0,0.65)',
                          border: '1px solid var(--border-subtle)',
                          color: art.accent,
                          fontWeight: 600,
                          flexShrink: 0,
                        }}
                      >
                        :{tpl.default_port}
                      </span>
                    </div>

                    <span
                      style={{
                        position: 'relative',
                        zIndex: 1,
                        fontSize: 12,
                        color: '#d4d4d8',
                        lineHeight: 1.4,
                      }}
                    >
                      {tpl.description}
                    </span>

                    <div style={{ position: 'relative', zIndex: 1, marginTop: 'auto', paddingTop: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                      <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                        {art.badge}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        Seleziona <ArrowRight size={12} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 2: CONFIGURE (PRINCIPALI + AVANZATE TABS) */}
        {step === 'configure' && selectedTpl && selectedArt && (
          <form id="form-create-instance" onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            <div className="modal-body" style={{ padding: '18px 22px', gap: 16 }}>
              {/* Selected Game Compact Banner */}
              <div
                className="card"
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  padding: '14px 18px',
                  flexShrink: 0,
                }}
              >
                {renderBgLayer(selectedArt, true)}
                <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setStep('select')}
                    >
                      <ArrowLeft size={14} /> Cambia Tipo
                    </button>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 16, color: '#fff6dc' }}>
                        {selectedTpl.name}
                      </div>
                      <div style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', color: selectedArt.accent }}>
                        {selectedArt.badge} • Porta default :{selectedTpl.default_port}
                      </div>
                    </div>
                  </div>

                  {/* Principali vs Avanzate Switch */}
                  <div className="pill-group" style={{ padding: 3 }}>
                    <button
                      id="btn-tab-basic-settings"
                      type="button"
                      className={`pill-btn ${configTab === 'basic' ? 'active' : ''}`}
                      onClick={() => setConfigTab('basic')}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <Settings size={13} /> Principali
                    </button>
                    <button
                      id="btn-tab-advanced-settings"
                      type="button"
                      className={`pill-btn ${configTab === 'advanced' ? 'active' : ''}`}
                      onClick={() => setConfigTab('advanced')}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <Sliders size={13} /> Avanzate ({selectedTpl.settings_schema.length + 2})
                    </button>
                  </div>
                </div>
              </div>

              {/* TAB 1: IMPOSTAZIONI PRINCIPALI */}
              {configTab === 'basic' && (
                <div className="card" style={{ padding: 18, flexShrink: 0 }}>
                  <div className="card-header" style={{ marginBottom: 14 }}>
                    <span className="card-title">Impostazioni Principali</span>
                  </div>

                  <div className="grid-2" style={{ marginBottom: 14 }}>
                    <div className="field">
                      <label htmlFor="input-inst-name">Nome Istanza</label>
                      <input
                        id="input-inst-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={selectedTpl.name}
                        required
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="input-inst-port">Porta Principale</label>
                      <input
                        id="input-inst-port"
                        type="number"
                        value={port}
                        onChange={(e) => setPort(Number(e.target.value))}
                        required
                      />
                    </div>
                  </div>

                  <div className="grid-2" style={{ marginBottom: 14 }}>
                    <div className="field">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <label htmlFor="input-inst-ram">Limite RAM ({ramUnit})</label>
                        <div className="pill-group" style={{ padding: 1 }}>
                          <button
                            type="button"
                            className={`pill-btn ${ramUnit === 'MB' ? 'active' : ''}`}
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => setRamUnit('MB')}
                          >
                            MB
                          </button>
                          <button
                            type="button"
                            className={`pill-btn ${ramUnit === 'GB' ? 'active' : ''}`}
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => setRamUnit('GB')}
                          >
                            GB
                          </button>
                        </div>
                      </div>
                      <input
                        id="input-inst-ram"
                        type="number"
                        step={ramUnit === 'GB' ? 0.5 : 256}
                        min={ramUnit === 'GB' ? 0.5 : 256}
                        value={mbToUnitNumber(maxMem, ramUnit)}
                        onChange={(e) =>
                          setMaxMem(unitNumberToMb(Number(e.target.value), ramUnit))
                        }
                      />
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                        {[2048, 4096, 8192, 16384].map((mb) => (
                          <button
                            key={mb}
                            type="button"
                            className={`btn btn-sm ${maxMem === mb ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setMaxMem(mb)}
                          >
                            {ramUnit === 'GB' ? `${mb / 1024} GB` : `${mb} MB`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field">
                      <label htmlFor="input-inst-players">Slot Giocatori Massimi</label>
                      <input
                        id="input-inst-players"
                        type="number"
                        value={maxPlayers}
                        onChange={(e) => setMaxPlayers(Number(e.target.value))}
                      />
                      <span className="field-hint">
                        Limite giocatori supportato dal server (dove applicabile).
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', paddingTop: 6 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                      <input
                        type="checkbox"
                        checked={autoRestart}
                        onChange={(e) => setAutoRestart(e.target.checked)}
                      />
                      Auto-Restart immediato in caso di crash
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                      <input
                        type="checkbox"
                        checked={autoStart}
                        onChange={(e) => setAutoStart(e.target.checked)}
                      />
                      Avvia automaticamente all&apos;accensione di GOLDSMP
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 2: IMPOSTAZIONI AVANZATE */}
              {configTab === 'advanced' && (
                <>
                  <div className="card" style={{ padding: 18, flexShrink: 0 }}>
                    <div className="card-header" style={{ marginBottom: 12 }}>
                      <span className="card-title">Avvio Processo &amp; Binario</span>
                    </div>
                    <div className="grid-2">
                      <div className="field">
                        <label htmlFor="input-inst-exec">Comando / Binario Eseguibile</label>
                        <input
                          id="input-inst-exec"
                          value={executable}
                          onChange={(e) => setExecutable(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="input-inst-args">
                          Argomenti di Avvio ({'{PORT}'}, {'{MAX_MEMORY}'}, {'{MAX_PLAYERS}'})
                        </label>
                        <input
                          id="input-inst-args"
                          value={args}
                          onChange={(e) => setArgs(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  {selectedTpl.settings_schema.length > 0 && (
                    <div className="card" style={{ padding: 18, flexShrink: 0 }}>
                      <div className="card-header" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
                        <span className="card-title">
                          <Sliders size={16} color="var(--accent)" /> Parametri Avanzati ({selectedTpl.settings_schema.length})
                        </span>
                        <div className="pill-group" style={{ flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`pill-btn ${activeSettingsCategory === 'all' ? 'active' : ''}`}
                            onClick={() => setActiveSettingsCategory('all')}
                          >
                            Tutte ({selectedTpl.settings_schema.length})
                          </button>
                          {categories.map((cat) => (
                            <button
                              type="button"
                              key={cat}
                              className={`pill-btn ${activeSettingsCategory === cat ? 'active' : ''}`}
                              onClick={() => setActiveSettingsCategory(cat)}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid-3">
                        {visibleSchema.map((field) => (
                          <div key={field.key} className="field">
                            <label>{field.label}</label>
                            {field.field_type === 'select' && field.options ? (
                              <select
                                value={settings[field.key] ?? field.default_value}
                                onChange={(e) =>
                                  setSettings((prev) => ({ ...prev, [field.key]: e.target.value }))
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
                                value={settings[field.key] ?? field.default_value}
                                onChange={(e) =>
                                  setSettings((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                              >
                                <option value="true">Attivo (true)</option>
                                <option value="false">Disattivo (false)</option>
                              </select>
                            ) : (
                              <input
                                type={field.field_type === 'number' ? 'number' : 'text'}
                                value={settings[field.key] ?? field.default_value}
                                onChange={(e) =>
                                  setSettings((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                              />
                            )}
                            <span className="field-hint">{field.description}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {error && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
            </div>

            <div className="modal-footer" style={{ padding: '14px 22px', justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep('select')}
              >
                <ArrowLeft size={14} /> Indietro
              </button>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Annulla
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ padding: '10px 22px', fontSize: 14 }}
                  disabled={creating || !selectedTpl}
                >
                  <Sparkles size={16} />
                  {creating ? 'Creazione in corso...' : `Crea Istanza ${selectedTpl.name}`}
                </button>
              </div>
            </div>
          </form>
        )}

        {step === 'select' && (
          <div className="modal-footer" style={{ padding: '14px 22px', justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Annulla
            </button>
            {selectedTpl && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => pickAndContinue(selectedTpl)}
              >
                Avanti: Configura {selectedTpl.name} <ArrowRight size={15} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
