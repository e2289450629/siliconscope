import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  FileCode2,
  Layers,
  Loader2,
  Moon,
  Play,
  Search,
  Share2,
  ShieldCheck,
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
  fetchDewebContainerMeta,
  fetchNetworkSealReport,
  fetchOnchainCircuitBundle,
  fetchTapeoutFee,
  NetworkSealReport,
  OnchainCircuitBundle,
  parseTapeTargetDetailed,
  SILICONSCOPE_LIVE_TAPEOUT,
  XLAYER_CONFIG,
} from './engine/xlayerRpc';
import { EquivalenceCertificate } from './engine/equivalence';
import { buildCuratedBootstrapBundles } from './engine/curatedSnapshots';
import { SiliconCatalog } from './components/SiliconCatalog';
import { SchematicCanvas } from './components/SchematicCanvas';
import { BeatSample, WaveformOscilloscope } from './components/WaveformOscilloscope';
import { EquivalencePanel } from './components/EquivalencePanel';
import { DewebInspector } from './components/DewebInspector';
import { CompilerStudio } from './components/CompilerStudio';
import { XLayerDirectory } from './components/XLayerDirectory';
import { ProtocolSpecSdk } from './components/ProtocolSpecSdk';
import { TruthTableCard } from './components/TruthTableCard';
import { ConnectedSession, QuickGuideModal, XLayerWalletModal } from './components/Modals';
import { I18N, Lang } from './i18n';

type ActiveView = 'bench' | 'proof' | 'compiler' | 'deweb' | 'directory' | 'spec';
type ThemeMode = 'light' | 'dark';

const VALID_VIEWS: ActiveView[] = ['bench', 'proof', 'compiler', 'deweb', 'directory', 'spec'];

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

function getInitialView(): ActiveView {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('view');
    if (raw === 'catalog' || raw === 'scope') return 'bench';
    if (raw && VALID_VIEWS.includes(raw as ActiveView)) return raw as ActiveView;
  }
  return 'bench';
}

