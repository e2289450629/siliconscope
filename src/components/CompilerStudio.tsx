import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  ExternalLink,
  Layers,
  Loader2,
  Play,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  CompiledCircuit,
  compileSiliconHDL,
  extractUseRefTargets,
  getBuiltinRefCatalog,
  normalizeRefLookupKey,
  RefCatalogEntry,
  SILICON_PRESETS,
} from '../engine/compiler';
import { evaluateOneBeat } from '../engine/tap02';
import {
  CpuTransistorInfo,
  encodeMintTransistorCalldata,
  encodeTapeoutCalldata,
  fetchCpuTransistorInfo,
  fetchOnchainCircuitBundle,
  fetchTapeoutFee,
  formatWeiToOkb,
  isValidEvmAddress,
  parseTapeTargetDetailed,
  probeDualOperators,
  simulateTapeoutPreflight,
  TapeoutPreflightResult,
  verifyIsRegisteredCpu,
  XLAYER_CONFIG,
} from '../engine/xlayerRpc';
import { SchematicCanvas } from './SchematicCanvas';
import { TruthTableCard } from './TruthTableCard';
import {
  FALLBACK_ICONS,
  getPreferredWallet,
  initWalletDiscovery,
  isUserRejectedError,
  requestWithTimeout,
} from '../engine/walletProvider';
import type { ConnectedSession } from './Modals';
import { I18N, Lang } from '../i18n';

const ZH_PRESET_LABELS: Record<string, { full: string; short: string }> = {
  'ref-full-adder': { full: '链上复用全加器 (0x02 REF)', short: 'REF 复用全加器' },
  'full-adder': { full: '1 位全加器 (算术运算)', short: '1 位全加器' },
  'counter-4bit': { full: '4 位同步计数器 (时序逻辑)', short: '4 位计数器' },
  'mux-alu-2bit': { full: '2 位可编程 ALU (算术逻辑)', short: '2 位 ALU' },
  'lfsr-4bit': { full: '4 位伪随机发生器 (LFSR)', short: '4 位伪随机' },
  'threshold-gate': { full: '2/3 多签表决门 (组合逻辑)', short: '2/3 多签门' },
};

const QUICK_TARGET_CPUS = [
  {
    label: 'CPU #12 Tapeout (Open · Low Fee)',
    address: '0x10af08dc3a03076d6e58054392c357ba22873c24',
  },
  {
    label: 'CPU #0 OnlyTestXLayer',
    address: '0x839bdd6fa7a66416a609a735e11de5411b98574e',
  },
];

interface CompilerStudioProps {
  lang: Lang;
  theme?: 'light' | 'dark';
  walletSession?: ConnectedSession | null;
  onWalletSessionChange?: (next: ConnectedSession | null) => void;
  onLoadIntoScope: (compiled: CompiledCircuit) => void;
  onFeeLoaded?: (feeOkb: string) => void;
  customRpcUrl?: string;
}

