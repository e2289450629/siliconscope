import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  CpuSummary,
  fetchCpuWindow,
  NetworkSealReport,
  XLAYER_CONFIG,
} from '../engine/xlayerRpc';

interface XLayerDirectoryProps {
  seal: NetworkSealReport | null;
  cpus: CpuSummary[];
  loading: boolean;
  customRpcUrl: string;
  onChangeCustomRpc: (url: string) => void;
  onRefresh: (overrideRpc?: string) => void;
  onSelectCpuCircuit: (cpuIndex: number, circuitId: number) => void;
}

export const XLayerDirectory: React.FC<XLayerDirectoryProps> = ({
  seal,
  cpus,
  loading,
  customRpcUrl,
  onChangeCustomRpc,
  onRefresh,
  onSelectCpuCircuit,
}) => {
  const [rpcDraft, setRpcDraft] = useState(customRpcUrl);
  const [rpcErr, setRpcErr] = useState<string | null>(null);
  const [onlyNonEmpty, setOnlyNonEmpty] = useState(false);
  const [lookupIdx, setLookupIdx] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookedUpCpu, setLookedUpCpu] = useState<CpuSummary | null>(null);
  const [lookupErr, setLookupErr] = useState<string | null>(null);

  const displayedCpus = useMemo(() => {
    const base = lookedUpCpu && !cpus.some((c) => c.index === lookedUpCpu.index)
      ? [lookedUpCpu, ...cpus]
      : cpus;
    return onlyNonEmpty ? base.filter((c) => c.circuitCount > 0) : base;
  }, [cpus, lookedUpCpu, onlyNonEmpty]);

  const handleLookupCpu = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(lookupIdx.trim(), 10);
    if (!Number.isInteger(num) || num < 0 || (seal && num >= seal.cpuCount)) {
      setLookupErr(
        seal ? `Enter a CPU index between 0 and ${seal.cpuCount - 1}.` : 'Enter a valid non-negative CPU index.'
      );
      return;
    }
    setLookingUp(true);
    setLookupErr(null);
    try {
      const [found] = await fetchCpuWindow([num], seal?.consensus, customRpcUrl || undefined);
      setLookedUpCpu(found);
    } catch (err) {
      setLookupErr(err instanceof Error ? err.message : String(err));
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* ERC-1967 Protocol Seal Audit */}
      <div className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            X Layer Protocol Seal &amp; Dual-RPC Integrity Audit (Area Code 2 · Chain ID 196)
          </h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRefresh()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : undefined} /> {loading ? 'Probing...' : 'Re-Probe X Layer'}
          </button>
        </div>

        <div className="panel-body">
          {seal ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '10px' }}>
                {[
                  {
                    name: 'ProcessorFactory (Proxy)',
                    proxy: XLAYER_CONFIG.contracts.factory,
                    impl: seal.factoryImpl,
                    valid: seal.factorySealValid,
                  },
                  {
                    name: 'SiteRegistry DeWEB (Proxy)',
                    proxy: XLAYER_CONFIG.contracts.siteRegistry,
                    impl: seal.siteRegistryImpl,
                    valid: seal.siteRegistrySealValid,
                  },
                  {
                    name: 'DomainBinding (Proxy)',
                    proxy: XLAYER_CONFIG.contracts.domainBinding,
                    impl: seal.domainBindingImpl,
                    valid: seal.domainBindingSealValid,
                  },
                ].map((item) => (
                  <div
                    key={item.name}
                    style={{
                      padding: '12px',
                      background: 'var(--well)',
                      border: '1px solid var(--hairline)',
                      borderRadius: 'var(--r-md)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      minWidth: 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <strong style={{ fontSize: '13px' }}>{item.name}</strong>
                      <span className={`badge ${item.valid ? 'badge-ok' : 'badge-fault'}`}>
                        {item.valid ? <CheckCircle2 size={12} /> : <ShieldAlert size={12} />}
                        {item.valid ? 'VERIFIED' : 'CHANGED'}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)', wordBreak: 'break-all' }}>
                      Proxy: {item.proxy}
                    </div>
                    <div className="mono" style={{ fontSize: '11px', color: 'var(--ink-secondary)', wordBreak: 'break-all' }}>
                      ERC-1967 Impl: {item.impl}
                    </div>
                  </div>
                ))}
              </div>

              <div className="scope-well">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Independent RPC Operator</th>
                      <th>Endpoint</th>
                      <th>Tip Block</th>
                      <th>Latency</th>
                      <th>Quorum Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {seal.consensus.operators.map((op) => (
                      <tr key={op.operatorId}>
                        <td style={{ color: 'var(--ink-primary)' }}>{op.label}</td>
                        <td>{op.endpoint}</td>
                        <td className="tabular">{op.blockNumber ?? 'N/A'}</td>
                        <td className="tabular">{op.ok ? `${op.latencyMs} ms` : 'Timeout'}</td>
                        <td>
                          <span className={`badge ${op.ok ? 'badge-ok' : 'badge-fault'}`}>
                            {op.ok ? 'SYNCED' : 'OFFLINE'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* TAP-10 §4.1 User-Trusted Custom RPC Node Configuration */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = rpcDraft.trim();
                  if (clean && !/^https?:\/\/\S+$/i.test(clean)) {
                    setRpcErr('Custom RPC URL must start with https:// or http://');
                    return;
                  }
                  setRpcErr(null);
                  onChangeCustomRpc(clean);
                  onRefresh(clean);
                }}
                style={{
                  padding: '12px',
                  background: 'var(--well)',
                  border: '1px solid var(--hairline)',
                  borderRadius: 'var(--r-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label className="field-label" htmlFor="custom-xlayer-rpc">
                  TAP-10 §4.1 Custom Trusted X Layer RPC Node (Optional 3rd Quorum Voter)
                </label>
                <div className="input-row">
                  <input
                    id="custom-xlayer-rpc"
                    className="text-input"
                    style={{ flex: '1 1 260px', height: '34px', fontSize: '12px' }}
                    placeholder="https://your-own-xlayer-node.example.com"
                    value={rpcDraft}
                    onChange={(e) => setRpcDraft(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                    Apply &amp; Re-Verify Quorum
                  </button>
                  {customRpcUrl && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setRpcDraft('');
                        setRpcErr(null);
                        onChangeCustomRpc('');
                        onRefresh('');
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {rpcErr && (
                  <span className="mono" style={{ fontSize: '11px', color: 'var(--fault)' }}>
                    {rpcErr}
                  </span>
                )}
              </form>
            </>
          ) : (
            <div className="alert alert-copper">Connecting to OKX Primary RPC and dRPC X Layer nodes...</div>
          )}
        </div>
      </div>

      {/* Live X Layer Processor Registry */}
      <div className="panel">
        <div className="panel-head" style={{ flexWrap: 'wrap' }}>
          <h3 className="panel-title">
            Live TapeOut Processors on X Layer ({seal ? `${seal.cpuCount} total deployed` : 'Loading...'})
          </h3>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <form onSubmit={(e) => void handleLookupCpu(e)} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input
                type="number"
                min={0}
                max={seal ? seal.cpuCount - 1 : 99999}
                className="text-input"
                style={{ height: '32px', width: '132px', fontSize: '12px' }}
                placeholder={seal ? `CPU #0..${seal.cpuCount - 1}` : 'CPU index'}
                value={lookupIdx}
                onChange={(e) => setLookupIdx(e.target.value)}
                aria-label="Lookup X Layer CPU by index"
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={lookingUp}>
                {lookingUp ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
                Lookup
              </button>
            </form>

            <button
              type="button"
              className={`preset-btn ${onlyNonEmpty ? 'active' : ''}`}
              onClick={() => setOnlyNonEmpty((v) => !v)}
            >
              {onlyNonEmpty ? 'Showing Taped-Out Only' : 'Filter: Has Circuits'}
            </button>
          </div>
        </div>

        <div className="panel-body">
          {lookupErr && <div className="alert alert-fault" style={{ fontSize: '12px' }}>{lookupErr}</div>}

          <div className="scope-well">
            <table className="data-table">
              <thead>
                <tr>
                  <th>CPU Index</th>
                  <th>Processor Name</th>
                  <th>Contract Address</th>
                  <th>Taped-Out Circuits</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedCpus.map((cpu) => (
                  <tr key={cpu.index}>
                    <td className="tabular" style={{ color: 'var(--copper)', fontWeight: 600 }}>
                      #{cpu.index}
                    </td>
                    <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{cpu.name}</td>
                    <td>{cpu.address}</td>
                    <td className="tabular">{cpu.circuitCount}</td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={cpu.circuitCount === 0}
                          onClick={() => onSelectCpuCircuit(cpu.index, 1)}
                        >
                          Inspect #1 <ArrowUpRight size={13} />
                        </button>
                        <a
                          href={`${XLAYER_CONFIG.explorerUrl}/address/${cpu.address}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          <ExternalLink size={12} />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