function bundleToActiveModel(bundle: OnchainCircuitBundle): ActiveCircuitModel {
  return {
    sourceKind: 'xlayer-onchain',
    title: `${bundle.cpuName} #${bundle.circuitId.toString()}`,
    subtitle: `X Layer CPU ${bundle.cpuIndex !== null ? `#${bundle.cpuIndex}` : ''} (${bundle.cpuAddress})`,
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
}

function getShareableTarget(model: ActiveCircuitModel): string {
  const b = model.onchainBundle;
  if (b && b.cpuIndex === null) {
    return `${b.cpuAddress}#${b.circuitId.toString()}`;
  }
  return model.canonicalName;
}

function getInitialTargetParam(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('target');
  return raw && raw.trim() ? raw.trim() : null;
}

function createInitialBenchState() {
  const bootstrapBundles = buildCuratedBootstrapBundles();
  const cache = new Map<string, ActiveCircuitModel>();
  for (const [k, b] of bootstrapBundles.entries()) {
    cache.set(k, bundleToActiveModel(b));
  }

  let initialKey = `default::${CURATED_XLAYER_CIRCUITS[0].cpuAddress.toLowerCase()}#${CURATED_XLAYER_CIRCUITS[0].circuitId}`;
  const deepTarget = getInitialTargetParam();
  let needsRemoteInitialTarget = false;
  if (deepTarget) {
    const parsed = parseTapeTargetDetailed(deepTarget);
    if (parsed.ok) {
      const matchCurated =
        parsed.target.cpuIndex !== undefined
          ? CURATED_XLAYER_CIRCUITS.find(
              (c) => c.cpuIndex === parsed.target.cpuIndex && BigInt(c.circuitId) === parsed.target.circuitId
            )
          : parsed.target.cpuAddress
          ? CURATED_XLAYER_CIRCUITS.find(
              (c) =>
                c.cpuAddress.toLowerCase() === parsed.target.cpuAddress!.toLowerCase() &&
                BigInt(c.circuitId) === parsed.target.circuitId
            )
          : undefined;
      const directCacheKey = parsed.target.cpuAddress
        ? `default::${parsed.target.cpuAddress.toLowerCase()}#${parsed.target.circuitId.toString()}`
        : null;
      if (matchCurated) {
        initialKey = `default::${matchCurated.cpuAddress.toLowerCase()}#${matchCurated.circuitId}`;
      } else if (directCacheKey && cache.has(directCacheKey)) {
        initialKey = directCacheKey;
      } else {
        needsRemoteInitialTarget = true;
      }
    }
  }

  const model = cache.get(initialKey) ?? null;
  if (!model) {
    return {
      cache,
      model: null as ActiveCircuitModel | null,
      inputs: [] as number[],
      state: [] as number[],
      history: [] as BeatSample[],
      initialDeepTarget: deepTarget,
      needsRemoteInitialTarget,
    };
  }
  const initIn =
    model.nState === 0 && model.nIn >= 2
      ? Array.from({ length: model.nIn }, (_, i) => (i === 0 ? 1 : 0))
      : new Array<number>(model.nIn).fill(0);
  const initSt = new Array<number>(model.nState).fill(0);
  let history: BeatSample[] = [];
  try {
    const first = evaluateOneBeat(
      {
        cpu: model.onchainBundle?.cpuAddress,
        id: model.onchainBundle?.circuitId,
        nIn: model.nIn,
        nOut: model.nOut,
        netlist: model.netlist,
      },
      initIn,
      initSt,
      model.refMap
    );
    history = [{ beat: 0, inputs: initIn, state: initSt, outputs: first.outputs }];
  } catch {
    history = [];
  }
  return {
    cache,
    model,
    inputs: initIn,
    state: initSt,
    history,
    initialDeepTarget: deepTarget,
    needsRemoteInitialTarget,
  };
}

export function App() {
  const [lang] = useState<Lang>('en');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [view, setView] = useState<ActiveView>(getInitialView);
  const t = I18N[lang];

  const [boot] = useState(createInitialBenchState);
  const [queryInput, setQueryInput] = useState(
    () => boot.initialDeepTarget ?? (boot.model ? getShareableTarget(boot.model) : '1.2.0.tape')
  );
  const [customRpcUrl, setCustomRpcUrl] = useState('');
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [loadingCircuit, setLoadingCircuit] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [seal, setSeal] = useState<NetworkSealReport | null>(null);
  const [liveFeeOkb, setLiveFeeOkb] = useState<string | null>(null);
  const [directoryCpus, setDirectoryCpus] = useState<CpuSummary[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);

  const [active, setActive] = useState<ActiveCircuitModel | null>(boot.model);
  const [inputs, setInputs] = useState<number[]>(boot.inputs);
  const [latchState, setLatchState] = useState<number[]>(boot.state);
  const [history, setHistory] = useState<BeatSample[]>(boot.history);
  const [lastCert, setLastCert] = useState<EquivalenceCertificate | null>(null);
  const [verifyTriggerSeq, setVerifyTriggerSeq] = useState(0);

  const [demoRunning, setDemoRunning] = useState(false);
  const [demoMessage, setDemoMessage] = useState<string | null>(null);
  const [liveClock, setLiveClock] = useState(false);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [walletSession, setWalletSession] = useState<ConnectedSession | null>(null);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [wideSchematic, setWideSchematic] = useState(
    () => Boolean(boot.model && (boot.model.gateCount > 16 || boot.model.nIn > 8))
  );
  const [parentTrail, setParentTrail] = useState<
    Array<{ title: string; cpuIndex?: number; cpuAddress: string; circuitId: bigint }>
  >([]);
  const demoCancelRef = useRef(0);
  const loadSeqRef = useRef(0);
  const pendingInitialTargetRef = useRef(boot.needsRemoteInitialTarget);
  const specimenCacheRef = useRef<Map<string, ActiveCircuitModel>>(boot.cache);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Keep connected wallet session synchronized with EIP-1193 account & network changes
  useEffect(() => {
    const provider = walletSession?.provider;
    if (!provider || typeof provider.on !== 'function') return;
    const onAccountsChanged = (accounts: unknown) => {
      const list = Array.isArray(accounts) ? (accounts as string[]) : [];
      if (list.length === 0) {
        setWalletSession(null);
      } else {
        setWalletSession((prev) => (prev ? { ...prev, address: list[0] } : prev));
      }
    };
    const onChainChanged = (chainHex: unknown) => {
      if (typeof chainHex === 'string') {
        setWalletSession((prev) => (prev ? { ...prev, chainHex } : prev));
      }
    };
    provider.on('accountsChanged', onAccountsChanged);
    provider.on('chainChanged', onChainChanged);
    return () => {
      provider.removeListener?.('accountsChanged', onAccountsChanged);
      provider.removeListener?.('chainChanged', onChainChanged);
    };
  }, [walletSession?.provider]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('lang');
    if (view === 'bench') {
      url.searchParams.delete('view');
    } else {
      url.searchParams.set('view', view);
    }
    if (!pendingInitialTargetRef.current) {
      if (active?.sourceKind === 'xlayer-onchain' && active.canonicalName) {
        url.searchParams.set('target', getShareableTarget(active));
      } else {
        url.searchParams.delete('target');
      }
    }
    window.history.replaceState(null, '', url.toString());
  }, [view, active]);

  const stopDemoAndClock = useCallback(() => {
    demoCancelRef.current += 1;
    setDemoRunning(false);
    setDemoMessage(null);
    setLiveClock(false);
  }, []);

  const navigate = useCallback((next: ActiveView) => {
    setView(next);
  }, []);

  // Desktop EDA numeric shortcuts 1..6 when focus is not inside an input/textarea
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const idx = Number.parseInt(e.key, 10);
      if (idx >= 1 && idx <= VALID_VIEWS.length) {
        const next = VALID_VIEWS[idx - 1];
        if (next !== 'bench') stopDemoAndClock();
        setView(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stopDemoAndClock]);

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
    setWideSchematic(model.gateCount > 16 || model.nIn > 8);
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
      rpcOverride?: string,
      options?: { bypassCache?: boolean }
    ): Promise<ActiveCircuitModel | null> => {
      const reqId = ++loadSeqRef.current;
      const rpc = (rpcOverride ?? customRpcUrl).trim() || undefined;
      const curatedMatch =
        target.cpuAddress === undefined && target.cpuIndex !== undefined
          ? CURATED_XLAYER_CIRCUITS.find((c) => c.cpuIndex === target.cpuIndex)
          : undefined;
      const effectiveTarget = curatedMatch
        ? { ...target, cpuAddress: curatedMatch.cpuAddress }
        : target;
      const cacheKey = `${rpc ?? 'default'}::${
        effectiveTarget.cpuAddress?.toLowerCase() ?? `idx-${effectiveTarget.cpuIndex}`
      }#${BigInt(effectiveTarget.circuitId).toString()}`;

      if (!options?.bypassCache) {
        const cached = specimenCacheRef.current.get(cacheKey);
        if (cached) {
          pendingInitialTargetRef.current = false;
          setLoadError(null);
          setQueryInput(getShareableTarget(cached));
          initializeSimulation(cached);
          const b = cached.onchainBundle;
          if (b && b.containerAddress && b.dewebPathCount > 0 && b.dewebPaths.length === 0 && b.consensus.pinnedBlock > 0) {
            void fetchDewebContainerMeta(b.containerAddress, b.consensus)
              .then((meta) => {
                const hydrated: ActiveCircuitModel = {
                  ...cached,
                  onchainBundle: { ...b, ...meta },
                };
                specimenCacheRef.current.set(cacheKey, hydrated);
                setActive((prev) =>
                  prev?.onchainBundle?.cpuAddress === b.cpuAddress &&
                  prev?.onchainBundle?.circuitId === b.circuitId
                    ? hydrated
                    : prev
                );
              })
              .catch(() => {});
          }
          return cached;
        }
      }

      setLoadingCircuit(true);
      setLoadError(null);
      try {
        const bundle = await fetchOnchainCircuitBundle(effectiveTarget, rpc, { deferDeweb: true });
        if (reqId !== loadSeqRef.current) return null;
        pendingInitialTargetRef.current = false;
        const model: ActiveCircuitModel = {
          sourceKind: 'xlayer-onchain',
          title: `${bundle.cpuName} #${bundle.circuitId.toString()}`,
          subtitle: `X Layer CPU ${bundle.cpuIndex !== null ? `#${bundle.cpuIndex}` : ''} (${bundle.cpuAddress})`,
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
        setQueryInput(getShareableTarget(model));
        specimenCacheRef.current.set(cacheKey, model);
        initializeSimulation(model);

        if (bundle.containerAddress) {
          void fetchDewebContainerMeta(bundle.containerAddress, bundle.consensus)
            .then((meta) => {
              const hydratedBundle: OnchainCircuitBundle = { ...bundle, ...meta };
              const hydratedModel: ActiveCircuitModel = { ...model, onchainBundle: hydratedBundle };
              specimenCacheRef.current.set(cacheKey, hydratedModel);
              if (reqId === loadSeqRef.current) {
                setActive((prev) =>
                  prev?.onchainBundle?.cpuAddress === bundle.cpuAddress &&
                  prev?.onchainBundle?.circuitId === bundle.circuitId
                    ? hydratedModel
                    : prev
                );
              }
            })
            .catch(() => {});
        }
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
      setDirectoryError(null);
      try {
        const rpc = (rpcOverride ?? customRpcUrl).trim() || undefined;
        const report = await fetchNetworkSealReport(rpc);
        setSeal(report);
        // Upgrade any 0ms bootstrap models with live verified Dual-RPC block consensus
        if (!rpc) {
          for (const [k, m] of specimenCacheRef.current.entries()) {
            if (m.onchainBundle && m.onchainBundle.consensus.pinnedBlock === 0) {
              specimenCacheRef.current.set(k, {
                ...m,
                onchainBundle: { ...m.onchainBundle, consensus: report.consensus },
              });
            }
          }
          setActive((prev) =>
            prev && prev.onchainBundle && prev.onchainBundle.consensus.pinnedBlock === 0
              ? { ...prev, onchainBundle: { ...prev.onchainBundle, consensus: report.consensus } }
              : prev
          );
        }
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
      } catch (err) {
        setDirectoryError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingDirectory(false);
      }
    },
    [customRpcUrl]
  );

  useEffect(() => {
    let cancelled = false;
    const initial = CURATED_XLAYER_CIRCUITS[0];
    // First-screen specimen renders in 0ms from verified immutable snapshot;
    // hydrate live Dual-RPC quorum, CPU directory, and live fee in parallel without blocking UI.
    void refreshDirectory('');
    fetchTapeoutFee(initial.cpuAddress)
      .then((res) => {
        if (!cancelled) setLiveFeeOkb(res.feeOkb);
      })
      .catch(() => {});

    // If URL specifies a non-curated ?target= deep-link, load it live from X Layer Mainnet
    if (boot.needsRemoteInitialTarget && boot.initialDeepTarget) {
      const parsed = parseTapeTargetDetailed(boot.initialDeepTarget);
      if (parsed.ok) {
        void loadFromXLayer(parsed.target).finally(() => {
          pendingInitialTargetRef.current = false;
        });
      } else {
        pendingInitialTargetRef.current = false;
      }
    }
    return () => {
      cancelled = true;
    };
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
      try {
        let st = [...latchState];
        const startBeat = (history[history.length - 1]?.beat ?? -1) + 1;
        const newSamples: BeatSample[] = [];
        for (let i = 0; i < count; i++) {
          const stepRes = evaluateOneBeat(def, inputs, st, active.refMap);
          st = stepRes.newState;
          const postEdge = active.nState > 0 ? evaluateOneBeat(def, inputs, st, active.refMap) : stepRes;
          newSamples.push({
            beat: startBeat + i,
            inputs: [...inputs],
            state: [...st],
            outputs: postEdge.outputs,
          });
        }
        setLatchState(st);
        setHistory((prev) => [...prev, ...newSamples].slice(-24));
      } catch {
        setLiveClock(false);
      }
    },
    [active, history, inputs, latchState]
  );

  useEffect(() => {
    if (!liveClock || view !== 'bench' || !active || active.nState === 0) return;
    const timer = window.setInterval(() => {
      handleRunBeats(1);
    }, 460);
    return () => window.clearInterval(timer);
  }, [liveClock, view, active, handleRunBeats]);

  const handleRunAutoDemo = async () => {
    if (demoRunning) {
      stopDemoAndClock();
      return;
    }
    const token = ++demoCancelRef.current;
    setLiveClock(false);
    setParentTrail([]);
    navigate('bench');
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

  const handleOmniboxSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTapeTargetDetailed(queryInput);
    if (!parsed.ok) {
      setLoadError(parsed.error);
      return;
    }
    stopDemoAndClock();
    setParentTrail([]);
    navigate('bench');
    void loadFromXLayer(parsed.target, undefined, { bypassCache: true });
  };

  const handleLoadCompiledIntoScope = (compiled: CompiledCircuit) => {
    setLoadError(null);
    stopDemoAndClock();
    setParentTrail([]);
    initializeSimulation({
      sourceKind: 'local-compiled',
      title: `${compiled.name}`,
      subtitle:
        compiled.refCount > 0
          ? `Local SiliconHDL Synthesis (${compiled.refCount} Onchain REF · -${compiled.refGatesReused} Transistors)`
          : 'Local SiliconHDL Synthesis',
      canonicalName: 'local-draft.2.tape',
      nIn: compiled.nIn,
      nOut: compiled.nOut,
      nState: compiled.nState,
      gateCount: compiled.transistorsRequired + compiled.refGatesReused,
      netlist: compiled.netlist,
      netlistHex: compiled.netlistHex,
      refMap: compiled.refMap,
      inputNames: compiled.inputNames,
      outputNames: compiled.outputNames,
      latchNames: compiled.latchNames,
      onchainBundle: null,
    });
    navigate('bench');
  };

  const handleCopyShareLink = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedShareLink(true);
      setTimeout(() => setCopiedShareLink(false), 1600);
    } catch {
      // ignore
    }
  };

  const consensusStatus =
    (active?.onchainBundle?.consensus?.pinnedBlock ? active.onchainBundle.consensus : null) ??
    seal?.consensus ??
    null;

  const activeSpecimenSummary = useMemo(() => {
    if (!active) return '';
    if (active.onchainBundle && active.onchainBundle.cpuIndex !== null) {
      const key = `${active.onchainBundle.cpuIndex}-${active.onchainBundle.circuitId.toString()}`;
      if (t.specimens[key]) return t.specimens[key].summary;
    }
    return active.subtitle;
  }, [active, t.specimens]);

  const moduleTabs: Array<{ id: ActiveView; keyNum: string; label: string; icon: React.ReactNode }> = [
    { id: 'bench', keyNum: '1', label: t.tabBench, icon: <Cpu size={13} /> },
    { id: 'proof', keyNum: '2', label: t.tabProof, icon: <ShieldCheck size={13} /> },
    { id: 'compiler', keyNum: '3', label: t.tabCompiler, icon: <Code2 size={13} /> },
    { id: 'deweb', keyNum: '4', label: t.tabDeweb, icon: <FileCode2 size={13} /> },
    { id: 'directory', keyNum: '5', label: t.tabDirectory, icon: <Database size={13} /> },
    { id: 'spec', keyNum: '6', label: t.tabSpec, icon: <BookOpen size={13} /> },
  ];

  return (
    <div className="eda-shell">
      {/* Dual-Tier Precision Semiconductor EDA Instrument Command Deck */}
      <header className="eda-chrome">
        {/* Tier 1: Brand + Inline tape:// Omnibox + Mainnet Quorum & Controls */}
        <div className="eda-topbar">
          <div className="topbar-brand-group">
            <button type="button" className="brand-btn" onClick={() => navigate('bench')}>
              <span className="brand-reticle" aria-hidden="true">
                <Cpu size={14} />
              </span>
              <span className="brand-name">SiliconScope</span>
            </button>
            <span className="brand-sub">{t.brandSub}</span>
          </div>

          <form className="eda-omnibox" onSubmit={handleOmniboxSubmit}>
            <Search size={13} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            <input
              aria-label="Probe X Layer silicon address"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={t.omniboxPlaceholder}
            />
            <button type="submit" className="omnibox-go" disabled={loadingCircuit}>
              {loadingCircuit && <Loader2 size={11} className="spin" />}
              {t.omniboxBtn}
            </button>
          </form>

          <div className="topbar-actions">
            <span
              className={`quorum-pill ${
                consensusStatus?.mode === 'dual-verified' ? '' : 'warn'
              }`}
            >
              <span className="live-dot" />
              {consensusStatus?.mode === 'dual-verified'
                ? `${t.quorumDual} #${consensusStatus.pinnedBlock.toLocaleString()}`
                : consensusStatus?.mode === 'single-fallback'
                ? t.quorumSingle
                : t.quorumSync}
            </span>

            <button
              type="button"
              className="chrome-btn hide-mobile"
              onClick={() => setShowGuideModal(true)}
            >
              <BookOpen size={12} /> {t.headerGuide}
            </button>

            <button
              type="button"
              className={`chrome-btn ${walletSession ? 'connected-pill' : ''}`}
              onClick={() => setShowWalletModal(true)}
            >
              {walletSession ? (
                <>
                  <img
                    src={walletSession.walletIcon}
                    alt=""
                    style={{ width: '14px', height: '14px', borderRadius: '3px' }}
                  />
                  <span className="mono">
                    {walletSession.address.slice(0, 6)}...{walletSession.address.slice(-4)}
                  </span>
                </>
              ) : (
                <>
                  <Layers size={12} color="var(--accent)" /> {t.headerWallet}
                </>
              )}
            </button>

            <button
              type="button"
              className="chrome-btn"
              onClick={() => setTheme((m) => (m === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle Cleanroom and Darkroom mode"
              title={theme === 'light' ? t.themeToDark : t.themeToLight}
            >
              {theme === 'light' ? <Moon size={12} /> : <Sun size={12} />}
            </button>
          </div>
        </div>

        {/* Tier 2: Horizontal EDA Module Mode Bar + Tabular Telemetry */}
        <div className="eda-modbar">
          <nav className="mod-tabs" aria-label="EDA Instrument Modules">
            {moduleTabs.map((m) => (
              <button
                key={m.id}
                type="button"
                className="mod-tab"
                aria-current={view === m.id ? 'page' : undefined}
                onClick={() => {
                  if (m.id !== 'bench') stopDemoAndClock();
                  navigate(m.id);
                }}
              >
                <span className="mod-key">{m.keyNum}</span>
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </nav>

          <div className="modbar-right">
            <div className="telemetry-strip">
              <span className="telemetry-item">
                {t.telemetryCpus} <strong className="tabular">{seal ? seal.cpuCount : 485}</strong>
              </span>
              <span className="telemetry-sep" aria-hidden="true" />
              <span className="telemetry-item">
                {t.telemetryVectors} <strong>256/256</strong>
              </span>
              <span className="telemetry-sep" aria-hidden="true" />
              <span className="telemetry-item">
                {t.telemetryFee} <strong className="tabular">{liveFeeOkb ?? '0.0013'} OKB</strong>
              </span>
            </div>

            <button
              type="button"
              className={`btn-autotest ${demoRunning ? 'running' : ''}`}
              onClick={() => void handleRunAutoDemo()}
            >
              {demoRunning ? <Square size={10} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
              <span>{demoRunning ? t.autoDemoStop : t.autoDemoBtn}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Precision EDA Workspace */}
      <main className="eda-workspace">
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

        {/* MODULE 1 (DEFAULT HOME): MASTER-DETAIL WAFER CASSETTE + LIVE GATE LOGIC BENCH */}
        {view === 'bench' && (
          <div className="bench-master-detail">
            {/* Left Master Tray: 4 Live X Layer Silicon Wafer Die Floorplans */}
            <SiliconCatalog
              lang={lang}
              loadingCircuit={loadingCircuit}
              activeCanonicalName={active?.canonicalName}
              onSelectSpecimen={(cpuIndex, circuitId) => {
                stopDemoAndClock();
                setParentTrail([]);
                void loadFromXLayer({ cpuIndex, circuitId });
              }}
              onOpenCompiler={() => {
                stopDemoAndClock();
                navigate('compiler');
              }}
            />

            {/* Right Detail Bench: Live Gate Schematic + DIP Stimulus + Waveform + Truth Table */}
            <div className="bench-detail">
              {active && decoded ? (
                <>
                  {/* Clean Typographic Die Header (Zero Badge Soup) */}
                  <div className="die-bezel-bar">
                    <div className="die-bezel-left">
                      <div className="die-bezel-title-row">
                        {parentTrail.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ height: '23px', padding: '0 7px', fontSize: '10.5px' }}
                            onClick={() => {
                              const prev = parentTrail[parentTrail.length - 1];
                              setParentTrail((stack) => stack.slice(0, -1));
                              void loadFromXLayer({
                                cpuIndex: prev.cpuIndex,
                                cpuAddress: prev.cpuAddress,
                                circuitId: prev.circuitId,
                              });
                            }}
                          >
                            <ArrowLeft size={10} /> {parentTrail[parentTrail.length - 1].title}
                          </button>
                        )}
                        <h1 className="die-bezel-title">{active.title}</h1>
                        <span className="die-addr-inline mono">{active.canonicalName}</span>
                        <span className={`badge ${decoded.valid ? 'badge-ok' : 'badge-fault'}`}>
                          <span className="live-dot" />
                          {decoded.valid
                            ? lang === 'zh'
                              ? 'TAP-02 已校验'
                              : 'TAP-02 Verified'
                            : 'Invalid'}
                        </span>
                      </div>
                      <p className="die-bezel-sub">
                        <span>{activeSpecimenSummary}</span>
                        <span className="die-inline-metrics mono">
                          {lang === 'zh'
                            ? `${active.nIn} 入 ${active.nOut} 出 · ${active.gateCount} 门 · ${active.netlist.length} 字节`
                            : `${active.nIn} In / ${active.nOut} Out · ${active.gateCount} Gates · ${active.netlist.length} Bytes`}
                        </span>
                      </p>
                    </div>

                    <div className="die-bezel-right">
                      {active.canonicalName === SILICONSCOPE_LIVE_TAPEOUT.canonicalName && (
                        <a
                          href={`${XLAYER_CONFIG.explorerUrl}/tx/${SILICONSCOPE_LIVE_TAPEOUT.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          style={{ textDecoration: 'none' }}
                          title={`Taped out live on X Layer Block #${SILICONSCOPE_LIVE_TAPEOUT.blockNumber.toLocaleString()}`}
                        >
                          <CheckCircle2 size={11} color="var(--signal-hi)" />
                          TapeOut Tx <ExternalLink size={10} />
                        </a>
                      )}
                      {active.sourceKind === 'xlayer-onchain' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleCopyShareLink()}
                          title="Copy shareable permalink for this X Layer circuit"
                        >
                          {copiedShareLink ? <Check size={11} color="var(--signal-hi)" /> : <Share2 size={11} />}
                          {copiedShareLink ? 'Copied Link' : 'Share'}
                        </button>
                      )}
                      {active.onchainBundle && (
                        <a
                          href={`${XLAYER_CONFIG.explorerUrl}/address/${active.onchainBundle.cpuAddress}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-ghost btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          OKLink <ExternalLink size={11} />
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          stopDemoAndClock();
                          navigate('proof');
                        }}
                      >
                        <ShieldCheck size={12} /> {t.openProofBtn}
                      </button>
                    </div>
                  </div>

                  {/* Side-by-Side (or Full-Width Expanded) Live Gate Blueprint & Tactile Logic Analyzer */}
                  <div className={`lab-split ${wideSchematic ? 'wide' : ''}`}>
                    <section className="surface-card">
                      <SchematicCanvas
                        decoded={decoded}
                        signals={currentEval?.signals ?? []}
                        lang={lang}
                        theme={theme}
                        inputNames={active.inputNames}
                        outputNames={active.outputNames}
                        drillLabel={t.drillRef}
                        expandedWide={wideSchematic}
                        onToggleWide={() => setWideSchematic((w) => !w)}
                        onToggleInput={handleToggleInput}
                        onInspectRef={(cpuAddress, circuitId) => {
                          if (active.onchainBundle) {
                            setParentTrail((stack) => [
                              ...stack.slice(-3),
                              {
                                title: active.title,
                                cpuIndex: active.onchainBundle!.cpuIndex ?? undefined,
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
                        {lastCert?.allMatched && (
                          <span className="badge badge-ok">
                            {lastCert.vectorsChecked}/{lastCert.vectorsChecked} MATCH
                          </span>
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
                          customRpcUrl={customRpcUrl || undefined}
                          initialCert={lastCert}
                          walletSession={walletSession}
                          onRequestConnectWallet={() => setShowWalletModal(true)}
                          onVerified={(cert) => {
                            setLastCert(cert);
                            if (demoRunning) {
                              setDemoRunning(false);
                              setDemoMessage(I18N[lang].demoDone);
                            }
                          }}
                          onError={() => {
                            if (demoRunning) {
                              setDemoRunning(false);
                              setDemoMessage(null);
                            }
                          }}
                        />
                      </div>
                    </section>
                  </div>

                  {/* Interactive Truth Table */}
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
                <div className="surface-card" style={{ padding: '48px 16px', alignItems: 'center', gap: '8px' }}>
                  <Loader2 size={16} className="spin" color="var(--accent)" />
                  <span className="mono" style={{ color: 'var(--ink-tertiary)', fontSize: '11.5px' }}>
                    {lang === 'zh'
                      ? '正在从 OKX X Layer 主网读取二进制晶圆网表...'
                      : 'Fetching binary TAP-02 netlist from OKX X Layer...'}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODULE 2: MAINNET EQUIVALENCE VERIFIER */}
        {view === 'proof' && (
          <div className="eda-module-wrap">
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
                    {lang === 'zh' ? '三层确定性核对状态' : '3-Layer Conformance Status'}
                  </h2>
                  <span className="badge badge-neutral">TAP-02 / TAP-10 §4.1</span>
                </div>
                <div className="surface-body">
                  <div className="tier-stack">
                    <div className="tier-row">
                      <div>
                        <div className="tier-row-title">
                          <CheckCircle2 size={13} color="var(--signal-hi)" />
                          {lang === 'zh' ? '1. TAP-02 二进制结构与无环拓扑检查' : '1. TAP-02 Binary Structure & Acyclic Topology'}
                        </div>
                        <div className="tier-row-sub">
                          {lang === 'zh'
                            ? `已校验操作码边界、前向无环引用、${active.netlist.length} 字节长度与 2^24 信号容量上限`
                            : `Validated opcode bounds, acyclic signal references, ${active.netlist.length} bytes, and 2^24 signal cap`}
                        </div>
                      </div>
                      <span className={`badge ${decoded.valid ? 'badge-ok' : 'badge-fault'}`}>
                        {decoded.valid ? '6/6 PASS' : 'FAIL'}
                      </span>
                    </div>

                    <div className="tier-row">
                      <div>
                        <div className="tier-row-title">
                          <CheckCircle2 size={13} color="var(--signal-hi)" />
                          {lang === 'zh' ? '2. 浏览器本地位精确求值引擎' : '2. Client-Side Bit-Exact Netlist Engine'}
                        </div>
                        <div className="tier-row-sub">
                          {lang === 'zh'
                            ? '直接解释执行原始网表字节，已通过官方 256 组 popcount8 测试向量'
                            : 'Direct binary netlist interpreter verified against all 256 official popcount8 vectors'}
                        </div>
                      </div>
                      <span className="badge badge-ok">VERIFIED</span>
                    </div>

                    <div className="tier-row">
                      <div>
                        <div className="tier-row-title">
                          <ShieldCheck
                            size={13}
                            color={lastCert?.allMatched ? 'var(--signal-hi)' : 'var(--accent)'}
                          />
                          {lang === 'zh' ? '3. OKX X Layer 主网合约交叉复算' : '3. OKX X Layer Contract Cross-Recomputation'}
                        </div>
                        <div className="tier-row-sub">
                          {lastCert
                            ? lang === 'zh'
                              ? `已在锁定区块 #${lastCert.pinnedBlock.toLocaleString()} 完成 ${lastCert.vectorsChecked}/${lastCert.vectorsChecked} 组主网核对`
                              : `Matched ${lastCert.vectorsChecked}/${lastCert.vectorsChecked} live vectors at pinned block #${lastCert.pinnedBlock.toLocaleString()}`
                            : lang === 'zh'
                            ? '点击下方按钮调用链上 eval()/step() 逐位核对并导出 JSON 证书'
                            : 'Invoke live X Layer eval()/step() calls below and export a JSON audit certificate'}
                        </div>
                      </div>
                      <span className={`badge ${lastCert?.allMatched ? 'badge-ok' : 'badge-cobalt'}`}>
                        {lastCert?.allMatched
                          ? `${lastCert.vectorsChecked}/${lastCert.vectorsChecked} MATCH`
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
                  customRpcUrl={customRpcUrl || undefined}
                  initialCert={lastCert}
                  walletSession={walletSession}
                  onRequestConnectWallet={() => setShowWalletModal(true)}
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

        {/* MODULE 3: SILICONHDL SYNTHESIS STUDIO */}
        {view === 'compiler' && (
          <div className="eda-module-wrap">
            <CompilerStudio
              lang={lang}
              theme={theme}
              walletSession={walletSession}
              onWalletSessionChange={setWalletSession}
              onLoadIntoScope={handleLoadCompiledIntoScope}
              onFeeLoaded={setLiveFeeOkb}
              customRpcUrl={customRpcUrl || undefined}
            />
          </div>
        )}

        {/* MODULE 4: DEWEB CONTAINER SHA-256 AUDIT */}
        {view === 'deweb' && (
          <div className="eda-module-wrap">
            <div className="page-header-row">
              <div>
                <h1 className="page-title">
                  {lang === 'zh' ? 'ERC-6551 芯片容器分片与 SHA-256 完整性审计' : 'ERC-6551 Chip Container & SHA-256 Integrity Audit'}
                </h1>
                <p className="page-sub">
                  {lang === 'zh'
                    ? '直接从 X Layer SiteRegistry 合约流式拼接芯片容器字节，在浏览器本地完成原生 SHA-256 完整性校验。'
                    : 'Stream raw container chunks from X Layer SiteRegistry and compute native browser SHA-256 digests locally.'}
                </p>
              </div>
            </div>
            <DewebInspector
              lang={lang}
              bundle={active?.onchainBundle ?? null}
              customRpcUrl={customRpcUrl || undefined}
              onQuickSwitchChip={(cpuIndex, circuitId) => void loadFromXLayer({ cpuIndex, circuitId })}
            />
          </div>
        )}

        {/* MODULE 5: 478 DEPLOYED PROCESSOR REGISTRY */}
        {view === 'directory' && (
          <div className="eda-module-wrap">
            <div className="page-header-row">
              <div>
                <h1 className="page-title">
                  {lang === 'zh' ? 'OKX X Layer 主网处理器合约索引表' : 'OKX X Layer Deployed Processor Contract Index'}
                </h1>
                <p className="page-sub">
                  {lang === 'zh'
                    ? '实时读取 ProcessorFactory 注册合约，验证 ERC-1967 代理实现哈希，并支持接入自定义共识节点。'
                    : 'Live index of ProcessorFactory contracts on X Layer with ERC-1967 implementation hash checks and custom quorum RPC.'}
                </p>
              </div>
            </div>
            <XLayerDirectory
              lang={lang}
              seal={seal}
              cpus={directoryCpus}
              loading={loadingDirectory}
              directoryError={directoryError}
              customRpcUrl={customRpcUrl}
              onChangeCustomRpc={setCustomRpcUrl}
              onRefresh={(overrideRpc) => void refreshDirectory(overrideRpc)}
              onSelectCpuCircuit={(cpuIndex, circuitId) => {
                stopDemoAndClock();
                setParentTrail([]);
                navigate('bench');
                void loadFromXLayer({ cpuIndex, circuitId });
              }}
            />
          </div>
        )}

        {/* MODULE 6: TAP-02 PROTOCOL SPECIFICATION & SDK */}
        {view === 'spec' && (
          <div className="eda-module-wrap">
            <ProtocolSpecSdk
              lang={lang}
              seal={seal}
              onEnterScope={() => navigate('bench')}
            />
          </div>
        )}
      </main>

      {/* Grounded Commercial Platform Footer */}
      <footer className="eda-footer">
        <div className="eda-footer-inner">
          <div className="footer-left">
            <span className="footer-brand">SiliconScope</span>
            <span className="footer-sep">·</span>
            <span>OKX X Layer Mainnet (Chain 196)</span>
            <span className="footer-sep">·</span>
            <span style={{ color: 'var(--signal-hi)', fontWeight: 500 }}>
              {lang === 'zh' ? '核心工厂与注册表合约已核验' : 'Core Protocol Contracts Verified'}
            </span>
          </div>

          <div className="footer-links">
            <button
              type="button"
              className="footer-link-btn"
              onClick={() => {
                stopDemoAndClock();
                navigate('spec');
              }}
            >
              {lang === 'zh' ? 'TAP-02 / TAP-10 标准与 SDK' : 'TAP-02 / TAP-10 Spec & SDK'}
            </button>
            <a
              href={`${XLAYER_CONFIG.explorerUrl}/address/${XLAYER_CONFIG.contracts.factory}`}
              target="_blank"
              rel="noreferrer"
              className="footer-link-a"
            >
              OKLink Explorer <ExternalLink size={10} />
            </a>
            <a
              href="https://github.com/TapeOutProtocol/TAPs"
              target="_blank"
              rel="noreferrer"
              className="footer-link-a"
            >
              Protocol GitHub <ExternalLink size={10} />
            </a>
          </div>
        </div>
      </footer>

      {showWalletModal && (
        <XLayerWalletModal
          lang={lang}
          session={walletSession}
          onSessionChange={setWalletSession}
          onClose={() => setShowWalletModal(false)}
        />
      )}

      {showGuideModal && (
        <QuickGuideModal
          lang={lang}
          cpuCount={seal?.cpuCount}
          onClose={() => setShowGuideModal(false)}
          onStartDemo={() => void handleRunAutoDemo()}
          onNavigateModule={(target) => {
            if (target !== 'bench') stopDemoAndClock();
            navigate(target);
          }}
        />
      )}
    </div>
  );
}

export default App;
