import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  ExternalLink,
  Loader2,
  Play,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  CompiledCircuit,
  compileSiliconHDL,
  SILICON_PRESETS,
} from '../engine/compiler';
import {
  encodeTapeoutCalldata,
  fetchTapeoutFee,
  isValidEvmAddress,
  simulateTapeoutPreflight,
  TapeoutPreflightResult,
  XLAYER_CONFIG,
} from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface CompilerStudioProps {
  lang: Lang;
  onLoadIntoScope: (compiled: CompiledCircuit) => void;
  customRpcUrl?: string;
}

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }
}

export const CompilerStudio: React.FC<CompilerStudioProps> = ({
  lang,
  onLoadIntoScope,
  customRpcUrl,
}) => {
  const t = I18N[lang];
  const [presetId, setPresetId] = useState(SILICON_PRESETS[0].id);
  const [circuitName, setCircuitName] = useState(SILICON_PRESETS[0].title);
  const [source, setSource] = useState(SILICON_PRESETS[0].source);
  const [targetCpu, setTargetCpu] = useState('0x839bdd6fa7a66416a609a735e11de5411b98574e');
  const [copied, setCopied] = useState<'hex' | 'calldata' | null>(null);

  const [feeInfo, setFeeInfo] = useState<{ feeWei: bigint; feeOkb: string } | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [loadingFee, setLoadingFee] = useState(false);

  const [preflighting, setPreflighting] = useState(false);
  const [preflight, setPreflight] = useState<TapeoutPreflightResult | null>(null);

  const [walletStatus, setWalletStatus] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const feeReqRef = useRef(0);

  const compileResult = useMemo(() => {
    try {
      const compiled = compileSiliconHDL(source, circuitName);
      return { ok: true as const, compiled };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [source, circuitName]);

  const calldata = useMemo(() => {
    if (!compileResult.ok) return '';
    return encodeTapeoutCalldata(
      compileResult.compiled.netlist,
      compileResult.compiled.nIn,
      compileResult.compiled.nOut
    );
  }, [compileResult]);

  useEffect(() => {
    setPreflight(null);
    const trimmed = targetCpu.trim();
    if (!isValidEvmAddress(trimmed)) {
      setFeeInfo(null);
      setFeeError('Enter a valid 42-character 0x X Layer processor contract address.');
      return;
    }
    const reqId = ++feeReqRef.current;
    setLoadingFee(true);
    setFeeError(null);
    fetchTapeoutFee(trimmed, undefined, customRpcUrl)
      .then((res) => {
        if (reqId !== feeReqRef.current) return;
        setFeeInfo({ feeWei: res.feeWei, feeOkb: res.feeOkb });
      })
      .catch((err) => {
        if (reqId !== feeReqRef.current) return;
        setFeeInfo(null);
        setFeeError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (reqId === feeReqRef.current) setLoadingFee(false);
      });
  }, [targetCpu, customRpcUrl]);

  const handleSelectPreset = (id: string) => {
    const p = SILICON_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(p.id);
    setCircuitName(p.title);
    setSource(p.source);
    setPreflight(null);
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
      setWalletError('Invalid target X Layer processor contract address.');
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
        undefined,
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

  const handleTapeOutWallet = async () => {
    if (!compileResult.ok) return;
    const trimmed = targetCpu.trim();
    setWalletError(null);
    setWalletStatus(null);
    if (!isValidEvmAddress(trimmed)) {
      setWalletError('Invalid target X Layer processor contract address.');
      return;
    }
    if (!window.ethereum) {
      setWalletError(
        lang === 'zh'
          ? '未检测到钱包插件。请安装 OKX Wallet 或 MetaMask 后再广播上链。'
          : 'No EIP-1193 wallet detected. Install OKX Wallet or MetaMask to broadcast tapeout() on X Layer (Chain ID 196).'
      );
      return;
    }
    try {
      const liveFee = feeInfo ?? (await fetchTapeoutFee(trimmed, undefined, customRpcUrl));
      const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as string[];
      if (!accounts.length) throw new Error('Wallet connection cancelled');

      try {
        await window.ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: XLAYER_CONFIG.chainIdHex }],
        });
      } catch {
        await window.ethereum.request({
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

      setWalletStatus(`Sending tapeout() with exact ${liveFee.feeOkb} OKB fee...`);
      const txHash = (await window.ethereum.request({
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
      setWalletStatus(`Submitted tapeout() on X Layer: ${txHash}`);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    }
  };

  const tap02Checks = useMemo(() => {
    if (!compileResult.ok) return [];
    const c = compileResult.compiled;
    return [
      { rule: '§3.1 Opcodes', pass: true, detail: `${c.netlist.length}B` },
      { rule: '§3.2 I/O bounds', pass: c.nIn <= 65536 && c.nOut >= 1, detail: `${c.nIn}in/${c.nOut}out` },
      { rule: '§3.3 Tail outputs', pass: c.decoded.totalSignals >= 2 + c.nIn + c.nOut, detail: `${c.decoded.totalSignals} sigs` },
      { rule: '§3.4 Forward NAND', pass: c.decoded.valid, detail: 'Acyclic' },
      { rule: '§3.5 LATCH state', pass: c.decoded.valid, detail: `${c.nState} bit(s)` },
      { rule: '§3.8 Cap < 2^24', pass: c.decoded.totalSignals < 16777216, detail: 'PASS' },
    ];
  }, [compileResult]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Compact Intro + Preset Templates */}
      <div className="control-strip">
        <p className="hero-summary">{t.compIntro}</p>
        <div className="preset-rail">
          <span className="field-label" style={{ marginRight: '4px' }}>
            {t.compTemplates}:
          </span>
          {SILICON_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-btn ${presetId === p.id ? 'active' : ''}`}
              onClick={() => handleSelectPreset(p.id)}
            >
              <span>{p.title}</span>
              <span className="preset-sub">({p.category})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Side-by-side Source & Compiled Output */}
      <div className="split-compiler">
        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">
              <Cpu size={14} color="var(--copper)" /> {t.compSourceTitle}
            </h3>
            <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
              ~ &amp; | ^ MUX(s,a,b)
            </span>
          </div>
          <div className="panel-body">
            <textarea
              id="hdl-editor"
              aria-label="SiliconHDL source code"
              className="code-editor"
              spellCheck={false}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
            {!compileResult.ok && (
              <div className="alert alert-fault">
                <XCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span className="mono" style={{ fontSize: '12px' }}>{compileResult.error}</span>
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">{t.compOutputTitle}</h3>
            {compileResult.ok && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onLoadIntoScope(compileResult.compiled)}
              >
                <Play size={13} /> {t.compOpenScope}
              </button>
            )}
          </div>

          <div className="panel-body">
            {compileResult.ok ? (
              <>
                <div className="metric-grid-4">
                  {[
                    { k: 'NANDs', v: compileResult.compiled.nandCount },
                    { k: 'LATCH', v: compileResult.compiled.latchCount },
                    { k: 'Bytes', v: compileResult.compiled.netlist.length },
                    { k: 'Transistors', v: compileResult.compiled.transistorsRequired },
                  ].map((m) => (
                    <div key={m.k} className="metric-tile">
                      <div className="readout-k">{m.k}</div>
                      <div className="readout-v tabular">{m.v}</div>
                    </div>
                  ))}
                </div>

                {compileResult.compiled.prunedGates > 0 && (
                  <div className="alert alert-ok" style={{ fontSize: '12px', padding: '7px 10px' }}>
                    <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <span>
                      Dead-Gate Pruned: -{compileResult.compiled.prunedGates} unused gate(s) removed automatically!
                    </span>
                  </div>
                )}

                {/* X Layer Deploy Box */}
                <div
                  style={{
                    padding: '10px 12px',
                    background: 'var(--well)',
                    border: '1px solid var(--hairline-strong)',
                    borderRadius: 'var(--r-md)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '9px',
                  }}
                >
                  <div className="field-group">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <label className="field-label" htmlFor="target-cpu-addr">
                        {t.compTargetCpu}
                      </label>
                      <span className={`badge ${feeInfo ? 'badge-copper' : 'badge-neutral'}`}>
                        {loadingFee
                          ? 'Reading fee...'
                          : feeInfo
                          ? `TAPEOUT_FEE: ${feeInfo.feeOkb} OKB`
                          : 'Fee N/A'}
                      </span>
                    </div>
                    <input
                      id="target-cpu-addr"
                      className="text-input"
                      value={targetCpu}
                      onChange={(e) => setTargetCpu(e.target.value)}
                    />
                    {feeError && <span className="mono" style={{ fontSize: '11px', color: 'var(--fault)' }}>{feeError}</span>}
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handlePreflight()}
                      disabled={preflighting || !isValidEvmAddress(targetCpu)}
                    >
                      {preflighting ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />}
                      {t.compPreflight}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleTapeOutWallet()}
                      disabled={!isValidEvmAddress(targetCpu)}
                    >
                      <Send size={13} /> {t.compBroadcast} ({feeInfo ? `${feeInfo.feeOkb} OKB` : 'OKB'})
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopy('calldata', calldata)}
                    >
                      <Copy size={13} /> {copied === 'calldata' ? t.compCopied : t.compCopyCalldata}
                    </button>
                    {isValidEvmAddress(targetCpu) && (
                      <a
                        href={`${XLAYER_CONFIG.explorerUrl}/address/${targetCpu.trim()}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary btn-sm"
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
                      style={{ fontSize: '12px' }}
                    >
                      <span>{preflight.message}</span>
                    </div>
                  )}
                  {walletStatus && <div className="alert alert-ok" style={{ fontSize: '12px' }}>{walletStatus}</div>}
                  {walletError && <div className="alert alert-fault" style={{ fontSize: '12px' }}>{walletError}</div>}
                </div>

                {/* Collapsible Geek Details */}
                <details className="drawer">
                  <summary>
                    <span>{t.compAdvancedBytecode}</span>
                    <ChevronDown size={14} />
                  </summary>
                  <div className="drawer-content">
                    <div className="audit-grid-2">
                      {tap02Checks.map((chk) => (
                        <div key={chk.rule} className="audit-tile">
                          <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <CheckCircle2 size={12} color="var(--signal-hi)" />
                            {chk.rule}
                          </span>
                          <span className="mono" style={{ color: 'var(--ink-tertiary)' }}>
                            {chk.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="field-label">Raw TAP-02 Hex</span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleCopy('hex', compileResult.compiled.netlistHex)}
                      >
                        <Copy size={12} /> {copied === 'hex' ? t.compCopied : t.compCopyHex}
                      </button>
                    </div>
                    <div className="hex-box">{compileResult.compiled.netlistHex}</div>
                  </div>
                </details>
              </>
            ) : (
              <div className="alert alert-copper">Fix syntax on the left to compile your chip.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