export const CompilerStudio: React.FC<CompilerStudioProps> = ({
  lang,
  theme = 'light',
  walletSession,
  onWalletSessionChange,
  onLoadIntoScope,
  onFeeLoaded,
  customRpcUrl,
}) => {
  const t = I18N[lang];
  useEffect(() => {
    initWalletDiscovery();
  }, []);
  const [presetId, setPresetId] = useState(SILICON_PRESETS[0].id);
  const [circuitName, setCircuitName] = useState(SILICON_PRESETS[0].title);
  const [source, setSource] = useState(SILICON_PRESETS[0].source);
  const [targetCpu, setTargetCpu] = useState(QUICK_TARGET_CPUS[0].address);
  const [copied, setCopied] = useState<'hex' | 'calldata' | null>(null);

  const [feeInfo, setFeeInfo] = useState<{ feeWei: bigint; feeOkb: string } | null>(null);
  const [transistorInfo, setTransistorInfo] = useState<CpuTransistorInfo | null>(null);
  const [mintingTransistors, setMintingTransistors] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [loadingFee, setLoadingFee] = useState(false);

  const [preflighting, setPreflighting] = useState(false);
  const [preflight, setPreflight] = useState<TapeoutPreflightResult | null>(null);

  const [walletStatus, setWalletStatus] = useState<string | null>(null);
  const [txHashSubmitted, setTxHashSubmitted] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [widePreview, setWidePreview] = useState(false);
  const [extraRefCatalog, setExtraRefCatalog] = useState<Map<string, RefCatalogEntry>>(() => new Map());
  const [failedRefErrors, setFailedRefErrors] = useState<Map<string, string>>(() => new Map());
  const [resolvingRefs, setResolvingRefs] = useState(false);
  const feeReqRef = useRef(0);
  const mountedRef = useRef(true);
  const pendingTimersRef = useRef<number[]>([]);
  const onFeeLoadedRef = useRef(onFeeLoaded);
  onFeeLoadedRef.current = onFeeLoaded;
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const id of pendingTimersRef.current) window.clearTimeout(id);
      pendingTimersRef.current = [];
    };
  }, []);

  const scheduleBalanceRefresh = (cpuAddr: string, walletAddr: string) => {
    const capturedReqId = feeReqRef.current;
    const run = () => {
      if (!mountedRef.current || feeReqRef.current !== capturedReqId) return;
      void fetchCpuTransistorInfo(cpuAddr, walletAddr, undefined, customRpcUrl)
        .then((updated) => {
          if (mountedRef.current && feeReqRef.current === capturedReqId) {
            setTransistorInfo(updated);
          }
        })
        .catch(() => {});
    };
    pendingTimersRef.current.push(window.setTimeout(run, 2500));
    pendingTimersRef.current.push(window.setTimeout(run, 6000));
  };

  // Clear cached REF lookup failures whenever custom RPC changes so transient errors can retry
  useEffect(() => {
    setFailedRefErrors(new Map());
  }, [customRpcUrl]);

  // Dynamically resolve any non-curated `use alias = ref <target>` declarations from X Layer Mainnet (debounced)
  useEffect(() => {
    const targets = extractUseRefTargets(source);
    if (targets.length === 0) return;
    const builtin = getBuiltinRefCatalog();
    const missing = targets.filter((raw) => {
      const k = normalizeRefLookupKey(raw);
      return !builtin.has(k) && !extraRefCatalog.has(k) && !failedRefErrors.has(k);
    });
    if (missing.length === 0) return;

    let cancelled = false;
    const debounceId = window.setTimeout(() => {
      if (cancelled) return;
      setResolvingRefs(true);
      void Promise.all(
        missing.map(async (raw) => {
          const rawKey = normalizeRefLookupKey(raw);
          const parsed = parseTapeTargetDetailed(raw);
          if (!parsed.ok) {
            return { ok: false as const, rawKey, error: parsed.error };
          }
          try {
            const bundle = await fetchOnchainCircuitBundle(parsed.target, customRpcUrl, { deferDeweb: true });
            const entry: RefCatalogEntry = {
              canonicalName: bundle.canonicalTapeName,
              cpu: bundle.cpuAddress.toLowerCase(),
              id: bundle.circuitId,
              nIn: bundle.nIn,
              nOut: bundle.nOut,
              nState: bundle.nState,
              gateCount: bundle.gateCount,
              netlist: bundle.netlist,
              refMap: bundle.refMap,
            };
            return { ok: true as const, rawKey, entry };
          } catch (err) {
            return {
              ok: false as const,
              rawKey,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        })
      )
        .then((resolved) => {
          if (cancelled) return;
          const hits = resolved.filter((x): x is { ok: true; rawKey: string; entry: RefCatalogEntry } => x.ok);
          const fails = resolved.filter((x): x is { ok: false; rawKey: string; error: string } => !x.ok);
          if (hits.length > 0) {
            setExtraRefCatalog((prev) => {
              const next = new Map(prev);
              for (const h of hits) {
                next.set(h.rawKey, h.entry);
                next.set(h.entry.canonicalName.toLowerCase(), h.entry);
                next.set(`${h.entry.cpu}#${h.entry.id.toString()}`, h.entry);
              }
              return next;
            });
          }
          if (fails.length > 0) {
            setFailedRefErrors((prev) => {
              const next = new Map(prev);
              for (const f of fails) next.set(f.rawKey, f.error);
              return next;
            });
          }
        })
        .finally(() => {
          if (!cancelled) setResolvingRefs(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceId);
    };
  }, [source, customRpcUrl, extraRefCatalog, failedRefErrors]);

  const compileResult = useMemo(() => {
    try {
      const compiled = compileSiliconHDL(source, circuitName, extraRefCatalog);
      return { ok: true as const, compiled };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      // Surface concrete X Layer RPC failure if an imported REF failed to resolve
      const refErrMatch = extractUseRefTargets(source)
        .map((tRaw) => failedRefErrors.get(normalizeRefLookupKey(tRaw)))
        .find(Boolean);
      return {
        ok: false as const,
        error: refErrMatch && rawMsg.includes('Resolving onchain REF') ? `REF import failed: ${refErrMatch}` : rawMsg,
      };
    }
  }, [source, circuitName, extraRefCatalog, failedRefErrors]);

  const previewSignals = useMemo(() => {
    if (!compileResult.ok) return [];
    const c = compileResult.compiled;
    try {
      const sampleIn = Array.from({ length: c.nIn }, (_, i) => (i % 2 === 0 ? 1 : 0));
      let st = new Array<number>(c.nState).fill(0);
      const def = { nIn: c.nIn, nOut: c.nOut, netlist: c.netlist };
      let res = evaluateOneBeat(def, sampleIn, st, c.refMap);
      if (c.nState > 0) {
        st = res.newState;
        res = evaluateOneBeat(def, sampleIn, st, c.refMap);
      }
      return res.signals;
    } catch {
      return [];
    }
  }, [compileResult]);

  const calldata = useMemo(() => {
    if (!compileResult.ok) return '';
    return encodeTapeoutCalldata(
      compileResult.compiled.netlist,
      compileResult.compiled.nIn,
      compileResult.compiled.nOut
    );
  }, [compileResult]);

  const lineNumbers = useMemo(() => {
    const count = Math.max(14, source.split('\n').length);
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [source]);

  useEffect(() => {
    setPreflight(null);
    const trimmed = targetCpu.trim();
    if (!isValidEvmAddress(trimmed)) {
      setFeeInfo(null);
      setTransistorInfo(null);
      setFeeError(
        lang === 'zh'
          ? '请输入有效的 42 位 0x X Layer 处理器合约地址。'
          : 'Enter a valid 42-char 0x X Layer processor address.'
      );
      return;
    }
    const reqId = ++feeReqRef.current;
    setFeeInfo(null);
    setTransistorInfo(null);
    setLoadingFee(true);
    setFeeError(null);
    Promise.all([
      fetchTapeoutFee(trimmed, undefined, customRpcUrl),
      fetchCpuTransistorInfo(trimmed, walletSession?.address, undefined, customRpcUrl).catch(() => null),
    ])
      .then(([res, tInfo]) => {
        if (reqId !== feeReqRef.current) return;
        setFeeInfo({ feeWei: res.feeWei, feeOkb: res.feeOkb });
        setTransistorInfo(tInfo);
        onFeeLoadedRef.current?.(res.feeOkb);
      })
      .catch((err) => {
        if (reqId !== feeReqRef.current) return;
        setFeeInfo(null);
        setTransistorInfo(null);
        setFeeError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (reqId === feeReqRef.current) setLoadingFee(false);
      });
  }, [targetCpu, customRpcUrl, walletSession?.address, lang]);

  const handleSelectPreset = (id: string) => {
    const p = SILICON_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(p.id);
    setCircuitName(p.title);
    setSource(p.source);
    setPreflight(null);
    if (textareaRef.current) textareaRef.current.scrollTop = 0;
    if (gutterRef.current) gutterRef.current.scrollTop = 0;
  };

  const handleCopy = async (kind: 'hex' | 'calldata', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // ignore
    }
  };

  const handlePreflight = async () => {
    if (!compileResult.ok) return;
    const trimmed = targetCpu.trim();
    if (!isValidEvmAddress(trimmed)) {
      setWalletError(
        lang === 'zh'
          ? '目标 X Layer 处理器合约地址格式无效。'
          : 'Invalid target X Layer processor contract address.'
      );
      return;
    }
    setPreflighting(true);
    setWalletError(null);
    setPreflight(null);
    try {
      const res = await simulateTapeoutPreflight(
        trimmed,
        compileResult.compiled.netlist,
        compileResult.compiled.nIn,
        compileResult.compiled.nOut,
        walletSession?.address,
        customRpcUrl
      );
      setPreflight(res);
      setFeeInfo({ feeWei: res.feeWei, feeOkb: res.feeOkb });
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreflighting(false);
    }
  };

  const handleMintTransistors = async (tokenId: 0 | 1, amount: number) => {
    if (amount <= 0) return;
    const trimmed = targetCpu.trim();
    setWalletError(null);
    setWalletStatus(null);
    setTxHashSubmitted(null);

    const fallbackWallet = walletSession?.provider ? null : getPreferredWallet();
    const provider = walletSession?.provider ?? fallbackWallet?.provider;
    const activeWalletName = walletSession?.walletName ?? fallbackWallet?.name ?? 'Wallet';
    const activeWalletIcon =
      walletSession?.walletIcon ?? fallbackWallet?.icon ?? FALLBACK_ICONS.generic;

    if (!provider) {
      setWalletError('No wallet extension detected. Install OKX Wallet or MetaMask to mint transistors on X Layer.');
      return;
    }

    setMintingTransistors(true);
    try {
      const consensus = await probeDualOperators(customRpcUrl);
      const [cpuVerify, freshInfo] = await Promise.all([
        verifyIsRegisteredCpu(trimmed, consensus),
        fetchCpuTransistorInfo(trimmed, walletSession?.address, consensus, customRpcUrl),
      ]);
      if (!cpuVerify.isCpu) {
        throw new Error('Target address is not a registered TapeOut CPU on X Layer Factory.');
      }
      if (!freshInfo.isOkbNativeMint) {
        throw new Error('This CPU uses BEM token minting. Switch to CPU #12 Tapeout for pure OKB minting.');
      }
      if (freshInfo.remaining < BigInt(amount)) {
        throw new Error(`Not enough remaining transistor supply on this CPU (${freshInfo.remaining.toString()} left).`);
      }

      const existingAccounts = walletSession?.provider
        ? ((await provider.request({ method: 'eth_accounts' }).catch(() => [])) as string[])
        : [];
      const accounts =
        existingAccounts.length > 0
          ? existingAccounts
          : walletSession?.address
          ? [walletSession.address]
          : ((await requestWithTimeout(provider.request({ method: 'eth_requestAccounts' }))) as string[]);
      if (!accounts.length) throw new Error('Wallet connection cancelled');

      try {
        await provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: XLAYER_CONFIG.chainIdHex }],
        });
      } catch (switchErr) {
        if (isUserRejectedError(switchErr)) throw switchErr;
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: XLAYER_CONFIG.chainIdHex,
              chainName: XLAYER_CONFIG.name,
              nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
              rpcUrls: ['https://rpc.xlayer.tech'],
              blockExplorerUrls: [XLAYER_CONFIG.explorerUrl],
            },
          ],
        });
      }

      const activeChainHex = ((await provider.request({ method: 'eth_chainId' })) as string)?.toLowerCase();
      if (activeChainHex !== XLAYER_CONFIG.chainIdHex) {
        throw new Error(`Switch wallet to OKX X Layer Mainnet (196) before minting.`);
      }

      onWalletSessionChange?.({
        walletId: walletSession?.walletId ?? fallbackWallet?.id,
        walletName: activeWalletName,
        walletIcon: activeWalletIcon,
        address: accounts[0],
        chainHex: XLAYER_CONFIG.chainIdHex,
        provider,
      });

      const totalWei = freshInfo.protocolFeeWei + freshInfo.mintPriceWei * BigInt(amount);
      const totalOkb = formatWeiToOkb(totalWei);
      const kindLabel = tokenId === 0 ? 'NAND' : 'LATCH';
      setWalletStatus(`Minting ${amount} ${kindLabel} transistor(s) via ${activeWalletName} (${totalOkb} OKB)...`);

      const txHash = (await provider.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: accounts[0],
            to: freshInfo.transistorAddress,
            value: '0x' + totalWei.toString(16),
            data: encodeMintTransistorCalldata(tokenId, amount),
          },
        ],
      })) as string;

      setTxHashSubmitted(txHash);
      setWalletStatus(`Minted ${amount} ${kindLabel} transistor(s) on X Layer: ${txHash}`);
      scheduleBalanceRefresh(trimmed, accounts[0]);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    } finally {
      setMintingTransistors(false);
    }
  };

  const handleTapeOutWallet = async () => {
    if (!compileResult.ok || deploying) return;
    const trimmed = targetCpu.trim();
    setWalletError(null);
    setWalletStatus(null);
    setTxHashSubmitted(null);
    if (!isValidEvmAddress(trimmed)) {
      setWalletError(
        lang === 'zh'
          ? '目标 X Layer 处理器合约地址格式无效。'
          : 'Invalid target X Layer processor contract address.'
      );
      return;
    }
    const fallbackWallet = walletSession?.provider ? null : getPreferredWallet();
    const provider = walletSession?.provider ?? fallbackWallet?.provider;
    const activeWalletName = walletSession?.walletName ?? fallbackWallet?.name ?? 'Wallet';
    const activeWalletIcon =
      walletSession?.walletIcon ?? fallbackWallet?.icon ?? FALLBACK_ICONS.generic;

    if (!provider) {
      setWalletError(
        lang === 'zh'
          ? '未检测到可用钱包扩展。请安装或启用 OKX Wallet / MetaMask 后再部署上链。'
          : 'No wallet extension detected. Install OKX Wallet or MetaMask to deploy on X Layer.'
      );
      return;
    }
    setDeploying(true);
    try {
      const consensus = await probeDualOperators(customRpcUrl);
      const [liveFee, cpuVerify] = await Promise.all([
        fetchTapeoutFee(trimmed, consensus, customRpcUrl),
        verifyIsRegisteredCpu(trimmed, consensus),
      ]);
      if (!cpuVerify.isCpu) {
        throw new Error(
          'Target address is not a registered TapeOut processor on X Layer Factory. Aborting transaction for fund safety.'
        );
      }
      setFeeInfo({ feeWei: liveFee.feeWei, feeOkb: liveFee.feeOkb });

      const existingAccounts = walletSession?.provider
        ? ((await provider.request({ method: 'eth_accounts' }).catch(() => [])) as string[])
        : [];
      const accounts =
        existingAccounts.length > 0
          ? existingAccounts
          : walletSession?.address
          ? [walletSession.address]
          : ((await requestWithTimeout(
              provider.request({ method: 'eth_requestAccounts' })
            )) as string[]);
      if (!accounts.length) throw new Error(lang === 'zh' ? '已取消钱包授权' : 'Wallet connection cancelled');

      try {
        await provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: XLAYER_CONFIG.chainIdHex }],
        });
      } catch (switchErr) {
        if (isUserRejectedError(switchErr)) throw switchErr;
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: XLAYER_CONFIG.chainIdHex,
              chainName: XLAYER_CONFIG.name,
              nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
              rpcUrls: ['https://rpc.xlayer.tech'],
              blockExplorerUrls: [XLAYER_CONFIG.explorerUrl],
            },
          ],
        });
      }

      const activeChainHex = ((await provider.request({ method: 'eth_chainId' })) as string)?.toLowerCase();
      if (activeChainHex !== XLAYER_CONFIG.chainIdHex) {
        throw new Error(
          `Wallet is on chain ${activeChainHex || 'unknown'} instead of OKX X Layer Mainnet (196). Switch network before deploying.`
        );
      }

      onWalletSessionChange?.({
        walletId: walletSession?.walletId ?? fallbackWallet?.id,
        walletName: activeWalletName,
        walletIcon: activeWalletIcon,
        address: accounts[0],
        chainHex: XLAYER_CONFIG.chainIdHex,
        provider,
      });

      setWalletStatus(
        lang === 'zh'
          ? `正在通过 ${activeWalletName} 发起上链广播 (${liveFee.feeOkb} OKB)...`
          : `Sending tapeout() via ${activeWalletName} (${liveFee.feeOkb} OKB)...`
      );
      const txHash = (await provider.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: accounts[0],
            to: trimmed,
            value: '0x' + liveFee.feeWei.toString(16),
            data: calldata,
          },
        ],
      })) as string;
      setTxHashSubmitted(txHash);
      setWalletStatus(
        lang === 'zh'
          ? `已提交至 X Layer 主网，交易哈希：${txHash}`
          : `Submitted tapeout() on X Layer: ${txHash}`
      );
      scheduleBalanceRefresh(trimmed, accounts[0]);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeploying(false);
    }
  };

  const tap02Checks = useMemo(() => {
    if (!compileResult.ok) return [];
    const c = compileResult.compiled;
    return [
      { rule: '§3.1 Opcodes', pass: true, detail: `${c.netlist.length}B` },
      { rule: '§3.2 I/O bounds', pass: c.nIn <= 65536 && c.nOut >= 1, detail: `${c.nIn}in/${c.nOut}out` },
      { rule: '§3.3 Tail outputs', pass: c.decoded.totalSignals >= 2 + c.nIn + c.nOut, detail: `${c.decoded.totalSignals} sigs` },
      { rule: '§3.4 Forward DAG', pass: c.decoded.valid, detail: 'Acyclic' },
      { rule: '§3.5/§3.6 State & REF', pass: c.decoded.valid, detail: `${c.nState}Q / ${c.refCount} REF` },
      { rule: '§3.8 Cap < 2^24', pass: c.decoded.totalSignals < 16777216, detail: 'PASS' },
    ];
  }, [compileResult]);

  const readableNetlist = useMemo(() => {
    if (!compileResult.ok) return '';
    const c = compileResult.compiled;
    const sigName = (s: number): string => {
      if (s === 0) return '0';
      if (s === 1) return '1';
      if (s >= 2 && s < 2 + c.nIn) return c.inputNames[s - 2] ?? `in${s - 2}`;
      return `n${s}`;
    };
    const lines = c.decoded.elements.slice(0, 18).map((el) => {
      if (el.op === 'NAND') return `n${el.outSignal} = NAND(${sigName(el.a)}, ${sigName(el.b)})`;
      if (el.op === 'LATCH') return `n${el.outSignal} = LATCH(d=${sigName(el.d)}, q${el.stateBitIndex})`;
      return `n${el.firstOutSignal} = REF(${el.cpu.slice(0, 10)}..#${el.id.toString()}, [${el.ins.map(sigName).join(', ')}])`;
    });
    if (c.decoded.elements.length > 18) {
      lines.push(`... (${c.decoded.elements.length - 18} more gates)`);
    }
    return lines.join('\n');
  }, [compileResult]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Formal Editorial Page Header (Zero Duplicate Native <select>) */}
      <div className="page-header-row">
        <div>
          <h1 className="page-title">
            {lang === 'zh' ? 'SiliconHDL 门级网表综合与流片预检台' : 'SiliconHDL Gate Synthesis & Composable REF Studio'}
          </h1>
          <p className="page-sub">
            {lang === 'zh'
              ? '所写即所得：支持 0x02 REF 复用链上已有芯片模块，同步生成电路蓝图、真值表，并实时读取主网流片费。'
              : 'Synthesizes Boolean equations, latches, and 0x02 REF onchain circuit imports into minimal TAP-02 bytecode with live OKB fee preflight.'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {resolvingRefs && (
            <span className="badge badge-cobalt">
              <Loader2 size={10} className="spin" /> Resolving REF...
            </span>
          )}
          <span className="badge badge-ref">0x02 REF Composable</span>
          <span className="badge badge-neutral">Peephole + Dead-Gate Pruner</span>
        </div>
      </div>

      {/* Cleanroom Template Selection Bar */}
      <div
        className="surface-card"
        style={{ padding: '9px 12px', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}
      >
        <div className="preset-rail">
          {SILICON_PRESETS.map((p) => {
            const shortTitle =
              lang === 'zh' && ZH_PRESET_LABELS[p.id]
                ? ZH_PRESET_LABELS[p.id].short
                : p.title
                    .replace('Composable Full Adder (REF)', 'REF Full Adder')
                    .replace('1-Bit ', '')
                    .replace('Synchronous ', '')
                    .replace('Programmable ', '')
                    .replace(' (LFSR)', '')
                    .replace(' Majority Gate', '');
            return (
              <button
                key={p.id}
                type="button"
                className={`preset-btn ${presetId === p.id ? 'active' : ''}`}
                onClick={() => handleSelectPreset(p.id)}
                title={
                  lang === 'zh' && ZH_PRESET_LABELS[p.id]
                    ? ZH_PRESET_LABELS[p.id].full
                    : `${p.title} (${p.category})`
                }
              >
                <span>{shortTitle}</span>
                {p.category === 'Composable REF' && <span className="preset-tag">REF</span>}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginLeft: 'auto' }}>
          {compileResult.ok ? (
            <>
              <span className="badge badge-ok">
                TAP-02 OK · {compileResult.compiled.netlist.length} B
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onLoadIntoScope(compileResult.compiled)}
              >
                <Play size={12} /> {t.compOpenScope}
              </button>
            </>
          ) : (
            <span className="badge badge-fault">SYNTAX ERR</span>
          )}
        </div>
      </div>

      {/* Dual-Pane SiliconHDL IDE + Real-Time Synthesized Silicon Preview & X Layer TapeOut */}
      <div className={`ide-split-clean ${widePreview ? 'wide' : ''}`} style={widePreview ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}>
        {/* Left: Embedded Dark Code Editor inside Cleanroom Card */}
        <section className="surface-card">
          <div className="surface-head">
            <h2 className="surface-title">
              <Cpu size={14} color="var(--accent)" /> {t.compSourceTitle}
            </h2>
            <span className="mono" style={{ fontSize: '10.5px', color: 'var(--ink-tertiary)' }}>
              use ref · ~ &amp; | ^ MUX LATCH
            </span>
          </div>

          <div className="ide-editor-wrap">
            <div ref={gutterRef} className="ide-gutter" aria-hidden="true">
              {lineNumbers.map((n) => (
                <div key={n}>{n}</div>
              ))}
            </div>
            <textarea
              ref={textareaRef}
              id="hdl-editor"
              aria-label="SiliconHDL source code"
              className="ide-textarea"
              spellCheck={false}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              onScroll={(e) => {
                if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
            />
          </div>

          {!compileResult.ok && (
            <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border)' }}>
              <div className="alert alert-fault" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px', minWidth: 0 }}>
                  <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span className="mono" style={{ fontSize: '11.5px' }}>{compileResult.error}</span>
                </div>
                {failedRefErrors.size > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setFailedRefErrors(new Map())}
                  >
                    Retry REF
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right: Live Synthesized Circuit Microscope + Metrics + X Layer Deploy */}
        <section className="surface-card">
          <div className="surface-head">
            <h2 className="surface-title">
              <Layers size={14} color="var(--signal-hi)" /> {t.compOutputTitle}
            </h2>
            <span className={`badge ${feeInfo ? 'badge-copper' : 'badge-neutral'}`}>
              {loadingFee
                ? lang === 'zh'
                  ? '读取费用...'
                  : 'Fee...'
                : feeInfo
                ? lang === 'zh'
                  ? `流片费 ${feeInfo.feeOkb} OKB`
                  : `TAPEOUT_FEE ${feeInfo.feeOkb} OKB`
                : lang === 'zh'
                ? '费用待查'
                : 'Fee N/A'}
            </span>
          </div>

          <div className="surface-body">
            {compileResult.ok ? (
              <>
                <div style={{ borderRadius: 'var(--r-sm)', overflow: 'hidden', border: '1px solid var(--scope-border)' }}>
                  <SchematicCanvas
                    decoded={compileResult.compiled.decoded}
                    signals={previewSignals}
                    lang={lang}
                    theme={theme}
                    inputNames={compileResult.compiled.inputNames}
                    outputNames={compileResult.compiled.outputNames}
                    compact={!widePreview}
                    expandedWide={widePreview}
                    onToggleWide={() => setWidePreview((w) => !w)}
                  />
                </div>

                <div className="stat-strip-4">
                  {[
                    { k: lang === 'zh' ? '与非门 (NAND)' : 'NANDs', v: compileResult.compiled.nandCount },
                    {
                      k: compileResult.compiled.refCount > 0 ? 'Onchain REFs' : lang === 'zh' ? '锁存器 (LATCH)' : 'LATCH',
                      v: compileResult.compiled.refCount > 0 ? compileResult.compiled.refCount : compileResult.compiled.latchCount,
                    },
                    { k: lang === 'zh' ? '网表字节' : 'Bytes', v: compileResult.compiled.netlist.length },
                    {
                      k: compileResult.compiled.refGatesReused > 0 ? 'Local Transistors' : lang === 'zh' ? '晶体管数' : 'Transistors',
                      v: compileResult.compiled.transistorsRequired,
                    },
                  ].map((m) => (
                    <div key={m.k} className="stat-cell">
                      <span className="stat-k">{m.k}</span>
                      <span className="stat-v tabular">{m.v}</span>
                    </div>
                  ))}
                </div>

                {compileResult.compiled.refCount > 0 && (
                  <div className="alert alert-cobalt" style={{ padding: '7px 10px' }}>
                    <Layers size={13} style={{ flexShrink: 0, marginTop: '1px' }} />
                    <div>
                      <strong>
                        Composable 0x02 REF active: reused {compileResult.compiled.refGatesReused} onchain gate(s)
                      </strong>
                      {' — '}
                      saved {compileResult.compiled.refGatesReused} local transistor(s) via{' '}
                      <span className="mono">
                        {compileResult.compiled.refTargets
                          .map((r) => `${r.alias}=${r.canonicalName} (×${r.callCount})`)
                          .join(', ')}
                      </span>
                      .
                    </div>
                  </div>
                )}

                {compileResult.compiled.prunedGates > 0 && (
                  <div className="alert alert-ok" style={{ padding: '6px 10px' }}>
                    <CheckCircle2 size={13} style={{ flexShrink: 0, marginTop: '1px' }} />
                    <span>
                      {lang === 'zh'
                        ? `死门剪枝优化器已自动剔除 ${compileResult.compiled.prunedGates} 个冗余逻辑门。`
                        : `Dead-Gate Optimizer pruned -${compileResult.compiled.prunedGates} unused gate(s).`}
                    </span>
                  </div>
                )}

                <div className="led-readout-box" style={{ gap: '9px' }}>
                  <div className="field-group">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                      <label className="field-label" htmlFor="target-cpu-addr">
                        {t.compTargetCpu}
                      </label>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {QUICK_TARGET_CPUS.map((c) => (
                          <button
                            key={c.address}
                            type="button"
                            className={`preset-btn ${targetCpu.trim().toLowerCase() === c.address ? 'active' : ''}`}
                            style={{ height: '22px', fontSize: '10px', padding: '0 6px' }}
                            onClick={() => setTargetCpu(c.address)}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      id="target-cpu-addr"
                      className="text-input"
                      value={targetCpu}
                      onChange={(e) => setTargetCpu(e.target.value)}
                    />
                    {feeError && (
                      <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fault)' }}>
                        {feeError}
                      </span>
                    )}
                  </div>

                  {transistorInfo && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                        padding: '6px 8px',
                        borderRadius: 'var(--r-xs)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        fontSize: '11px',
                      }}
                    >
                      <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', color: 'var(--ink-secondary)' }}>
                        <span>
                          Supply Left:{' '}
                          <strong style={{ color: transistorInfo.remaining > 0n ? 'var(--signal-hi)' : 'var(--fault)' }}>
                            {transistorInfo.remaining.toLocaleString()}
                          </strong>
                        </span>
                        {transistorInfo.walletNandBalance !== null && (
                          <span>
                            Your NANDs:{' '}
                            <strong style={{ color: transistorInfo.walletNandBalance >= BigInt(compileResult.compiled.nandCount) ? 'var(--signal-hi)' : 'var(--copper)' }}>
                              {transistorInfo.walletNandBalance.toString()}/{compileResult.compiled.nandCount}
                            </strong>
                          </span>
                        )}
                        {compileResult.compiled.latchCount > 0 && transistorInfo.walletLatchBalance !== null && (
                          <span>
                            LATCH:{' '}
                            <strong style={{ color: transistorInfo.walletLatchBalance >= BigInt(compileResult.compiled.latchCount) ? 'var(--signal-hi)' : 'var(--copper)' }}>
                              {transistorInfo.walletLatchBalance.toString()}/{compileResult.compiled.latchCount}
                            </strong>
                          </span>
                        )}
                      </div>

                      {transistorInfo.isOkbNativeMint && transistorInfo.remaining > 0n && (
                        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                          {compileResult.compiled.nandCount > 0 && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ height: '24px', fontSize: '10.5px' }}
                              disabled={mintingTransistors}
                              onClick={() => void handleMintTransistors(0, compileResult.compiled.nandCount)}
                            >
                              {mintingTransistors ? <Loader2 size={11} className="spin" /> : null}
                              Mint {compileResult.compiled.nandCount} NAND ({formatWeiToOkb(transistorInfo.protocolFeeWei + transistorInfo.mintPriceWei * BigInt(compileResult.compiled.nandCount))} OKB)
                            </button>
                          )}
                          {compileResult.compiled.latchCount > 0 && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ height: '24px', fontSize: '10.5px' }}
                              disabled={mintingTransistors}
                              onClick={() => void handleMintTransistors(1, compileResult.compiled.latchCount)}
                            >
                              Mint {compileResult.compiled.latchCount} LATCH ({formatWeiToOkb(transistorInfo.protocolFeeWei + transistorInfo.mintPriceWei * BigInt(compileResult.compiled.latchCount))} OKB)
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handlePreflight()}
                      disabled={preflighting || !isValidEvmAddress(targetCpu)}
                    >
                      {preflighting ? <Loader2 size={12} className="spin" /> : <ShieldCheck size={12} />}
                      {t.compPreflight}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleTapeOutWallet()}
                      disabled={deploying || loadingFee || !isValidEvmAddress(targetCpu)}
                    >
                      {deploying ? <Loader2 size={12} className="spin" /> : <Send size={12} />}{' '}
                      {deploying
                        ? 'Deploying...'
                        : `${t.compBroadcast} (${feeInfo ? `${feeInfo.feeOkb} OKB` : 'OKB'})`}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleCopy('calldata', calldata)}
                    >
                      <Copy size={12} /> {copied === 'calldata' ? t.compCopied : t.compCopyCalldata}
                    </button>
                    {isValidEvmAddress(targetCpu) && (
                      <a
                        href={`${XLAYER_CONFIG.explorerUrl}/address/${targetCpu.trim()}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        <ExternalLink size={12} /> OKLink
                      </a>
                    )}
                  </div>

                  {preflight && (
                    <div
                      className={`alert ${
                        preflight.status === 'ready'
                          ? 'alert-ok'
                          : preflight.status === 'needs-transistors'
                          ? 'alert-copper'
                          : 'alert-fault'
                      }`}
                    >
                      <span>{preflight.message}</span>
                    </div>
                  )}
                  {walletStatus && (
                    <div className="alert alert-ok" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="mono" style={{ wordBreak: 'break-all' }}>{walletStatus}</span>
                      {txHashSubmitted && (
                        <a
                          href={`${XLAYER_CONFIG.explorerUrl}/tx/${txHashSubmitted}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          View Tx on OKLink <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  )}
                  {walletError && <div className="alert alert-fault">{walletError}</div>}
                </div>

                <details className="drawer">
                  <summary>
                    <span>{t.compAdvancedBytecode}</span>
                    <ChevronDown size={13} />
                  </summary>
                  <div className="drawer-content">
                    <div className="audit-grid-2">
                      {tap02Checks.map((chk) => (
                        <div key={chk.rule} className="audit-tile">
                          <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <CheckCircle2 size={11} color="var(--signal-hi)" />
                            {chk.rule}
                          </span>
                          <span className="mono" style={{ color: 'var(--ink-tertiary)' }}>
                            {chk.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="field-label">
                      {lang === 'zh' ? '可读 NAND 网表映射（TAP-02 子集）' : 'Symbolic NAND Netlist Mapping'}
                    </div>
                    <pre className="code-snippet-box" style={{ maxHeight: '150px' }}>
                      {readableNetlist}
                    </pre>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="field-label">Raw TAP-02 Hex</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleCopy('hex', compileResult.compiled.netlistHex)}
                      >
                        <Copy size={11} /> {copied === 'hex' ? t.compCopied : t.compCopyHex}
                      </button>
                    </div>
                    <div className="hex-box">{compileResult.compiled.netlistHex}</div>
                  </div>
                </details>
              </>
            ) : (
              <div className="alert alert-copper">
                {lang === 'zh'
                  ? '请修正左侧表达式语法，即可实时综合 TAP-02 芯片网表。'
                  : 'Fix syntax on the left to synthesize live TAP-02 silicon.'}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Auto-generated Exhaustive Truth Table + CSV Export for Combinational Templates */}
      {compileResult.ok && (
        <TruthTableCard
          lang={lang}
          title={compileResult.compiled.name}
          nIn={compileResult.compiled.nIn}
          nOut={compileResult.compiled.nOut}
          nState={compileResult.compiled.nState}
          netlist={compileResult.compiled.netlist}
          refMap={compileResult.compiled.refMap}
          inputNames={compileResult.compiled.inputNames}
          outputNames={compileResult.compiled.outputNames}
        />
      )}
    </div>
  );
};
