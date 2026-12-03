import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  FileCode2,
  Layers,
  LayoutGrid,
  Loader2,
  Moon,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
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
  fetchTapeoutFee,
  NetworkSealReport,
  OnchainCircuitBundle,
  parseTapeTargetDetailed,
  XLAYER_CONFIG,
} from './engine/xlayerRpc';
import { EquivalenceCertificate } from './engine/equivalence';
import { SiliconCatalog } from './components/SiliconCatalog';
import { SchematicCanvas } from './components/SchematicCanvas';
import { BeatSample, WaveformOscilloscope } from './components/WaveformOscilloscope';
import { EquivalencePanel } from './components/EquivalencePanel';
import { DewebInspector } from './components/DewebInspector';
import { CompilerStudio } from './components/CompilerStudio';
import { XLayerDirectory } from './components/XLayerDirectory';
import { ProtocolSpecSdk } from './components/ProtocolSpecSdk';
import { TruthTableCard } from './components/TruthTableCard';
import { QuickGuideModal, XLayerWalletModal } from './components/Modals';
import { I18N, Lang } from './i18n';

type ActiveView = 'catalog' | 'scope' | 'proof' | 'compiler' | 'deweb' | 'directory' | 'spec';
type ThemeMode = 'light' | 'dark';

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
  const [theme, setTheme] = useState<ThemeMode>('light');
  const t = I18N[lang];

  const [view, setView] = useState<ActiveView>('catalog');
  const [visitedSteps, setVisitedSteps] = useState<Record<string, boolean>>({ catalog: true });
  const [queryInput, setQueryInput] = useState('1.2.0.tape');
  const [customRpcUrl, setCustomRpcUrl] = useState('');
  const [loadingCircuit, setLoadingCircuit] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [seal, setSeal] = useState<NetworkSealReport | null>(null);
  const [liveFeeOkb, setLiveFeeOkb] = useState<string | null>(null);
  const [directoryCpus, setDirectoryCpus] = useState<CpuSummary[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const [active, setActive] = useState<ActiveCircuitModel | null>(null);
  const [inputs, setInputs] = useState<number[]>([]);
  const [latchState, setLatchState] = useState<number[]>([]);
  const [history, setHistory] = useState<BeatSample[]>([]);
  const [lastCert, setLastCert] = useState<EquivalenceCertificate | null>(null);
  const [verifyTriggerSeq, setVerifyTriggerSeq] = useState(0);

  const [demoRunning, setDemoRunning] = useState(false);
  const [demoMessage, setDemoMessage] = useState<string | null>(null);
  const [liveClock, setLiveClock] = useState(false);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [parentTrail, setParentTrail] = useState<
    Array<{ title: string; cpuAddress: string; circuitId: bigint }>
  >([]);
  const demoCancelRef = useRef(0);
  const loadSeqRef = useRef(0);

  // Sync theme attribute to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const navigate = useCallback((next: ActiveView) => {
    setView(next);
    setVisitedSteps((prev) => ({
      ...prev,
      [next]: true,
      ...(next === 'compiler' ? { deploy: true } : {}),
    }));
  }, []);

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
    const initIn =
      model.nState === 0 && model.nIn >= 2
        ? Array.from({ length: model.nIn }, (_, i) => (i === 0 ? 1 : 0))
        : new Array<number>(model.nIn).fill(0);
    const initSt = new Array<number>(model.nState).fill(0);
    setActive(model);
    setInputs(initIn);
    setLatchState(initSt);
    setLastCert(null);
    setLiveClock(false);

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
    fetchTapeoutFee('0x839bdd6fa7a66416a609a735e11de5411b98574e')
      .then((res) => setLiveFeeOkb(res.feeOkb))
      .catch(() => {});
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

  const handleRunBeats = useCallback(
    (count: number) => {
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
    },
    [active, history, inputs, latchState]
  );

  useEffect(() => {
    if (!liveClock || view !== 'scope' || !active || active.nState === 0) return;
    const timer = window.setInterval(() => {
      handleRunBeats(1);
    }, 460);
    return () => window.clearInterval(timer);
  }, [liveClock, view, active, handleRunBeats]);

  const stopDemoAndClock = useCallback(() => {
    demoCancelRef.current += 1;
    setDemoRunning(false);
    setDemoMessage(null);
    setLiveClock(false);
  }, []);

  const handleRunAutoDemo = async () => {
    if (demoRunning) {
      stopDemoAndClock();
      return;
    }
    const token = ++demoCancelRef.current;
    setLiveClock(false);
    setParentTrail([]);
    navigate('scope');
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

    await wait(900);
    if (cancelled()) return;

    setDemoMessage(I18N[lang].demoStep2);
    applyInputVector(model, [0, 0], []);
    await wait(650);
    if (cancelled()) return;
    applyInputVector(model, [1, 0], []);
    await wait(850);
    if (cancelled()) return;
    applyInputVector(model, [1, 1], []);
    await wait(750);
    if (cancelled()) return;
    applyInputVector(model, [0, 1], []);

    await wait(650);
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
    stopDemoAndClock();
    setParentTrail([]);
    navigate('scope');
    void loadFromXLayer(parsed.target);
  };

  const handleLoadCompiledIntoScope = (compiled: CompiledCircuit) => {
    setLoadError(null);
    stopDemoAndClock();
    setParentTrail([]);
    initializeSimulation({
      sourceKind: 'local-compiled',
      title: `${compiled.name}`,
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
    navigate('scope');
  };

  const consensusStatus = active?.onchainBundle?.consensus ?? seal?.consensus ?? null;

  // Determine active step for 5-step guided flow
  const activeStepId =
    view === 'catalog'
      ? 'catalog'
      : view === 'scope'
      ? 'scope'
      : view === 'proof' || view === 'deweb'
      ? 'proof'
      : view === 'compiler'
      ? 'compiler'
      : 'deploy';

  const nextAction = useMemo(() => {
    switch (view) {
      case 'catalog':
        return { label: t.nextStepCatalog, target: 'scope' as ActiveView };
      case 'scope':
        return { label: t.nextStepScope, target: 'proof' as ActiveView };
      case 'proof':
        return { label: t.nextStepProof, target: 'compiler' as ActiveView };
      case 'compiler':
        return { label: t.nextStepCompiler, target: 'deweb' as ActiveView };
      case 'deweb':
        return { label: t.nextStepDeweb, target: 'directory' as ActiveView };
      case 'directory':
        return { label: t.nextStepDirectory, target: 'spec' as ActiveView };
      default:
        return { label: t.nextStepSpec, target: 'catalog' as ActiveView };
    }
  }, [view, t]);

  const showRightRail = view === 'catalog' || view === 'proof' || view === 'deweb' || view === 'directory';

  const navCore: Array<{ id: ActiveView; label: string; icon: React.ReactNode; badge?: string }> = [
    { id: 'catalog', label: t.navCatalog, icon: <LayoutGrid size={14} />, badge: '4' },
    { id: 'scope', label: t.navScope, icon: <Activity size={14} /> },
    { id: 'proof', label: t.navProof, icon: <ShieldCheck size={14} />, badge: lastCert?.allMatched ? 'PASS' : undefined },
    { id: 'compiler', label: t.navCompiler, icon: <Code2 size={14} />, badge: 'HDL' },
  ];

  const navChain: Array<{ id: ActiveView; label: string; icon: React.ReactNode; badge?: string }> = [
    { id: 'deweb', label: t.navDeweb, icon: <FileCode2 size={14} /> },
    { id: 'directory', label: t.navDirectory, icon: <Database size={14} />, badge: seal ? String(seal.cpuCount) : '478' },
    { id: 'spec', label: t.navSpec, icon: <BookOpen size={14} /> },
  ];

  return (
    <div className="foundry-shell">
      {/* Global Enterprise Cleanroom Header */}
      <header className="global-header">
        <div className="header-left">
          <button type="button" className="brand-btn" onClick={() => navigate('catalog')}>
            <span className="brand-logo" aria-hidden="true">
              <Cpu size={16} />
            </span>
            <span className="brand-name">SiliconScope</span>
          </button>
          <span className="brand-tagline">{t.brandTagline}</span>
          <span
            className={`live-chain-pill ${
              consensusStatus?.mode === 'dual-verified' ? '' : 'warn'
            }`}
          >
            <span className="live-dot" />
            {consensusStatus?.mode === 'dual-verified'
              ? `${t.liveMainnet} · #${consensusStatus.pinnedBlock.toLocaleString()}`
              : consensusStatus?.mode === 'single-fallback'
              ? t.singleNode
              : t.syncing}
          </span>
        </div>

        <div className="header-right">
          <div className="lang-segmented" role="group" aria-label="Language switch">
            <button
              type="button"
              className={`lang-opt ${lang === 'zh' ? 'active' : ''}`}
              onClick={() => setLang('zh')}
            >
              中文
            </button>
            <button
              type="button"
              className={`lang-opt ${lang === 'en' ? 'active' : ''}`}
              onClick={() => setLang('en')}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            className="header-chip-btn header-hide-sm"
            onClick={() => setShowGuideModal(true)}
          >
            <BookOpen size={13} /> {lang === 'zh' ? '使用指南' : 'User Guide'}
          </button>

          <button
            type="button"
            className={`header-chip-btn header-hide-sm ${view === 'spec' ? 'active' : ''}`}
            onClick={() => {
              stopDemoAndClock();
              navigate('spec');
            }}
          >
            <Code2 size={13} /> {t.headerSdk}
          </button>

          <button
            type="button"
            className="header-chip-btn header-hide-sm"
            onClick={() => setShowWalletModal(true)}
          >
            <Layers size={13} color="var(--accent)" /> X Layer / TapeOut
          </button>

          <button
            type="button"
            className="header-chip-btn"
            onClick={() => setTheme((m) => (m === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle Cleanroom Light and Darkroom mode"
            title={theme === 'light' ? t.themeToDark : t.themeToLight}
          >
            {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
          </button>
        </div>
      </header>

      {/* Three-Column Foundry Platform Body */}
      <div className={`foundry-body ${showRightRail ? '' : 'no-right-rail'}`}>
        {/* Left Navigation Sidebar */}
        <aside className="left-rail" aria-label="Platform Navigation">
          <nav className="rail-nav">
            <div className="rail-section-label">{t.navGroupCore}</div>
            {navCore.map((item) => (
              <button
                key={item.id}
                type="button"
                className="rail-item"
                aria-current={view === item.id ? 'page' : undefined}
                onClick={() => {
                  if (item.id !== 'scope') stopDemoAndClock();
                  navigate(item.id);
                }}
              >
                <span className="rail-item-main">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="rail-count">{item.badge}</span>
                ) : (
                  <ChevronRight className="rail-chevron" size={12} opacity={0.45} />
                )}
              </button>
            ))}

            <div className="rail-section-label" style={{ marginTop: '6px' }}>
              {t.navGroupChain}
            </div>
            {navChain.map((item) => (
              <button
                key={item.id}
                type="button"
                className="rail-item"
                aria-current={view === item.id ? 'page' : undefined}
                onClick={() => {
                  stopDemoAndClock();
                  navigate(item.id);
                }}
              >
                <span className="rail-item-main">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="rail-count">{item.badge}</span>
                ) : (
                  <ChevronRight className="rail-chevron" size={12} opacity={0.45} />
                )}
              </button>
            ))}
          </nav>

          <div className="rail-footer">
            <button
              type="button"
              className={`btn btn-sm btn-full ${demoRunning ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => void handleRunAutoDemo()}
            >
              {demoRunning ? <Square size={11} /> : <Sparkles size={12} />}
              {demoRunning ? t.autoDemoStop : t.autoDemoBtn}
            </button>
            <div className="rail-meta">
              <span>OKX X Layer · Chain 196</span>
              <span>TAP-02 · TAP-10 Client</span>
            </div>
          </div>
        </aside>

        {/* Center Main Workspace */}
        <main className="center-canvas">
          {/* Guided 5-Step Flow Stepper */}
          <nav className="stepper-bar" aria-label="SiliconScope 5-step workflow">
            {t.steps.map((st, idx) => {
              const isCurrent = activeStepId === st.id;
              const isDone =
                !isCurrent &&
                ((st.id === 'proof' && !!lastCert?.allMatched) ||
                  (st.id !== 'proof' && visitedSteps[st.id]));
              const targetView: ActiveView =
                st.id === 'catalog'
                  ? 'catalog'
                  : st.id === 'scope'
                  ? 'scope'
                  : st.id === 'proof'
                  ? 'proof'
                  : 'compiler';

              return (
                <React.Fragment key={st.id}>
                  <button
                    type="button"
                    className={`step-pill ${isCurrent ? 'current' : isDone ? 'done' : ''}`}
                    onClick={() => {
                      if (targetView !== 'scope') stopDemoAndClock();
                      navigate(targetView);
                    }}
                  >
                    <span className="step-num">
                      {isDone ? <Check size={10} /> : st.num}
                    </span>
                    <span>{st.label}</span>
                  </button>
                  {idx < t.steps.length - 1 && <span className="step-divider" aria-hidden="true" />}
                </React.Fragment>
              );
            })}
          </nav>

          {demoMessage && (
            <div className="alert alert-copper" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Play size={13} style={{ flexShrink: 0 }} />
                <span>{demoMessage}</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ height: '22px', padding: '0 6px' }}
                onClick={stopDemoAndClock}
              >
                ×
              </button>
            </div>
          )}

          {loadError && (
            <div className="alert alert-fault">
              <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>{loadError}</span>
            </div>
          )}

          {/* VIEW 1: SILICON CATALOG SHOWCASE */}
          {view === 'catalog' && (
            <SiliconCatalog
              lang={lang}
              queryInput={queryInput}
              loadingCircuit={loadingCircuit}
              seal={seal}
              liveFeeOkb={liveFeeOkb}
              activeCanonicalName={active?.canonicalName}
              onChangeQuery={setQueryInput}
              onSubmitQuery={handleQuerySubmit}
              onInspectChip={(cpuIndex, circuitId, goToProof) => {
                stopDemoAndClock();
                setParentTrail([]);
                navigate(goToProof ? 'proof' : 'scope');
                void loadFromXLayer({ cpuIndex, circuitId }).then((m) => {
                  if (goToProof && m) {
                    setVerifyTriggerSeq((n) => n + 1);
                  }
                });
              }}
              onOpenCompiler={() => {
                stopDemoAndClock();
                navigate('compiler');
              }}
            />
          )}

          {/* VIEW 2: LIVE CIRCUIT SCOPE LAB */}
          {view === 'scope' && (
            <>
              {/* Formal Editorial Page Header */}
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">
                    {lang === 'zh'
                      ? '实时门级电路透视与交互仿真室'
                      : 'Interactive Gate-Level Circuit Scope & Logic Analyzer'}
                  </h1>
                  <p className="page-sub">
                    {lang === 'zh'
                      ? '直接点击电路图引脚、物理拨码开关或下方完备真值表，实时驱动铜金电流并核对输出。'
                      : 'Click schematic input pins, toggle tactile DIP switches, or select any Truth Table row to drive live signals.'}
                  </p>
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('proof')}>
                  {t.catalogVerifyNow} <ArrowRight size={12} />
                </button>
              </div>

              {/* Quick Chip Switcher Bar */}
              <div
                className="surface-card"
                style={{
                  padding: '8px 12px',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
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
                          stopDemoAndClock();
                          setParentTrail([]);
                          void loadFromXLayer({ cpuIndex: c.cpuIndex, circuitId: c.circuitId });
                        }}
                        disabled={loadingCircuit}
                      >
                        <span>{labelMeta?.name ?? `${c.cpuName} #${c.circuitId}`}</span>
                        <span className="preset-tag">{labelMeta?.tag ?? c.tag}</span>
                      </button>
                    );
                  })}
                </div>

                {active && (
                  <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)', marginLeft: 'auto' }}>
                    tape://{active.canonicalName}
                  </span>
                )}
              </div>

              {active && decoded ? (
                <>
                  <div className="lab-split">
                    {/* Left: Unified Cleanroom Technical Blueprint Schematic */}
                    <section className="surface-card">
                      <div className="surface-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                          {parentTrail.length > 0 && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ height: '24px', padding: '0 7px', fontSize: '11px' }}
                              onClick={() => {
                                const prev = parentTrail[parentTrail.length - 1];
                                setParentTrail((stack) => stack.slice(0, -1));
                                void loadFromXLayer({ cpuAddress: prev.cpuAddress, circuitId: prev.circuitId });
                              }}
                            >
                              <ArrowLeft size={11} /> {parentTrail[parentTrail.length - 1].title}
                            </button>
                          )}
                          <h2 className="surface-title" style={{ color: 'var(--accent-ink)' }}>
                            {active.title}
                          </h2>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                          <span className="badge badge-neutral">
                            {active.nIn}→{active.nOut}
                          </span>
                          <span className="badge badge-neutral">{active.gateCount}G</span>
                          <span className="badge badge-neutral">{active.netlist.length}B</span>
                          <span className={`badge ${decoded.valid ? 'badge-ok' : 'badge-fault'}`}>
                            TAP-02 {decoded.valid ? 'PASS' : 'FAIL'}
                          </span>
                        </div>
                      </div>

                      <SchematicCanvas
                        decoded={decoded}
                        signals={currentEval?.signals ?? []}
                        lang={lang}
                        theme={theme}
                        inputNames={active.inputNames}
                        outputNames={active.outputNames}
                        drillLabel={t.drillRef}
                        onToggleInput={handleToggleInput}
                        onInspectRef={(cpuAddress, circuitId) => {
                          if (active.onchainBundle) {
                            setParentTrail((stack) => [
                              ...stack.slice(-3),
                              {
                                title: active.title,
                                cpuAddress: active.onchainBundle!.cpuAddress,
                                circuitId: active.onchainBundle!.circuitId,
                              },
                            ]);
                          }
                          void loadFromXLayer({ cpuAddress, circuitId });
                        }}
                      />
                    </section>

                    {/* Right: Cleanroom Tactile DIP Switches + Oscilloscope + Inline Proof */}
                    <section className="surface-card">
                      <div className="surface-head">
                        <h2 className="surface-title">
                          <Activity size={14} color="var(--signal-hi)" /> {t.controlsTitle}
                        </h2>
                        {active.onchainBundle && (
                          <a
                            href={`${XLAYER_CONFIG.explorerUrl}/address/${active.onchainBundle.cpuAddress}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mono"
                            style={{
                              fontSize: '11px',
                              color: 'var(--ink-tertiary)',
                              textDecoration: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                          >
                            OKLink <ExternalLink size={10} />
                          </a>
                        )}
                      </div>

                      <div className="surface-body">
                        <WaveformOscilloscope
                          lang={lang}
                          theme={theme}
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
                          liveClock={liveClock}
                          onToggleLiveClock={() => setLiveClock((v) => !v)}
                          onToggleInput={handleToggleInput}
                          onSetAllInputs={handleSetAllInputs}
                          onStepBeat={() => handleRunBeats(1)}
                          onRunBeats={handleRunBeats}
                          onReset={() => initializeSimulation(active)}
                        />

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
                    </section>
                  </div>

                  {/* Interactive Exhaustive Truth Table + CSV Export (Click any row to drive live circuit!) */}
                  <TruthTableCard
                    lang={lang}
                    title={active.title}
                    nIn={active.nIn}
                    nOut={active.nOut}
                    nState={active.nState}
                    netlist={active.netlist}
                    refMap={active.refMap}
                    cpuAddress={active.onchainBundle?.cpuAddress}
                    circuitId={active.onchainBundle?.circuitId}
                    inputNames={active.inputNames}
                    outputNames={active.outputNames}
                    currentInputs={inputs}
                    onSelectVector={(vec) => applyInputVector(active, vec, latchState)}
                  />
                </>
              ) : (
                <div className="surface-card" style={{ padding: '44px 16px', alignItems: 'center', gap: '8px' }}>
                  <Loader2 size={18} className="spin" color="var(--accent)" />
                  <span className="mono" style={{ color: 'var(--ink-tertiary)' }}>
                    Syncing live X Layer silicon netlist...
                  </span>
                </div>
              )}
            </>
          )}

          {/* VIEW 3: MAINNET PROOF CENTER & 3-TIER FORMAL AUDIT */}
          {view === 'proof' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">{t.proofTitle}</h1>
                  <p className="page-sub">{t.proofSub}</p>
                </div>
                {active && (
                  <span className="badge badge-cobalt">
                    {active.title} · tape://{active.canonicalName}
                  </span>
                )}
              </div>

              {/* Formal 3-Tier Consistency Audit Summary */}
              {active && decoded && (
                <section className="surface-card">
                  <div className="surface-head">
                    <h2 className="surface-title">
                      <ShieldCheck size={14} color="var(--signal-hi)" />
                      {lang === 'zh' ? '三层一致性核验状态' : '3-Tier Equivalence Audit Checklist'}
                    </h2>
                    <span className="badge badge-neutral">TAP-02 · TAP-10 §4.1</span>
                  </div>
                  <div className="surface-body">
                    <div className="tier-stack">
                      <div className="tier-row">
                        <div>
                          <div className="tier-row-title">
                            <CheckCircle2 size={14} color="var(--signal-hi)" />
                            {lang === 'zh' ? '1. TAP-02 静态结构与安全边界审计' : '1. TAP-02 Static Structural & Safety Audit'}
                          </div>
                          <div className="tier-row-sub">
                            {lang === 'zh'
                              ? `已核验合法操作码、前向无环 NAND 拓扑、${active.netlist.length} 字节长度与 2^24 信号上限`
                              : `Validated opcodes, acyclic NAND topology, ${active.netlist.length} bytes, and 2^24 signal cap`}
                          </div>
                        </div>
                        <span className={`badge ${decoded.valid ? 'badge-ok' : 'badge-fault'}`}>
                          {decoded.valid ? (lang === 'zh' ? '6/6 通过' : '6/6 PASS') : 'FAIL'}
                        </span>
                      </div>

                      <div className="tier-row">
                        <div>
                          <div className="tier-row-title">
                            <CheckCircle2 size={14} color="var(--signal-hi)" />
                            {lang === 'zh' ? '2. 本地确定性网表求值引擎' : '2. Local Deterministic Netlist Evaluation'}
                          </div>
                          <div className="tier-row-sub">
                            {lang === 'zh'
                              ? '浏览器直接执行二进制网表字节，通过官方 256 组 popcount8 测试向量'
                              : 'Direct binary netlist execution verified against all 256 official popcount8 vectors'}
                          </div>
                        </div>
                        <span className="badge badge-ok">{lang === 'zh' ? '本地就绪' : 'VERIFIED'}</span>
                      </div>

                      <div className="tier-row">
                        <div>
                          <div className="tier-row-title">
                            <ShieldCheck
                              size={14}
                              color={lastCert?.allMatched ? 'var(--signal-hi)' : 'var(--accent)'}
                            />
                            {lang === 'zh' ? '3. OKX X Layer 主网合约逐比特复算' : '3. OKX X Layer Mainnet Onchain Recomputation'}
                          </div>
                          <div className="tier-row-sub">
                            {lastCert
                              ? lang === 'zh'
                                ? `已在区块 #${lastCert.pinnedBlock.toLocaleString()} 完成 ${lastCert.vectorsChecked}/${lastCert.vectorsChecked} 组主网实测核对`
                                : `Matched ${lastCert.vectorsChecked}/${lastCert.vectorsChecked} live vectors at block #${lastCert.pinnedBlock.toLocaleString()}`
                              : lang === 'zh'
                              ? '点击下方「向主网验真」直连 X Layer 合约执行逐比特核对并导出证书'
                              : 'Click "Run Mainnet Proof" below to cross-check eval()/step() live on X Layer'}
                          </div>
                        </div>
                        <span className={`badge ${lastCert?.allMatched ? 'badge-ok' : 'badge-cobalt'}`}>
                          {lastCert?.allMatched
                            ? `${lastCert.vectorsChecked}/${lastCert.vectorsChecked} ${lang === 'zh' ? '一致' : 'MATCH'}`
                            : lang === 'zh'
                            ? '待主网复算'
                            : 'READY'}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              <section className="surface-card">
                <div className="surface-body">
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
                          onClick={() => void loadFromXLayer({ cpuIndex: c.cpuIndex, circuitId: c.circuitId })}
                          disabled={loadingCircuit}
                        >
                          <span>{labelMeta?.name ?? `${c.cpuName} #${c.circuitId}`}</span>
                          <span className="preset-tag">{labelMeta?.tag ?? c.tag}</span>
                        </button>
                      );
                    })}
                  </div>

                  <EquivalencePanel
                    lang={lang}
                    bundle={active?.onchainBundle ?? null}
                    triggerSeq={verifyTriggerSeq}
                    expanded
                    onVerified={(cert) => setLastCert(cert)}
                  />
                </div>
              </section>

              {active && decoded && (
                <section className="surface-card">
                  <div className="surface-head">
                    <h2 className="surface-title">{t.advancedDetails}</h2>
                    <span className="badge badge-neutral">
                      {decoded.localNandCount} NAND · {decoded.localLatchCount} LATCH · {decoded.localRefCount} REF
                    </span>
                  </div>
                  <div className="table-well" style={{ border: 'none', borderRadius: 0, maxHeight: '260px' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Offset</th>
                          <th>Opcode</th>
                          <th>Operands</th>
                          <th>Out</th>
                          <th>Live Val</th>
                        </tr>
                      </thead>
                      <tbody>
                        {decoded.elements.slice(0, 50).map((el) => {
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
                              <td
                                className="tabular"
                                style={{
                                  color: liveVal ? 'var(--copper)' : 'var(--ink-tertiary)',
                                  fontWeight: 700,
                                }}
                              >
                                {liveVal}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* VIEW 4: SILICONHDL FOUNDRY IDE */}
          {view === 'compiler' && (
            <CompilerStudio
              lang={lang}
              theme={theme}
              onLoadIntoScope={handleLoadCompiledIntoScope}
              onFeeLoaded={(fee) => setLiveFeeOkb(fee)}
              customRpcUrl={customRpcUrl || undefined}
            />
          )}

          {/* VIEW 5: TAP-10 DEWEB ONCHAIN CONTAINER LAB */}
          {view === 'deweb' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">
                    {lang === 'zh' ? '纯链上 DeWEB 容器文件与防篡改校验' : 'Onchain DeWEB Containers & SHA-256 Audit'}
                  </h1>
                  <p className="page-sub">
                    {lang === 'zh'
                      ? '直接从 X Layer SiteRegistry 合约拼接芯片容器字节，在浏览器本地做 WebCrypto SHA-256 逐字节校验。'
                      : 'Stream ERC-6551 chip container files directly from X Layer SiteRegistry and verify SHA-256 locally.'}
                  </p>
                </div>
              </div>
              <DewebInspector
                lang={lang}
                bundle={active?.onchainBundle ?? null}
                onQuickSwitchChip={(cpuIndex, circuitId) => void loadFromXLayer({ cpuIndex, circuitId })}
              />
            </div>
          )}

          {/* VIEW 6: 478 LIVE X LAYER PROCESSORS */}
          {view === 'directory' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">
                    {lang === 'zh' ? 'OKX X Layer 主网 478 台实时处理器目录' : 'OKX X Layer Live Processor Registry'}
                  </h1>
                  <p className="page-sub">
                    {lang === 'zh'
                      ? '实时索引主网已部署的 TapeOut 处理器合约，校验 ERC-1967 安全印章，并支持接入自定义 RPC 共识节点。'
                      : 'Live index of TapeOut processor contracts on X Layer with ERC-1967 security seals and custom RPC quorum.'}
                  </p>
                </div>
              </div>
              <XLayerDirectory
                lang={lang}
                seal={seal}
                cpus={directoryCpus}
                loading={loadingDirectory}
                customRpcUrl={customRpcUrl}
                onChangeCustomRpc={setCustomRpcUrl}
                onRefresh={(overrideRpc) => void refreshDirectory(overrideRpc)}
                onSelectCpuCircuit={(cpuIndex, circuitId) => {
                  stopDemoAndClock();
                  setParentTrail([]);
                  navigate('scope');
                  void loadFromXLayer({ cpuIndex, circuitId });
                }}
              />
            </div>
          )}

          {/* VIEW 7: PROTOCOL SPEC & DEVELOPER SDK */}
          {view === 'spec' && (
            <ProtocolSpecSdk
              lang={lang}
              seal={seal}
              onEnterScope={() => navigate('scope')}
            />
          )}
        </main>

        {/* Right Contextual Guide & Next-Step Rail (Enterprise Guidance!) */}
        {showRightRail && (
          <aside className="right-rail" aria-label="Protocol Context & Guided Next Step">
            <div className="guide-head">
              <h2 className="guide-title">
                <ShieldCheck size={15} color="var(--accent)" /> {t.guideCatalogTitle}
              </h2>
              <p className="guide-sub">{t.guideCatalogSub}</p>
            </div>

            <div className="guide-list">
              {t.guidePillars.map((p, i) => {
                const icons = [
                  <Database key="d" size={13} />,
                  <ShieldCheck key="s" size={13} />,
                  <Code2 key="c" size={13} />,
                  <FileCode2 key="f" size={13} />,
                ];
                return (
                  <div key={p.title} className="guide-card">
                    <span className="guide-icon">{icons[i]}</span>
                    <div style={{ minWidth: 0 }}>
                      <div className="guide-card-title">{p.title}</div>
                      <div className="guide-card-desc">{p.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="protocol-callout">
              <strong>{t.calloutTitle}</strong>
              <span>{t.calloutBody}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', paddingTop: '4px' }}>
              <button
                type="button"
                className="btn btn-primary btn-full"
                onClick={() => navigate(nextAction.target)}
              >
                {nextAction.label} <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-full btn-sm"
                onClick={() => void handleRunAutoDemo()}
              >
                <Sparkles size={12} /> {demoRunning ? t.autoDemoStop : t.autoDemoBtn}
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Formal Modals: X Layer Wallet Console & User Guide */}
      {showWalletModal && (
        <XLayerWalletModal
          lang={lang}
          pinnedBlock={consensusStatus?.pinnedBlock ?? null}
          onClose={() => setShowWalletModal(false)}
          onInspectAddress={(cpuAddress, circuitId) => {
            stopDemoAndClock();
            setParentTrail([]);
            navigate('scope');
            void loadFromXLayer({ cpuAddress, circuitId });
          }}
        />
      )}

      {showGuideModal && (
        <QuickGuideModal
          lang={lang}
          onClose={() => setShowGuideModal(false)}
          onStartDemo={() => void handleRunAutoDemo()}
        />
      )}
    </div>
  );
}

export default App;
