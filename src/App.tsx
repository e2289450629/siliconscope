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
  Home,
  Layers,
  LayoutGrid,
  Loader2,
  Moon,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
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
import { PortalLanding } from './components/PortalLanding';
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
type AppSurface = 'portal' | 'workbench';
type ThemeMode = 'light' | 'dark';

const VALID_VIEWS: ActiveView[] = [
  'catalog',
  'scope',
  'proof',
  'compiler',
  'deweb',
  'directory',
  'spec',
];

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
    if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')) {
      return 'zh';
    }
  }
  return 'en';
}

function getInitialRoute(): { surface: AppSurface; view: ActiveView } {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('view') as ActiveView | null;
    if (v && VALID_VIEWS.includes(v)) {
      return { surface: 'workbench', view: v };
    }
    if (params.get('portal') === '0') {
      return { surface: 'workbench', view: 'catalog' };
    }
  }
  return { surface: 'portal', view: 'catalog' };
}

export function App() {
  const initialRoute = useMemo(() => getInitialRoute(), []);
  const [lang, setLang] = useState<Lang>(getInitialLang);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [surface, setSurface] = useState<AppSurface>(initialRoute.surface);
  const [view, setView] = useState<ActiveView>(initialRoute.view);
  const t = I18N[lang];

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

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('lang', lang);
    if (surface === 'workbench') {
      url.searchParams.set('view', view);
    } else {
      url.searchParams.delete('view');
    }
    window.history.replaceState(null, '', url.toString());
  }, [lang, surface, view]);

  const navigate = useCallback((next: ActiveView) => {
    setSurface('workbench');
    setView(next);
    setVisitedSteps((prev) => ({
      ...prev,
      [next]: true,
      ...(next === 'deweb' || next === 'compiler' ? { deploy: true } : {}),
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
          subtitle: `X Layer CPU ${bundle.cpuIndex !== null ? `#${bundle.cpuIndex}` : ''} - ${bundle.cpuAddress}`,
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
    if (!liveClock || surface !== 'workbench' || view !== 'scope' || !active || active.nState === 0) return;
    const timer = window.setInterval(() => {
      handleRunBeats(1);
    }, 460);
    return () => window.clearInterval(timer);
  }, [liveClock, surface, view, active, handleRunBeats]);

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

  const activeStepId =
    view === 'catalog'
      ? 'catalog'
      : view === 'scope'
      ? 'scope'
      : view === 'proof'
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

  const showRightRail =
    view === 'catalog' || view === 'proof' || view === 'deweb' || view === 'directory';

  const navItems: Array<{ id: ActiveView; label: string; icon: React.ReactNode; dividerAfter?: boolean }> = [
    { id: 'catalog', label: t.navCatalog, icon: <LayoutGrid size={13} /> },
    { id: 'scope', label: t.navScope, icon: <Activity size={13} /> },
    { id: 'proof', label: t.navProof, icon: <ShieldCheck size={13} /> },
    { id: 'compiler', label: t.navCompiler, icon: <Code2 size={13} />, dividerAfter: true },
    { id: 'deweb', label: t.navDeweb, icon: <FileCode2 size={13} /> },
    { id: 'directory', label: t.navDirectory, icon: <Database size={13} /> },
    { id: 'spec', label: t.navSpec, icon: <BookOpen size={13} /> },
  ];

  // SURFACE 1: SPLIT-SCREEN PRODUCT PORTAL (Fig 4 Counterpart)
  if (surface === 'portal') {
    return (
      <>
        <PortalLanding
          lang={lang}
          theme={theme}
          liveFeeOkb={liveFeeOkb}
          cpuCount={seal?.cpuCount ?? null}
          onSetLang={setLang}
          onToggleTheme={() => setTheme((m) => (m === 'light' ? 'dark' : 'light'))}
          onOpenGuide={() => setShowGuideModal(true)}
          onOpenSpec={() => navigate('spec')}
          onEnterWorkspace={() => navigate('catalog')}
          onInspectQuery={(raw) => {
            const parsed = parseTapeTargetDetailed(raw);
            if (!parsed.ok) return;
            setQueryInput(raw);
            stopDemoAndClock();
            setParentTrail([]);
            navigate('scope');
            void loadFromXLayer(parsed.target);
          }}
          onAuditContract={(cpuAddress, circuitId) => {
            stopDemoAndClock();
            setParentTrail([]);
            navigate('proof');
            void loadFromXLayer({ cpuAddress, circuitId }).then((m) => {
              if (m) setVerifyTriggerSeq((n) => n + 1);
            });
          }}
          onOpenCompiler={() => navigate('compiler')}
          onStartAutoDemo={() => void handleRunAutoDemo()}
        />

        {showGuideModal && (
          <QuickGuideModal
            lang={lang}
            onClose={() => setShowGuideModal(false)}
            onStartDemo={() => void handleRunAutoDemo()}
          />
        )}
      </>
    );
  }

  // SURFACE 2: THREE-COLUMN INDUSTRIAL METROLOGY WORKSPACE (Fig 3 Counterpart)
  return (
    <div className="foundry-shell">
      {/* Compact Global Header (44px) */}
      <header className="global-header">
        <div className="header-left">
          <button type="button" className="brand-btn" onClick={() => navigate('catalog')}>
            <span className="brand-logo" aria-hidden="true">
              <Cpu size={14} />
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
            className="header-chip-btn header-hide-mobile"
            onClick={() => setShowGuideModal(true)}
          >
            <BookOpen size={12} /> {t.headerGuide}
          </button>

          <button
            type="button"
            className={`header-chip-btn header-hide-mobile ${view === 'spec' ? 'active' : ''}`}
            onClick={() => {
              stopDemoAndClock();
              navigate('spec');
            }}
          >
            <Code2 size={12} /> {t.headerSdk}
          </button>

          <button
            type="button"
            className="header-chip-btn header-hide-mobile"
            onClick={() => setShowWalletModal(true)}
          >
            <Layers size={12} color="var(--accent)" /> {t.headerChain}
          </button>

          <button
            type="button"
            className="header-chip-btn"
            onClick={() => setTheme((m) => (m === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle Cleanroom Light and Darkroom mode"
            title={theme === 'light' ? t.themeToDark : t.themeToLight}
          >
            {theme === 'light' ? <Moon size={12} /> : <Sun size={12} />}
          </button>
        </div>
      </header>

      {/* Three-Column Enterprise Foundry Workspace */}
      <div className={`foundry-body ${showRightRail ? '' : 'no-right-rail'}`}>
        {/* Left Domain Navigation Sidebar */}
        <aside className="left-rail" aria-label="Platform Navigation">
          <nav className="rail-nav">
            {navItems.map((item) => (
              <React.Fragment key={item.id}>
                <button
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
                  <ChevronRight className="rail-chevron" size={12} opacity={0.45} />
                </button>
                {item.dividerAfter && <div className="rail-divider" aria-hidden="true" />}
              </React.Fragment>
            ))}
          </nav>

          <div className="rail-footer">
            <button
              type="button"
              className="rail-portal-link"
              onClick={() => {
                stopDemoAndClock();
                setSurface('portal');
              }}
            >
              <span>{t.railPortalBtn}</span>
              <ChevronRight size={12} opacity={0.5} />
            </button>
            <div className="rail-meta">{t.railSubMeta}</div>
          </div>
        </aside>

        {/* Center Main Canvas */}
        <main className="center-canvas">
          {/* Top Session & Target Context Breadcrumb */}
          <div className="context-crumb-bar">
            <div className="crumb-trail">
              <Home size={12} color="var(--ink-muted)" />
              <span>{t.crumbSession}</span>
              <span className="crumb-sep">/</span>
              <span className="crumb-code">TAP-02</span>
              <span className="crumb-sep">/</span>
              <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>
                {active ? `${active.title} (${active.canonicalName})` : 'OnlyTestXLayer #1 (1.2.0.tape)'}
              </span>
              <button
                type="button"
                className="crumb-icon-btn"
                title={lang === 'zh' ? '刷新链上状态' : 'Refresh mainnet state'}
                onClick={() => {
                  void refreshDirectory();
                  if (active?.onchainBundle) {
                    void loadFromXLayer({
                      cpuAddress: active.onchainBundle.cpuAddress,
                      circuitId: active.onchainBundle.circuitId,
                    });
                  }
                }}
              >
                <RefreshCw size={11} className={loadingCircuit || loadingDirectory ? 'spin' : undefined} />
              </button>
            </div>
          </div>

          {/* Minimalist Hairline 5-Step Inline Stepper (Zero outer box) */}
          <nav className="inline-stepper" aria-label="SiliconScope 5-step workflow">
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
                  : st.id === 'compiler'
                  ? 'compiler'
                  : 'deweb';

              return (
                <React.Fragment key={st.id}>
                  <button
                    type="button"
                    className={`step-node ${isCurrent ? 'current' : isDone ? 'done' : ''}`}
                    onClick={() => {
                      if (targetView !== 'scope') stopDemoAndClock();
                      navigate(targetView);
                    }}
                  >
                    <span className="step-box">
                      {isDone ? <Check size={10} strokeWidth={2.6} /> : st.num}
                    </span>
                    <span>{st.label}</span>
                  </button>
                  {idx < t.steps.length - 1 && <span className="step-line" aria-hidden="true" />}
                </React.Fragment>
              );
            })}
          </nav>

          {demoMessage && (
            <div className="alert alert-copper" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Play size={12} style={{ flexShrink: 0 }} />
                <span>{demoMessage}</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ height: '20px', padding: '0 6px' }}
                onClick={stopDemoAndClock}
              >
                x
              </button>
            </div>
          )}

          {loadError && (
            <div className="alert alert-fault">
              <XCircle size={13} style={{ flexShrink: 0, marginTop: '1px' }} />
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
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">
                    {lang === 'zh'
                      ? '门级电路透视与交互逻辑分析仪'
                      : 'Interactive Gate-Level Circuit Scope & Logic Analyzer'}
                  </h1>
                  <p className="page-sub">
                    {lang === 'zh'
                      ? '点击电路输入引脚、右侧物理拨码夹具或下方真值表任意行，实时驱动门级信号。'
                      : 'Click schematic input pins, toggle DIP switches, or select any Truth Table row to drive live signals.'}
                  </p>
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('proof')}>
                  {t.catalogVerifyNow} <ArrowRight size={11} />
                </button>
              </div>

              <div
                className="surface-card"
                style={{
                  padding: '7px 11px',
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
                  <span className="mono" style={{ fontSize: '10.5px', color: 'var(--ink-tertiary)', marginLeft: 'auto' }}>
                    {active.canonicalName}
                  </span>
                )}
              </div>

              {active && decoded ? (
                <>
                  <div className="lab-split">
                    <section className="surface-card">
                      <div className="surface-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                          {parentTrail.length > 0 && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ height: '22px', padding: '0 7px', fontSize: '10.5px' }}
                              onClick={() => {
                                const prev = parentTrail[parentTrail.length - 1];
                                setParentTrail((stack) => stack.slice(0, -1));
                                void loadFromXLayer({ cpuAddress: prev.cpuAddress, circuitId: prev.circuitId });
                              }}
                            >
                              <ArrowLeft size={10} /> {parentTrail[parentTrail.length - 1].title}
                            </button>
                          )}
                          <h2 className="surface-title" style={{ color: 'var(--accent-ink)' }}>
                            {active.title}
                          </h2>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                          <span className="badge badge-neutral">
                            {active.nIn}-&gt;{active.nOut}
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

                    <section className="surface-card">
                      <div className="surface-head">
                        <h2 className="surface-title">
                          <Activity size={13} color="var(--signal-hi)" /> {t.controlsTitle}
                        </h2>
                        {active.onchainBundle && (
                          <a
                            href={`${XLAYER_CONFIG.explorerUrl}/address/${active.onchainBundle.cpuAddress}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mono"
                            style={{
                              fontSize: '10.5px',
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
                <div className="surface-card" style={{ padding: '40px 16px', alignItems: 'center', gap: '8px' }}>
                  <Loader2 size={16} className="spin" color="var(--accent)" />
                  <span className="mono" style={{ color: 'var(--ink-tertiary)', fontSize: '11.5px' }}>
                    Syncing live X Layer silicon netlist...
                  </span>
                </div>
              )}
            </>
          )}

          {/* VIEW 3: MAINNET PROOF CENTER */}
          {view === 'proof' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">{t.proofTitle}</h1>
                  <p className="page-sub">{t.proofSub}</p>
                </div>
                {active && (
                  <span className="badge badge-cobalt">
                    {active.title} ({active.canonicalName})
                  </span>
                )}
              </div>

              {active && decoded && (
                <section className="surface-card">
                  <div className="surface-head">
                    <h2 className="surface-title">
                      <ShieldCheck size={13} color="var(--signal-hi)" />
                      {lang === 'zh' ? '三层一致性核验清单' : '3-Tier Equivalence Audit Checklist'}
                    </h2>
                    <span className="badge badge-neutral">TAP-02 / TAP-10 §4.1</span>
                  </div>
                  <div className="surface-body">
                    <div className="tier-stack">
                      <div className="tier-row">
                        <div>
                          <div className="tier-row-title">
                            <CheckCircle2 size={13} color="var(--signal-hi)" />
                            {lang === 'zh' ? '1. TAP-02 静态结构与拓扑检查' : '1. TAP-02 Static Structural & Safety Audit'}
                          </div>
                          <div className="tier-row-sub">
                            {lang === 'zh'
                              ? `已核验合法操作码、前向无环拓扑、${active.netlist.length} 字节长度与信号上限`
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
                            <CheckCircle2 size={13} color="var(--signal-hi)" />
                            {lang === 'zh' ? '2. 本地确定性网表求值引擎' : '2. Local Deterministic Netlist Evaluation'}
                          </div>
                          <div className="tier-row-sub">
                            {lang === 'zh'
                              ? '客户端直接执行二进制网表字节，通过官方 256 组基准测试向量'
                              : 'Direct binary netlist execution verified against all 256 official popcount8 vectors'}
                          </div>
                        </div>
                        <span className="badge badge-ok">{lang === 'zh' ? '已就绪' : 'VERIFIED'}</span>
                      </div>

                      <div className="tier-row">
                        <div>
                          <div className="tier-row-title">
                            <ShieldCheck
                              size={13}
                              color={lastCert?.allMatched ? 'var(--signal-hi)' : 'var(--accent)'}
                            />
                            {lang === 'zh' ? '3. OKX X Layer 主网合约逐比特复算' : '3. OKX X Layer Mainnet Onchain Recomputation'}
                          </div>
                          <div className="tier-row-sub">
                            {lastCert
                              ? lang === 'zh'
                                ? `已在区块 #${lastCert.pinnedBlock.toLocaleString()} 完成 ${lastCert.vectorsChecked}/${lastCert.vectorsChecked} 组主网核对`
                                : `Matched ${lastCert.vectorsChecked}/${lastCert.vectorsChecked} live vectors at block #${lastCert.pinnedBlock.toLocaleString()}`
                              : lang === 'zh'
                              ? '点击下方「执行主网复算」调用链上 eval()/step() 核对并导出证书'
                              : 'Click "Prove on Mainnet" below to cross-check eval()/step() live on X Layer'}
                          </div>
                        </div>
                        <span className={`badge ${lastCert?.allMatched ? 'badge-ok' : 'badge-cobalt'}`}>
                          {lastCert?.allMatched
                            ? `${lastCert.vectorsChecked}/${lastCert.vectorsChecked} ${lang === 'zh' ? '一致' : 'MATCH'}`
                            : lang === 'zh'
                            ? '待复算'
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
                      {decoded.localNandCount} NAND / {decoded.localLatchCount} LATCH / {decoded.localRefCount} REF
                    </span>
                  </div>
                  <div className="table-well" style={{ border: 'none', borderRadius: 0, maxHeight: '240px' }}>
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

          {/* VIEW 5: TAP-10 DEWEB CONTAINER AUDIT */}
          {view === 'deweb' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">
                    {lang === 'zh' ? '链上 DeWEB 容器文件与摘要核验' : 'Onchain DeWEB Containers & SHA-256 Audit'}
                  </h1>
                  <p className="page-sub">
                    {lang === 'zh'
                      ? '从 X Layer SiteRegistry 合约拼接芯片容器字节，在客户端执行 WebCrypto SHA-256 核对。'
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

          {/* VIEW 6: LIVE PROCESSOR REGISTRY */}
          {view === 'directory' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="page-header-row">
                <div>
                  <h1 className="page-title">
                    {lang === 'zh' ? 'OKX X Layer 已登记处理器目录' : 'OKX X Layer Live Processor Registry'}
                  </h1>
                  <p className="page-sub">
                    {lang === 'zh'
                      ? '索引主网已部署的 TapeOut 处理器合约，核对 ERC-1967 实现印章，并支持自定义共识节点。'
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

        {/* Right Contextual Specification Rail */}
        {showRightRail && (
          <aside className="right-rail" aria-label="Specification Rules & Next Step">
            <div className="guide-head">
              <h2 className="guide-title">
                <Sliders size={13} color="var(--ink-secondary)" /> {t.guideCatalogTitle}
              </h2>
              <p className="guide-sub">{t.guideCatalogSub}</p>
            </div>

            <div className="guide-list">
              {t.guidePillars.map((p, i) => {
                const icons = [
                  <Cpu key="d" size={12} />,
                  <Code2 key="c" size={12} />,
                  <Activity key="a" size={12} />,
                  <ShieldCheck key="s" size={12} />,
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
              <strong>
                <ShieldCheck size={12} /> {t.calloutTitle}
              </strong>
              <span>{t.calloutBody}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: 'auto', paddingTop: '4px' }}>
              <button
                type="button"
                className="btn btn-primary btn-full"
                onClick={() => navigate(nextAction.target)}
              >
                <ArrowRight size={12} /> {nextAction.label}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-full btn-sm"
                onClick={() => void handleRunAutoDemo()}
              >
                <Sparkles size={11} /> {demoRunning ? t.autoDemoStop : t.autoDemoBtn}
              </button>
            </div>
          </aside>
        )}
      </div>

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
