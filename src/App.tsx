import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  Languages,
  Layers,
  Loader2,
  Play,
  Search,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react';
import {
  CircuitDefinition,
  CircuitKey,
  decodeAndValidateNetlist,
  evaluateOneBeat,
} from './engine/tap02';
import { CompiledCircuit } from './engine/compiler';
import {
  CpuSummary,
  CURATED_XLAYER_CIRCUITS,
  fetchCpuWindow,
  fetchNetworkSealReport,
  fetchOnchainCircuitBundle,
  NetworkSealReport,
  OnchainCircuitBundle,
  parseTapeTargetDetailed,
  XLAYER_CONFIG,
} from './engine/xlayerRpc';
import { EquivalenceCertificate } from './engine/equivalence';
import { SchematicCanvas } from './components/SchematicCanvas';
import { BeatSample, WaveformOscilloscope } from './components/WaveformOscilloscope';
import { EquivalencePanel } from './components/EquivalencePanel';
import { DewebInspector } from './components/DewebInspector';
import { CompilerStudio } from './components/CompilerStudio';
import { XLayerDirectory } from './components/XLayerDirectory';
import { I18N, Lang } from './i18n';

type ActiveTab = 'scope' | 'compiler' | 'directory';

interface ActiveCircuitModel {
  sourceKind: 'xlayer-onchain' | 'local-compiled';
  title: string;
  subtitle: string;
  canonicalName: string;
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  netlist: Uint8Array;
  netlistHex: string;
  refMap: Map<CircuitKey, CircuitDefinition>;
  inputNames?: string[];
  outputNames?: string[];
  latchNames?: string[];
  onchainBundle: OnchainCircuitBundle | null;
}

function getInitialLang(): Lang {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('lang') === 'zh') return 'zh';
    if (params.get('lang') === 'en') return 'en';
  }
  return 'en';
}

