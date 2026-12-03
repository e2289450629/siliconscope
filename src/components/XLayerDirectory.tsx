import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Database,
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
import { I18N, Lang } from '../i18n';

interface XLayerDirectoryProps {
  lang: Lang;
  seal: NetworkSealReport | null;
  cpus: CpuSummary[];
  loading: boolean;
  customRpcUrl: string;
  onChangeCustomRpc: (url: string) => void;
  onRefresh: (overrideRpc?: string) => void;
  onSelectCpuCircuit: (cpuIndex: number, circuitId: number) => void;
}

export const XLayerDirectory: React.FC<XLayerDirectoryProps> = ({
  lang,
  seal,
  cpus,
  loading,
  customRpcUrl,
  onChangeCustomRpc,
  onRefresh,
  onSelectCpuCircuit,
}) => {
  const t = I18N[lang];
  const [rpcDraft, setRpcDraft] = useState(customRpcUrl);
  const [rpcErr, setRpcErr] = useState<string | null>(null);
  const [onlyNonEmpty, setOnlyNonEmpty] = useState(false);
  const [lookupIdx, setLookupIdx] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookedUpCpu, setLookedUpCpu] = useState<CpuSummary | null>(null);
  const [lookupErr, setLookupErr] = useState<string | null>(null);

  const displayedCpus = useMemo(() => {
    const base =
      lookedUpCpu && !cpus.some((c) => c.index === lookedUpCpu.index)
        ? [lookedUpCpu, ...cpus]
        : cpus;
    return onlyNonEmpty ? base.filter((c) => c.circuitCount > 0) : base;
  }, [cpus, lookedUpCpu, onlyNonEmpty]);

  const handleLookupCpu = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(lookupIdx.trim(), 10);
    if (!Number.isInteger(num) || num < 0 || (seal && num >= seal.cpuCount)) {
      setLookupErr(seal ? `Enter 0..${seal.cpuCount - 1}` : 'Invalid CPU index');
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <section className="surface-card">
        <div className="surface-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h2 className="surface-title">
              <Database size={14} color="var(--accent)" /> {t.dirCpuTitle} ({seal ? seal.cpuCount : '...'})
            </h2>
            {seal && (
              <span className="badge badge-ok">
                Block #{seal.consensus.pinnedBlock.toLocaleString()}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <form onSubmit={(e) => void handleLookupCpu(e)} style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
              <input
                type="number"
                min={0}
                max={seal ? seal.cpuCount - 1 : 99999}
                className="text-input"
                style={{ height: '28px', width: '112px', fontSize: '11.5px' }}
                placeholder={t.dirLookupPlaceholder}
                value={lookupIdx}
                onChange={(e) => setLookupIdx(e.target.value)}
                aria-label="Lookup CPU index"
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={lookingUp}>
                {lookingUp ? <Loader2 size={11} className="spin" /> : <Search size={11} />} {t.dirLookupBtn}
              </button>
            </form>

            <button
              type="button"
              className={`preset-btn ${onlyNonEmpty ? 'active' : ''}`}
              style={{ height: '28px' }}
              onClick={() => setOnlyNonEmpty((v) => !v)}
            >
              {t.dirFilterNonEmpty}
            </button>

            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRefresh()} disabled={loading}>
              <RefreshCw size={12} className={loading ? 'spin' : undefined} />
            </button>
          </div>
        </div>

        {lookupErr && (
          <div style={{ padding: '10px 12px 0' }}>
            <div className="alert alert-fault">{lookupErr}</div>
          </div>
        )}

        <div className="table-well" style={{ border: 'none', borderRadius: 0 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>CPU #</th>
                <th>Name</th>
                <th>Contract</th>
                <th>Chips</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {displayedCpus.map((cpu) => (
                <tr key={cpu.index}>
                  <td className="tabular" style={{ color: 'var(--accent-ink)', fontWeight: 700 }}>
                    #{cpu.index}
                  </td>
                  <td style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>{cpu.name}</td>
                  <td>
                    {cpu.address.slice(0, 10)}...{cpu.address.slice(-6)}
                  </td>
                  <td className="tabular">{cpu.circuitCount}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${cpu.circuitCount > 0 ? 'btn-secondary' : 'btn-ghost'}`}
                        disabled={cpu.circuitCount === 0}
                        onClick={() => onSelectCpuCircuit(cpu.index, 1)}
                      >
                        {t.dirInspect} <ArrowUpRight size={11} />
                      </button>
                      <a
                        href={`${XLAYER_CONFIG.explorerUrl}/address/${cpu.address}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        <ExternalLink size={11} />
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <details className="drawer" open>
        <summary>
          <span>{t.dirSealTitle}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            {seal && (
              <span className="badge badge-ok">
                {seal.factorySealValid && seal.siteRegistrySealValid && seal.domainBindingSealValid
                  ? '3/3 VERIFIED'
                  : 'CHECK'}
              </span>
            )}
            <ChevronDown size={13} />
          </span>
        </summary>
        <div className="drawer-content">
          {seal && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
                {[
                  { name: 'ProcessorFactory', impl: seal.factoryImpl, valid: seal.factorySealValid },
                  { name: 'SiteRegistry DeWEB', impl: seal.siteRegistryImpl, valid: seal.siteRegistrySealValid },
                  { name: 'DomainBinding', impl: seal.domainBindingImpl, valid: seal.domainBindingSealValid },
                ].map((item) => (
                  <div key={item.name} className="led-readout-box">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                      <strong style={{ fontSize: '12px', color: 'var(--ink-primary)' }}>{item.name}</strong>
                      <span className={`badge ${item.valid ? 'badge-ok' : 'badge-fault'}`}>
                        {item.valid ? <CheckCircle2 size={10} /> : <ShieldAlert size={10} />}
                        {item.valid ? 'VERIFIED' : 'CHANGED'}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: '10.5px', color: 'var(--ink-tertiary)', wordBreak: 'break-all' }}>
                      {item.impl}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = rpcDraft.trim();
                  if (clean && !/^https?:\/\/\S+$/i.test(clean)) {
                    setRpcErr('URL must start with https:// or http://');
                    return;
                  }
                  setRpcErr(null);
                  onChangeCustomRpc(clean);
                  onRefresh(clean);
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}
              >
                <label className="field-label" htmlFor="custom-xlayer-rpc">
                  {t.dirCustomRpc}
                </label>
                <div className="input-row">
                  <input
                    id="custom-xlayer-rpc"
                    className="text-input"
                    style={{ flex: '1 1 240px', height: '30px' }}
                    placeholder="https://your-own-xlayer-node.example.com"
                    value={rpcDraft}
                    onChange={(e) => setRpcDraft(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                    {t.dirApplyRpc}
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
                {rpcErr && <span className="mono" style={{ fontSize: '10.5px', color: 'var(--fault)' }}>{rpcErr}</span>}
              </form>
            </>
          )}
        </div>
      </details>
    </div>
  );
};
