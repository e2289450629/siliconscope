import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  Layers,
  Loader2,
  Search,
  ShieldCheck,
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
import { SchematicCanvas } from './components/SchematicCanvas';
import { BeatSample, WaveformOscilloscope } from './components/WaveformOscilloscope';
import { EquivalencePanel } from './components/EquivalencePanel';
import { DewebInspector } from './components/DewebInspector';
import { CompilerStudio } from './components/CompilerStudio';
import { XLayerDirectory } from './components/XLayerDirectory';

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

export function App() {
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
    ) => {
      const reqId = ++loadSeqRef.current;
      setLoadingCircuit(true);
      setLoadError(null);
      try {
        const rpc = (rpcOverride ?? customRpcUrl).trim() || undefined;
        const bundle = await fetchOnchainCircuitBundle(target, rpc);
        if (reqId !== loadSeqRef.current) return;
        setQueryInput(bundle.canonicalTapeName);
        initializeSimulation({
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
        });
      } catch (err) {
        if (reqId !== loadSeqRef.current) return;
        setLoadError(err instanceof Error ? err.message : String(err));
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
        // Keep UI usable even if directory refresh hiccups
      } finally {
        setLoadingDirectory(false);
      }
    },
    [customRpcUrl]
  );

  useEffect(() => {
    void loadFromXLayer({ cpuIndex: 0, circuitId: 1 }, '');
    void refreshDirectory('');
    // Initial boot load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleQuerySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTapeTargetDetailed(queryInput);
    if (!parsed.ok) {
      setLoadError(parsed.error);
      return;
    }
    void loadFromXLayer(parsed.target);
  };

  const handleToggleInput = (idx: number) => {
    if (!active) return;
    const nextIn = [...inputs];
    nextIn[idx] = nextIn[idx] ? 0 : 1;
    setInputs(nextIn);

    try {
      const def: CircuitDefinition = {
        cpu: active.onchainBundle?.cpuAddress,
        id: active.onchainBundle?.circuitId,
        nIn: active.nIn,
        nOut: active.nOut,
        netlist: active.netlist,
      };
      const res = evaluateOneBeat(def, nextIn, latchState, active.refMap);
      setHistory((prev) => {
        const nextBeat = (prev[prev.length - 1]?.beat ?? -1) + 1;
        return [
          ...prev.slice(-23),
          { beat: nextBeat, inputs: nextIn, state: latchState, outputs: res.outputs },
        ];
      });
    } catch {
      // ignore
    }
  };

  const handleSetAllInputs = (val: 0 | 1) => {
    if (!active) return;
    const nextIn = new Array<number>(active.nIn).fill(val);
    setInputs(nextIn);
    try {
      const def: CircuitDefinition = {
        cpu: active.onchainBundle?.cpuAddress,
        id: active.onchainBundle?.circuitId,
        nIn: active.nIn,
        nOut: active.nOut,
        netlist: active.netlist,
      };
      const res = evaluateOneBeat(def, nextIn, latchState, active.refMap);
      setHistory((prev) => {
        const nextBeat = (prev[prev.length - 1]?.beat ?? -1) + 1;
        return [
          ...prev.slice(-23),
          { beat: nextBeat, inputs: nextIn, state: latchState, outputs: res.outputs },
        ];
      });
    } catch {
      // ignore
    }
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

  const handleResetTrace = () => {
    if (!active) return;
    initializeSimulation(active);
  };

  const handleLoadCompiledIntoScope = (compiled: CompiledCircuit) => {
    setLoadError(null);
    initializeSimulation({
      sourceKind: 'local-compiled',
      title: `${compiled.name} (Compiled)`,
      subtitle: 'Local SiliconHDL Synthesis · Ready for X Layer tapeout()',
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
      {/* Top Instrument Header */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Cpu size={17} />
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
            <Activity size={14} /> Live Silicon Scope
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'compiler'}
            className="nav-tab"
            onClick={() => setTab('compiler')}
          >
            <Code2 size={14} /> SiliconHDL Compiler
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'directory'}
            className="nav-tab"
            onClick={() => setTab('directory')}
          >
            <Database size={14} /> X Layer Directory
          </button>
        </nav>

        <div className="telemetry-strip">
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
                ? 'OKX+dRPC Quorum'
                : consensusStatus?.mode === 'single-fallback'
                ? 'Single RPC'
                : 'Probing RPC'}
            </span>
          </div>
          <div className="telemetry-pill tabular">
            <span>BLK #{consensusStatus ? consensusStatus.pinnedBlock.toLocaleString() : '---'}</span>
          </div>
          {seal && (
            <div className="telemetry-pill tabular">
              <span>{seal.cpuCount} CPUs</span>
            </div>
          )}
        </div>
      </header>

      <main className="workbench">
        {tab === 'scope' && (
          <>
            {/* Circuit Target Selector Bar */}
            <section className="target-bar" aria-label="X Layer Circuit Resolver">
              <form className="field-group" onSubmit={handleQuerySubmit}>
                <label className="field-label" htmlFor="tape-target">
                  Inspect Any TapeOut Circuit on OKX X Layer (Area Code 2)
                </label>
                <div className="input-row">
                  <input
                    id="tape-target"
                    className="text-input"
                    style={{ flex: '1 1 280px' }}
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="1.2.0.tape  |  #1@2.1  |  0xb57a...de8d#1"
                  />
                  <button type="submit" className="btn btn-primary" disabled={loadingCircuit}>
                    {loadingCircuit ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                    {loadingCircuit ? 'Reading Chain...' : 'Load Circuit'}
                  </button>
                </div>
              </form>

              <div className="field-group">
                <span className="field-label">Live X Layer Silicon Presets</span>
                <div className="preset-rail">
                  {CURATED_XLAYER_CIRCUITS.map((c) => {
                    const isCurrent =
                      active?.sourceKind === 'xlayer-onchain' &&
                      active.onchainBundle?.cpuAddress === c.cpuAddress &&
                      active.onchainBundle?.circuitId === BigInt(c.circuitId);
                    return (
                      <button
                        key={`${c.cpuIndex}-${c.circuitId}`}
                        type="button"
                        className={`preset-btn ${isCurrent ? 'active' : ''}`}
                        onClick={() => void loadFromXLayer({ cpuIndex: c.cpuIndex, circuitId: c.circuitId })}
                        disabled={loadingCircuit}
                      >
                        <span>
                          {c.cpuName} #{c.circuitId}
                        </span>
                        <span style={{ opacity: 0.65 }}>{c.tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {loadError && (
              <div className="alert alert-fault">
                <XCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{loadError}</span>
              </div>
            )}

            {active && decoded && (
              <>
                {/* Structured Telemetry Readout Rail */}
                <section className="readout-rail" aria-label="Circuit Telemetry">
                  <div className="readout-cell">
                    <span className="readout-k">Active Die / Canonical Name</span>
                    <span className="readout-v accent">{active.title}</span>
                    <span className="readout-sub">
                      tape://{active.canonicalName} ·{' '}
                      {active.sourceKind === 'xlayer-onchain' ? 'Live X Layer Mainnet' : 'Local Synthesis'}
                    </span>
                  </div>
                  <div className="readout-cell">
                    <span className="readout-k">I/O &amp; State Pins</span>
                    <span className="readout-v tabular">
                      {active.nIn} in / {active.nOut} out
                    </span>
                    <span className="readout-sub">
                      {active.nState > 0 ? `Sequential (${active.nState} latch bits)` : 'Pure Combinational'}
                    </span>
                  </div>
                  <div className="readout-cell">
                    <span className="readout-k">Total Gate Count</span>
                    <span className="readout-v tabular">{active.gateCount}</span>
                    <span className="readout-sub">
                      {decoded.localNandCount} NAND · {decoded.localLatchCount} LATCH · {decoded.localRefCount} REF
                    </span>
                  </div>
                  <div className="readout-cell">
                    <span className="readout-k">Netlist Payload</span>
                    <span className="readout-v tabular">{active.netlist.length} B</span>
                    <span className="readout-sub">
                      TAP-02 Static Audit: {decoded.valid ? 'PASS' : 'FAILED'}
                    </span>
                  </div>
                  <div className="readout-cell">
                    <span className="readout-k">ERC-6551 DeWEB Container</span>
                    <span className="readout-v" style={{ fontSize: '15px' }}>
                      {active.onchainBundle?.containerAddress
                        ? `${active.onchainBundle.containerAddress.slice(0, 8)}...${active.onchainBundle.containerAddress.slice(-4)}`
                        : 'Not Taped Out'}
                    </span>
                    <span className="readout-sub">
                      {active.onchainBundle
                        ? `${active.onchainBundle.isContainerOpened ? 'Opened' : 'Unopened'} · ${active.onchainBundle.dewebPathCount} DeWEB file(s)`
                        : 'Compile & broadcast to assign'}
                    </span>
                  </div>
                </section>

                {/* Primary Split: Schematic Topology | Interactive Oscilloscope */}
                <section className="split-main">
                  <div className="panel">
                    <div className="panel-head">
                      <h2 className="panel-title">
                        <Layers size={15} color="var(--copper)" /> Gate-Level Netlist Schematic
                      </h2>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        {decoded.localRefCount > 0 && (
                          <span className="badge badge-ref">
                            {active.refMap.size} REF Subcircuit(s) Resolved
                          </span>
                        )}
                        <span className="badge badge-neutral">Click node to highlight trace</span>
                      </div>
                    </div>
                    <div className="panel-body">
                      <SchematicCanvas
                        decoded={decoded}
                        signals={currentEval?.signals ?? []}
                        inputNames={active.inputNames}
                        outputNames={active.outputNames}
                        onInspectRef={(cpuAddress, circuitId) =>
                          void loadFromXLayer({ cpuAddress, circuitId })
                        }
                      />

                      {/* Disassembled TAP-02 Opcode Inspector */}
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '8px',
                          }}
                        >
                          <span className="field-label">
                            TAP-02 Disassembled Opcodes ({decoded.elements.length} records)
                          </span>
                          {active.onchainBundle && (
                            <a
                              href={`${XLAYER_CONFIG.explorerUrl}/address/${active.onchainBundle.cpuAddress}`}
                              target="_blank"
                              rel="noreferrer"
                              className="mono"
                              style={{
                                fontSize: '11px',
                                color: 'var(--copper)',
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              View Processor on OKLink <ExternalLink size={11} />
                            </a>
                          )}
                        </div>
                        <div className="scope-well" style={{ maxHeight: '190px' }}>
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>#</th>
                                <th>Offset</th>
                                <th>Opcode</th>
                                <th>Operands</th>
                                <th>Out Signal</th>
                                <th>Live Value</th>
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
                                          el.op === 'REF'
                                            ? 'badge-ref'
                                            : el.op === 'LATCH'
                                            ? 'badge-ok'
                                            : 'badge-neutral'
                                        }`}
                                      >
                                        {el.op}
                                      </span>
                                    </td>
                                    <td>
                                      {el.op === 'NAND' && `a=s${el.a}, b=s${el.b}`}
                                      {el.op === 'LATCH' && `d=s${el.d} (state[${el.stateBitIndex}])`}
                                      {el.op === 'REF' &&
                                        `${el.cpu.slice(0, 10)}...#${el.id.toString()} (${el.nIns}in/${el.nOuts}out)`}
                                    </td>
                                    <td className="tabular">
                                      {el.op === 'REF'
                                        ? `s${el.firstOutSignal}..s${el.firstOutSignal + el.nOuts - 1}`
                                        : `s${el.outSignal}`}
                                    </td>
                                    <td
                                      className="tabular"
                                      style={{
                                        color: liveVal ? 'var(--copper)' : 'var(--ink-tertiary)',
                                        fontWeight: 600,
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
                      </div>
                    </div>
                  </div>

                  {/* Right Panel: Interactive DIP Bank + Waveform Oscilloscope */}
                  <div className="panel">
                    <div className="panel-head">
                      <h2 className="panel-title">
                        <Activity size={15} color="var(--signal-hi)" /> Logic Analyzer &amp; Timing Scope
                      </h2>
                      <span className="badge badge-ok">TAP-02 §4 Exact</span>
                    </div>
                    <div className="panel-body">
                      <WaveformOscilloscope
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
                        onReset={handleResetTrace}
                      />
                    </div>
                  </div>
                </section>

                {/* DeWEB Container & SHA-256 Verifier (TAP-10) */}
                <DewebInspector bundle={active.onchainBundle} />

                {/* Bottom Panel: Onchain Equivalence Verifier (TAP-02 §7) */}
                <section className="panel">
                  <div className="panel-head">
                    <h2 className="panel-title">
                      <ShieldCheck size={15} color="var(--signal-hi)" /> Onchain Bit-Exact Equivalence Prover (TAP-02 §7)
                    </h2>
                    <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
                      Local Evaluator vs X Layer eval() / step() under Dual-RPC Consensus
                    </span>
                  </div>
                  <div className="panel-body">
                    <EquivalencePanel bundle={active.onchainBundle} />
                  </div>
                </section>
              </>
            )}
          </>
        )}

        {tab === 'compiler' && (
          <CompilerStudio
            onLoadIntoScope={handleLoadCompiledIntoScope}
            customRpcUrl={customRpcUrl || undefined}
          />
        )}

        {tab === 'directory' && (
          <XLayerDirectory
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
        <span>
          SiliconScope · Built for OKX X Layer TapeOut Accelerate · Zero-Server Pure Client Verification
        </span>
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