export function App() {
  const [lang, setLang] = useState<Lang>(getInitialLang);
  const t = I18N[lang];

  const [tab, setTab] = useState<ActiveTab>('scope');
  const [queryInput, setQueryInput] = useState('1.2.0.tape');
  const [customRpcUrl, setCustomRpcUrl] = useState('');
  const [loadingCircuit, setLoadingCircuit] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [seal, setSeal] = useState<NetworkSealReport | null>(null);
  const [directoryCpus, setDirectoryCpus] = useState<CpuSummary[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const [active, setActive] = useState<ActiveCircuitModel | null>(null);
  const [inputs, setInputs] = useState<number[]>([]);
  const [latchState, setLatchState] = useState<number[]>([]);
  const [history, setHistory] = useState<BeatSample[]>([]);
  const [lastCert, setLastCert] = useState<EquivalenceCertificate | null>(null);
  const [verifyTriggerSeq, setVerifyTriggerSeq] = useState(0);

  // Guided Auto Demo state
  const [demoRunning, setDemoRunning] = useState(false);
  const [demoMessage, setDemoMessage] = useState<string | null>(null);
  const demoCancelRef = useRef(0);
  const loadSeqRef = useRef(0);

  const decoded = useMemo(() => {
    if (!active) return null;
    return decodeAndValidateNetlist(active.netlist, active.nIn, active.nOut);
  }, [active]);

  const currentEval = useMemo(() => {
    if (!active || !decoded || !decoded.valid) return null;
    try {
      const def: CircuitDefinition = {
        cpu: active.onchainBundle?.cpuAddress,
        id: active.onchainBundle?.circuitId,
        nIn: active.nIn,
        nOut: active.nOut,
        netlist: active.netlist,
      };
      return evaluateOneBeat(def, inputs, latchState, active.refMap);
    } catch {
      return null;
    }
  }, [active, decoded, inputs, latchState]);

  const initializeSimulation = useCallback((model: ActiveCircuitModel) => {
    const initIn = new Array<number>(model.nIn).fill(0);
    const initSt = new Array<number>(model.nState).fill(0);
    setActive(model);
    setInputs(initIn);
    setLatchState(initSt);
    setLastCert(null);

    try {
      const def: CircuitDefinition = {
        cpu: model.onchainBundle?.cpuAddress,
        id: model.onchainBundle?.circuitId,
        nIn: model.nIn,
        nOut: model.nOut,
        netlist: model.netlist,
      };
      const first = evaluateOneBeat(def, initIn, initSt, model.refMap);
      setHistory([{ beat: 0, inputs: initIn, state: initSt, outputs: first.outputs }]);
    } catch {
      setHistory([]);
    }
  }, []);

  const loadFromXLayer = useCallback(
    async (
      target: { cpuIndex?: number; cpuAddress?: string; circuitId: number | bigint },
      rpcOverride?: string
    ): Promise<ActiveCircuitModel | null> => {
      const reqId = ++loadSeqRef.current;
      setLoadingCircuit(true);
      setLoadError(null);
      try {
        const rpc = (rpcOverride ?? customRpcUrl).trim() || undefined;
        const bundle = await fetchOnchainCircuitBundle(target, rpc);
        if (reqId !== loadSeqRef.current) return null;
        setQueryInput(bundle.canonicalTapeName);
        const model: ActiveCircuitModel = {
          sourceKind: 'xlayer-onchain',
          title: `${bundle.cpuName} #${bundle.circuitId.toString()}`,
          subtitle: `X Layer CPU ${bundle.cpuIndex !== null ? `#${bundle.cpuIndex}` : ''} · ${bundle.cpuAddress}`,
          canonicalName: bundle.canonicalTapeName,
          nIn: bundle.nIn,
          nOut: bundle.nOut,
          nState: bundle.nState,
          gateCount: bundle.gateCount,
          netlist: bundle.netlist,
          netlistHex: bundle.netlistHex,
          refMap: bundle.refMap,
          onchainBundle: bundle,
        };
        initializeSimulation(model);
        return model;
      } catch (err) {
        if (reqId !== loadSeqRef.current) return null;
        setLoadError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        if (reqId === loadSeqRef.current) {
          setLoadingCircuit(false);
        }
      }
    },
    [initializeSimulation, customRpcUrl]
  );

  const refreshDirectory = useCallback(
    async (rpcOverride?: string) => {
      setLoadingDirectory(true);
      try {
        const rpc = (rpcOverride ?? customRpcUrl).trim() || undefined;
        const report = await fetchNetworkSealReport(rpc);
        setSeal(report);
        const count = report.cpuCount;
        const sampleIndices = Array.from(
          new Set([
            0,
            1,
            2,
            3,
            4,
            Math.max(0, count - 5),
            Math.max(0, count - 4),
            Math.max(0, count - 3),
            Math.max(0, count - 2),
            Math.max(0, count - 1),
          ])
        ).filter((i) => i < count);
        const list = await fetchCpuWindow(sampleIndices, report.consensus, rpc);
        setDirectoryCpus(list);
      } catch {
        // Keep UI usable
      } finally {
        setLoadingDirectory(false);
      }
    },
    [customRpcUrl]
  );

  useEffect(() => {
    void loadFromXLayer({ cpuIndex: 0, circuitId: 1 }, '');
    void refreshDirectory('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyInputVector = useCallback(
    (model: ActiveCircuitModel, nextIn: number[], st: number[]) => {
      setInputs(nextIn);
      try {
        const def: CircuitDefinition = {
          cpu: model.onchainBundle?.cpuAddress,
          id: model.onchainBundle?.circuitId,
          nIn: model.nIn,
          nOut: model.nOut,
          netlist: model.netlist,
        };
        const res = evaluateOneBeat(def, nextIn, st, model.refMap);
        setHistory((prev) => {
          const nextBeat = (prev[prev.length - 1]?.beat ?? -1) + 1;
          return [...prev.slice(-23), { beat: nextBeat, inputs: nextIn, state: st, outputs: res.outputs }];
        });
      } catch {
        // ignore
      }
    },
    []
  );

  const handleToggleInput = (idx: number) => {
    if (!active) return;
    const nextIn = [...inputs];
    nextIn[idx] = nextIn[idx] ? 0 : 1;
    applyInputVector(active, nextIn, latchState);
  };

  const handleSetAllInputs = (val: 0 | 1) => {
    if (!active) return;
    const nextIn = new Array<number>(active.nIn).fill(val);
    applyInputVector(active, nextIn, latchState);
  };

  const handleRunBeats = (count: number) => {
    if (!active) return;
    const def: CircuitDefinition = {
      cpu: active.onchainBundle?.cpuAddress,
      id: active.onchainBundle?.circuitId,
      nIn: active.nIn,
      nOut: active.nOut,
      netlist: active.netlist,
    };
    let st = [...latchState];
    const startBeat = (history[history.length - 1]?.beat ?? -1) + 1;
    const newSamples: BeatSample[] = [];
    for (let i = 0; i < count; i++) {
      const res = evaluateOneBeat(def, inputs, st, active.refMap);
      newSamples.push({
        beat: startBeat + i,
        inputs: [...inputs],
        state: [...st],
        outputs: res.outputs,
      });
      st = res.newState;
    }
    setLatchState(st);
    setHistory((prev) => [...prev, ...newSamples].slice(-24));
  };

  const handleRunAutoDemo = async () => {
    if (demoRunning) {
      demoCancelRef.current += 1;
      setDemoRunning(false);
      setDemoMessage(null);
      return;
    }
    const token = ++demoCancelRef.current;
    setTab('scope');
    setDemoRunning(true);

    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const cancelled = () => token !== demoCancelRef.current;

    setDemoMessage(I18N[lang].demoStep1);
    let model = active;
    if (!model || model.canonicalName !== '1.2.0.tape') {
      model = await loadFromXLayer({ cpuIndex: 0, circuitId: 1 });
    }
    if (cancelled() || !model) {
      setDemoRunning(false);
      return;
    }

    await wait(1100);
    if (cancelled()) return;

    setDemoMessage(I18N[lang].demoStep2);
    applyInputVector(model, [1, 0], []);
    await wait(1100);
    if (cancelled()) return;
    applyInputVector(model, [1, 1], []);
    await wait(900);
    if (cancelled()) return;
    applyInputVector(model, [1, 0], []);

    await wait(800);
    if (cancelled()) return;

    setDemoMessage(I18N[lang].demoStep3);
    setVerifyTriggerSeq((n) => n + 1);
  };

  const handleQuerySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTapeTargetDetailed(queryInput);
    if (!parsed.ok) {
      setLoadError(parsed.error);
      return;
    }
    void loadFromXLayer(parsed.target);
  };

  const handleLoadCompiledIntoScope = (compiled: CompiledCircuit) => {
    setLoadError(null);
    setDemoMessage(null);
    initializeSimulation({
      sourceKind: 'local-compiled',
      title: `${compiled.name} (${lang === 'zh' ? '自造芯片' : 'Compiled'})`,
      subtitle: 'Local SiliconHDL Synthesis',
      canonicalName: 'local-draft.2.tape',
      nIn: compiled.nIn,
      nOut: compiled.nOut,
      nState: compiled.nState,
      gateCount: compiled.transistorsRequired,
      netlist: compiled.netlist,
      netlistHex: compiled.netlistHex,
      refMap: new Map(),
      inputNames: compiled.inputNames,
      outputNames: compiled.outputNames,
      latchNames: compiled.latchNames,
      onchainBundle: null,
    });
    setTab('scope');
  };

  const consensusStatus = active?.onchainBundle?.consensus ?? seal?.consensus ?? null;

  return (
    <div className="app-shell">
      {/* Compact Single-Row Non-Sticky Header */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Cpu size={15} />
          </div>
          <h1 className="brand-title">
            SiliconScope
            <span className="brand-chip">X LAYER · 196</span>
          </h1>
        </div>

        <nav className="nav-tabs" role="tablist" aria-label="Workbench Views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'scope'}
            className="nav-tab"
            onClick={() => setTab('scope')}
          >
            <Activity size={13} /> {t.tabScope}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'compiler'}
            className="nav-tab"
            onClick={() => setTab('compiler')}
          >
            <Code2 size={13} /> {t.tabCompiler}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'directory'}
            className="nav-tab"
            onClick={() => setTab('directory')}
          >
            <Database size={13} /> {t.tabDirectory}
          </button>
        </nav>

        <div className="topbar-right">
          <div className="telemetry-pill">
            <span
              className={`led ${
                consensusStatus?.mode === 'dual-verified'
                  ? 'ok'
                  : consensusStatus?.mode === 'single-fallback'
                  ? 'warn'
                  : 'err'
              }`}
            />
            <span>
              {consensusStatus?.mode === 'dual-verified'
                ? t.quorumOk
                : consensusStatus?.mode === 'single-fallback'
                ? t.quorumSingle
                : t.quorumLoading}
            </span>
          </div>

          <button
            type="button"
            className="lang-btn"
            onClick={() => setLang((l) => (l === 'en' ? 'zh' : 'en'))}
            aria-label="Switch language between English and Chinese"
          >
            <Languages size={13} />
            {lang === 'en' ? '中文' : 'EN'}
          </button>
        </div>
      </header>

      <main className="workbench">
        {tab === 'scope' && (
          <>
            {/* Compact Hero + Chip Picker + Auto Demo Bar */}
            <section className="control-strip" aria-label="Chip Selector and Guided Demo">
              <div className="control-top-row">
                <p className="hero-summary">{t.heroHint}</p>
                <button
                  type="button"
                  className={`btn btn-sm ${demoRunning ? 'btn-secondary' : 'btn-primary'}`}
                  onClick={() => void handleRunAutoDemo()}
                >
                  {demoRunning ? <Square size={12} /> : <Sparkles size={13} />}
                  {demoRunning ? t.autoDemoStop : t.autoDemoBtn}
                </button>
              </div>

              <div className="control-bottom-row">
                <div className="preset-rail">
                  {CURATED_XLAYER_CIRCUITS.map((c) => {
                    const key = `${c.cpuIndex}-${c.circuitId}`;
                    const labelMeta = t.presetTags[key];
                    const isCurrent =
                      active?.sourceKind === 'xlayer-onchain' &&
                      active.onchainBundle?.cpuAddress === c.cpuAddress &&
                      active.onchainBundle?.circuitId === BigInt(c.circuitId);
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`preset-btn ${isCurrent ? 'active' : ''}`}
                        onClick={() => {
                          setDemoMessage(null);
                          void loadFromXLayer({ cpuIndex: c.cpuIndex, circuitId: c.circuitId });
                        }}
                        disabled={loadingCircuit}
                      >
                        <strong>{labelMeta?.name ?? `${c.cpuName} #${c.circuitId}`}</strong>
                        <span className="preset-sub">{labelMeta?.desc ?? c.tag}</span>
                      </button>
                    );
                  })}
                </div>

                <form className="inline-lookup" onSubmit={handleQuerySubmit}>
                  <input
                    id="tape-target"
                    aria-label="X Layer circuit address"
                    className="text-input"
                    style={{ flex: 1, height: '30px', fontSize: '12px' }}
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder={t.customLookupPlaceholder}
                  />
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={loadingCircuit}>
                    {loadingCircuit ? <Loader2 size={12} className="spin" /> : <Search size={12} />}
                    {loadingCircuit ? t.loadingBtn : t.loadBtn}
                  </button>
                </form>
              </div>
            </section>

            {demoMessage && (
              <div className="alert alert-copper">
                <Play size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{demoMessage}</span>
              </div>
            )}

            {loadError && (
              <div className="alert alert-fault">
                <XCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{loadError}</span>
              </div>
            )}

            {active && decoded && (
              <>
                {/* Compact 1-Line Chip Identity Strip */}
                <div className="chip-meta-strip">
                  <div className="chip-meta-main">
                    <span className="chip-name">{active.title}</span>
                    <span className="mono" style={{ fontSize: '11.5px', color: 'var(--ink-tertiary)' }}>
                      tape://{active.canonicalName}
                    </span>
                  </div>
                  <div className="chip-stats-inline">
                    <span>
                      I/O: <strong>{active.nIn}→{active.nOut}</strong>
                    </span>
                    <span>
                      Gates: <strong>{active.gateCount}</strong>
                    </span>
                    <span>
                      Size: <strong>{active.netlist.length} B</strong>
                    </span>
                    {consensusStatus && (
                      <span>
                        Block: <strong>#{consensusStatus.pinnedBlock.toLocaleString()}</strong>
                      </span>
                    )}
                    <span className={`badge ${decoded.valid ? 'badge-ok' : 'badge-fault'}`}>
                      TAP-02 {decoded.valid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                </div>

                {/* ABOVE THE FOLD: Side-by-Side Live Schematic + Interactive Switches & Proof */}
                <section className="split-main">
                  {/* Left: Live Circuit Diagram */}
                  <div className="panel">
                    <div className="panel-head">
                      <div className="panel-title-wrap">
                        <h2 className="panel-title">
                          <Layers size={14} color="var(--copper)" /> {t.schematicTitle}
                        </h2>
                        <p className="panel-hint">{t.schematicTip}</p>
                      </div>
                      {decoded.localRefCount > 0 && (
                        <span className="badge badge-ref">{active.refMap.size} REF</span>
                      )}
                    </div>
                    <div className="panel-body">
                      <SchematicCanvas
                        decoded={decoded}
                        signals={currentEval?.signals ?? []}
                        inputNames={active.inputNames}
                        outputNames={active.outputNames}
                        drillLabel={t.drillRef}
                        onInspectRef={(cpuAddress, circuitId) =>
                          void loadFromXLayer({ cpuAddress, circuitId })
                        }
                      />
                    </div>
                  </div>

                  {/* Right: Flip Switches + Waveform + One-Click Mainnet Proof */}
                  <div className="panel">
                    <div className="panel-head">
                      <div className="panel-title-wrap">
                        <h2 className="panel-title">
                          <Activity size={14} color="var(--signal-hi)" /> {t.controlsTitle}
                        </h2>
                        <p className="panel-hint">{t.controlsTip}</p>
                      </div>
                    </div>
                    <div className="panel-body">
                      <WaveformOscilloscope
                        lang={lang}
                        nIn={active.nIn}
                        nOut={active.nOut}
                        nState={active.nState}
                        inputNames={active.inputNames}
                        outputNames={active.outputNames}
                        latchNames={active.latchNames}
                        currentInputs={inputs}
                        currentState={latchState}
                        currentOutputs={currentEval?.outputs ?? []}
                        history={history}
                        onToggleInput={handleToggleInput}
                        onSetAllInputs={handleSetAllInputs}
                        onStepBeat={() => handleRunBeats(1)}
                        onRunBeats={handleRunBeats}
                        onReset={() => initializeSimulation(active)}
                      />

                      {/* Right inside the same panel: 1-Click X Layer Mainnet Proof! */}
                      <EquivalencePanel
                        lang={lang}
                        bundle={active.onchainBundle}
                        triggerSeq={verifyTriggerSeq}
                        onVerified={(cert) => {
                          setLastCert(cert);
                          if (demoRunning) {
                            setDemoRunning(false);
                            setDemoMessage(I18N[lang].demoDone);
                          }
                        }}
                      />
                    </div>
                  </div>
                </section>

                {/* Onchain DeWEB File & SHA-256 Verifier */}
                <DewebInspector lang={lang} bundle={active.onchainBundle} />

                {/* Collapsible Geek Technical Details (Clean & Uncluttered by Default!) */}
                <details className="drawer">
                  <summary>
                    <span>{t.advancedDetails}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span className="badge badge-neutral">
                        {decoded.elements.length} opcodes
                      </span>
                      <ChevronDown size={14} />
                    </span>
                  </summary>
                  <div className="drawer-content">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <span className="field-label">
                        TAP-02 Disassembled Opcodes ({decoded.localNandCount} NAND · {decoded.localLatchCount} LATCH · {decoded.localRefCount} REF)
                      </span>
                      {active.onchainBundle && (
                        <a
                          href={`${XLAYER_CONFIG.explorerUrl}/address/${active.onchainBundle.cpuAddress}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mono"
                          style={{ fontSize: '11.5px', color: 'var(--copper)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          OKLink Processor <ExternalLink size={11} />
                        </a>
                      )}
                    </div>

                    <div className="scope-well" style={{ maxHeight: '200px' }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Offset</th>
                            <th>Opcode</th>
                            <th>Operands</th>
                            <th>Out</th>
                            <th>Val</th>
                          </tr>
                        </thead>
                        <tbody>
                          {decoded.elements.slice(0, 40).map((el) => {
                            const sigIdx = el.op === 'REF' ? el.firstOutSignal : el.outSignal;
                            const liveVal = currentEval?.signals[sigIdx] ?? 0;
                            return (
                              <tr key={el.index}>
                                <td className="tabular">{el.index}</td>
                                <td className="tabular">0x{el.offset.toString(16).padStart(4, '0')}</td>
                                <td>
                                  <span
                                    className={`badge ${
                                      el.op === 'REF' ? 'badge-ref' : el.op === 'LATCH' ? 'badge-ok' : 'badge-neutral'
                                    }`}
                                  >
                                    {el.op}
                                  </span>
                                </td>
                                <td>
                                  {el.op === 'NAND' && `a=s${el.a}, b=s${el.b}`}
                                  {el.op === 'LATCH' && `d=s${el.d} (state[${el.stateBitIndex}])`}
                                  {el.op === 'REF' && `${el.cpu.slice(0, 10)}...#${el.id.toString()}`}
                                </td>
                                <td className="tabular">
                                  {el.op === 'REF' ? `s${el.firstOutSignal}..` : `s${el.outSignal}`}
                                </td>
                                <td className="tabular" style={{ color: liveVal ? 'var(--copper)' : 'var(--ink-tertiary)', fontWeight: 600 }}>
                                  {liveVal}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {lastCert && (
                      <div>
                        <div className="field-label" style={{ marginBottom: '6px' }}>
                          Latest Mainnet Proof Vectors (Block #{lastCert.pinnedBlock})
                        </div>
                        <div className="scope-well" style={{ maxHeight: '180px' }}>
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Vector</th>
                                <th>Input</th>
                                <th>Local Out</th>
                                <th>X Layer Out</th>
                                <th>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {lastCert.vectors.map((v) => (
                                <tr key={v.index}>
                                  <td>{v.label}</td>
                                  <td>{v.inputHex}</td>
                                  <td>{v.localOutputHex}</td>
                                  <td>{v.onchainOutputHex}</td>
                                  <td>
                                    <span className={`badge ${v.match ? 'badge-ok' : 'badge-fault'}`}>
                                      {v.match ? 'MATCH' : 'DIFF'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              </>
            )}
          </>
        )}

        {tab === 'compiler' && (
          <CompilerStudio
            lang={lang}
            onLoadIntoScope={handleLoadCompiledIntoScope}
            customRpcUrl={customRpcUrl || undefined}
          />
        )}

        {tab === 'directory' && (
          <XLayerDirectory
            lang={lang}
            seal={seal}
            cpus={directoryCpus}
            loading={loadingDirectory}
            customRpcUrl={customRpcUrl}
            onChangeCustomRpc={setCustomRpcUrl}
            onRefresh={(overrideRpc) => void refreshDirectory(overrideRpc)}
            onSelectCpuCircuit={(cpuIndex, circuitId) => {
              setTab('scope');
              void loadFromXLayer({ cpuIndex, circuitId });
            }}
          />
        )}
      </main>

      <footer className="footer-bar">
        <span>SiliconScope · OKX X Layer TapeOut Accelerate · Zero-Server Pure Client</span>
        <div className="footer-links">
          <a href="https://github.com/TapeOutProtocol/TAPs/blob/main/TAPs/TAP-02.md" target="_blank" rel="noreferrer">
            TAP-02 Spec
          </a>
          <a href="https://github.com/TapeOutProtocol/TAPs/blob/main/TAPs/TAP-10.md" target="_blank" rel="noreferrer">
            TAP-10 DeWEB
          </a>
          <a href={`${XLAYER_CONFIG.explorerUrl}/address/${XLAYER_CONFIG.contracts.factory}`} target="_blank" rel="noreferrer">
            X Layer Factory
          </a>
        </div>
      </footer>
    </div>
  );
}

export default App;
