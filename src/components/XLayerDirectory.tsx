import React from 'react';
import { CheckCircle2, ExternalLink, RefreshCw, ShieldAlert, ArrowUpRight } from 'lucide-react';
import {
  CpuSummary,
  NetworkSealReport,
  XLAYER_CONFIG,
} from '../engine/xlayerRpc';

interface XLayerDirectoryProps {
  seal: NetworkSealReport | null;
  cpus: CpuSummary[];
  loading: boolean;
  onRefresh: () => void;
  onSelectCpuCircuit: (cpuIndex: number, circuitId: number) => void;
}

export const XLayerDirectory: React.FC<XLayerDirectoryProps> = ({
  seal,
  cpus,
  loading,
  onRefresh,
  onSelectCpuCircuit,
}) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* ERC-1967 Protocol Seal Audit */}
      <div className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            X Layer Protocol Seal &amp; Dual-RPC Integrity Audit (Area Code 2 · Chain ID 196)
          </h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={13} /> {loading ? 'Probing...' : 'Re-Probe X Layer'}
          </button>
        </div>

        <div className="panel-body">
          {seal ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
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
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: '13px' }}>{item.name}</strong>
                      <span className={`badge ${item.valid ? 'badge-ok' : 'badge-fault'}`}>
                        {item.valid ? <CheckCircle2 size={12} /> : <ShieldAlert size={12} />}
                        {item.valid ? 'VERIFIED' : 'CHANGED'}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
                      Proxy: {item.proxy}
                    </div>
                    <div className="mono" style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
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
            </>
          ) : (
            <div className="alert alert-copper">Connecting to OKX Primary RPC and dRPC X Layer nodes...</div>
          )}
        </div>
      </div>

      {/* Live X Layer Processor Registry */}
      <div className="panel">
        <div className="panel-head">
          <h3 className="panel-title">
            Live TapeOut Processors on X Layer ({seal ? `${seal.cpuCount} total deployed` : 'Loading...'})
          </h3>
          <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
            Showing Genesis (#0–#4) &amp; Latest Silicon Dies
          </span>
        </div>
        <div className="panel-body">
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
                {cpus.map((cpu) => (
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
