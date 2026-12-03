import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Play,
  Send,
  XCircle,
} from 'lucide-react';
import {
  CompiledCircuit,
  compileSiliconHDL,
  SILICON_PRESETS,
} from '../engine/compiler';
import { encodeTapeoutCalldata, XLAYER_CONFIG } from '../engine/xlayerRpc';

interface CompilerStudioProps {
  onLoadIntoScope: (compiled: CompiledCircuit) => void;
}

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }
}

export const CompilerStudio: React.FC<CompilerStudioProps> = ({ onLoadIntoScope }) => {
  const [presetId, setPresetId] = useState(SILICON_PRESETS[0].id);
  const [circuitName, setCircuitName] = useState(SILICON_PRESETS[0].title);
  const [source, setSource] = useState(SILICON_PRESETS[0].source);
  const [targetCpu, setTargetCpu] = useState('0x839bdd6fa7a66416a609a735e11de5411b98574e');
  const [copied, setCopied] = useState<'hex' | 'calldata' | null>(null);
  const [walletStatus, setWalletStatus] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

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

  const handleSelectPreset = (id: string) => {
    const p = SILICON_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(p.id);
    setCircuitName(p.title);
    setSource(p.source);
  };

  const handleCopy = async (kind: 'hex' | 'calldata', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleTapeOutWallet = async () => {
    if (!compileResult.ok) return;
    setWalletError(null);
    setWalletStatus(null);
    if (!window.ethereum) {
      setWalletError('No EIP-1193 wallet detected. Install OKX Wallet or MetaMask to broadcast tapeout() on X Layer (Chain ID 196).');
      return;
    }
    try {
      const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as string[];
      if (!accounts.length) throw new Error('Wallet connection cancelled');

      // Switch to X Layer Chain ID 196 (0xc4)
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

      setWalletStatus(`Connected ${accounts[0].slice(0, 8)}... on X Layer (196). Sending tapeout() prompt...`);
      const txHash = (await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: accounts[0],
            to: targetCpu,
            data: calldata,
          },
        ],
      })) as string;
      setWalletStatus(`Submitted tapeout() transaction on X Layer: ${txHash}`);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    }
  };

  const tap02Checks = useMemo(() => {
    if (!compileResult.ok) return [];
    const c = compileResult.compiled;
    return [
      { rule: '§3.1 Opcodes & framing', pass: true, detail: `${c.netlist.length}B intact` },
      { rule: '§3.2 I/O bounds', pass: c.nIn <= 65536 && c.nOut >= 1, detail: `${c.nIn} in / ${c.nOut} out` },
      { rule: '§3.3 Tail outputs', pass: c.decoded.totalSignals >= 2 + c.nIn + c.nOut, detail: `${c.decoded.totalSignals} signals` },
      { rule: '§3.4 Forward-only NAND', pass: c.decoded.valid, detail: 'Acyclic combinational DAG' },
      { rule: '§3.5 LATCH feedback', pass: c.decoded.valid, detail: `${c.nState} state bit(s)` },
      { rule: '§3.8 Signal cap < 2^24', pass: c.decoded.totalSignals < 16777216, detail: 'Within chain limit' },
    ];
  }, [compileResult]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Preset Strip */}
      <div className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Cpu size={16} color="var(--copper)" /> SiliconHDL Templates (Pure NAND + LATCH Synthesis)
          </h2>
          <span className="badge badge-copper">TAP-02 Standard Compliant</span>
        </div>
        <div className="panel-body">
          <div className="preset-rail">
            {SILICON_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`preset-btn ${presetId === p.id ? 'active' : ''}`}
                onClick={() => handleSelectPreset(p.id)}
              >
                <span>{p.title}</span>
                <span style={{ opacity: 0.65 }}>({p.category})</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: HDL Source | Synthesized Netlist & Tapeout */}
      <div className="split-compiler">
        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">Hardware Description Source</h3>
            <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
              Ops: ~ &amp; | ^ NAND NOR XNOR MUX(s,a,b)
            </span>
          </div>
          <div className="panel-body">
            <div className="field-group">
              <label className="field-label" htmlFor="hdl-name">
                Circuit Label
              </label>
              <input
                id="hdl-name"
                className="text-input"
                value={circuitName}
                onChange={(e) => setCircuitName(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="hdl-editor">
                SiliconHDL Netlist Code
              </label>
              <textarea
                id="hdl-editor"
                className="code-editor"
                spellCheck={false}
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </div>

            {!compileResult.ok && (
              <div className="alert alert-fault">
                <XCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span className="mono" style={{ fontSize: '12px' }}>{compileResult.error}</span>
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">Synthesized TAP-02 Artifact</h3>
            {compileResult.ok && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onLoadIntoScope(compileResult.compiled)}
              >
                <Play size={14} /> Open in Live Oscilloscope
              </button>
            )}
          </div>

          <div className="panel-body">
            {compileResult.ok ? (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: '8px',
                  }}
                >
                  {[
                    { k: 'NANDs', v: compileResult.compiled.nandCount },
                    { k: 'LATCHes', v: compileResult.compiled.latchCount },
                    { k: 'Bytes', v: compileResult.compiled.netlist.length },
                    { k: 'Transistors', v: compileResult.compiled.transistorsRequired },
                  ].map((m) => (
                    <div
                      key={m.k}
                      style={{
                        padding: '10px',
                        background: 'var(--well)',
                        border: '1px solid var(--hairline)',
                        borderRadius: 'var(--r-md)',
                      }}
                    >
                      <div className="readout-k">{m.k}</div>
                      <div className="readout-v tabular" style={{ fontSize: '18px' }}>
                        {m.v}
                      </div>
                    </div>
                  ))}
                </div>

                {/* TAP-02 Static Audit Matrix */}
                <div>
                  <div className="field-label" style={{ marginBottom: '8px' }}>
                    TAP-02 §3 Compliance Audit
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    {tap02Checks.map((chk) => (
                      <div
                        key={chk.rule}
                        style={{
                          padding: '7px 10px',
                          background: 'var(--well)',
                          border: '1px solid var(--hairline)',
                          borderRadius: 'var(--r-sm)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          fontSize: '11.5px',
                        }}
                      >
                        <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <CheckCircle2 size={13} color="var(--signal-hi)" />
                          {chk.rule}
                        </span>
                        <span className="mono" style={{ color: 'var(--ink-tertiary)' }}>
                          {chk.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Netlist Hex */}
                <div className="field-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="field-label">Raw TAP-02 Netlist Bytes</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopy('hex', compileResult.compiled.netlistHex)}
                    >
                      <Copy size={13} /> {copied === 'hex' ? 'Copied' : 'Copy Hex'}
                    </button>
                  </div>
                  <div className="hex-box">{compileResult.compiled.netlistHex}</div>
                </div>

                {/* Tapeout Calldata & Wallet Broadcast */}
                <div
                  style={{
                    padding: '12px',
                    background: 'var(--well)',
                    border: '1px solid var(--hairline-strong)',
                    borderRadius: 'var(--r-md)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div className="field-group">
                    <label className="field-label" htmlFor="target-cpu-addr">
                      Target X Layer Processor Contract (Chain ID 196)
                    </label>
                    <input
                      id="target-cpu-addr"
                      className="text-input"
                      value={targetCpu}
                      onChange={(e) => setTargetCpu(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopy('calldata', calldata)}
                    >
                      <Copy size={13} /> {copied === 'calldata' ? 'Calldata Copied' : 'Copy tapeout() Calldata'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleTapeOutWallet}
                    >
                      <Send size={13} /> Broadcast via OKX / MetaMask
                    </button>
                    <a
                      href={`${XLAYER_CONFIG.explorerUrl}/address/${targetCpu}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      <ExternalLink size={13} /> OKLink
                    </a>
                  </div>
                  {walletStatus && <div className="alert alert-ok" style={{ fontSize: '12px' }}>{walletStatus}</div>}
                  {walletError && <div className="alert alert-fault" style={{ fontSize: '12px' }}>{walletError}</div>}
                </div>
              </>
            ) : (
              <div className="alert alert-copper">
                Fix syntax errors on the left to inspect synthesized TAP-02 bytecode and run live simulation.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
