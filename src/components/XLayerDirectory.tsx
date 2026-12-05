import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  isSafeCustomRpcUrl,
  NetworkSealReport,
  XLAYER_CONFIG,
} from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface XLayerDirectoryProps {
  lang: Lang;
  seal: NetworkSealReport | null;
  cpus: CpuSummary[];
  loading: boolean;
  directoryError?: string | null;
  customRpcUrl: string;
  onChangeCustomRpc: (url: string) => void;
  onRefresh: (overrideRpc?: string) => void;
  onSelectCpuCircuit: (cpuIndex: number, circuitId: number) => void;
}

const PAGE_SIZE = 12;

export const XLayerDirectory: React.FC<XLayerDirectoryProps> = ({
  lang,
  seal,
  cpus,
  loading,
  directoryError,
  customRpcUrl,
  onChangeCustomRpc,
  onRefresh,
  onSelectCpuCircuit,
}) => {
  const t = I18N[lang];
  const [rpcDraft, setRpcDraft] = useState(customRpcUrl);
  const [rpcErr, setRpcErr] = useState<string | null>(null);
  const [onlyNonEmpty, setOnlyNonEmpty] = useState(false);
  const [sortOrder, setSortOrder] = useState<'newest' | 'genesis'>('genesis');
  const [page, setPage] = useState(0);
  const [pageItems, setPageItems] = useState<CpuSummary[]>([]);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [lookupIdx, setLookupIdx] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookedUpCpu, setLookedUpCpu] = useState<CpuSummary | null>(null);
  const [lookupErr, setLookupErr] = useState<string | null>(null);

  const pageCacheRef = useRef<Map<string, CpuSummary[]>>(new Map());
  const reqSeqRef = useRef(0);

  const totalCpus = seal?.cpuCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCpus / PAGE_SIZE));

  const computePageIndices = useCallback(
    (pageNum: number, order: 'newest' | 'genesis', count: number): number[] => {
      if (count <= 0) return [];
      if (order === 'genesis') {
        const start = pageNum * PAGE_SIZE;
        const end = Math.min(count, start + PAGE_SIZE);
        const out: number[] = [];
        for (let i = start; i < end; i++) out.push(i);
        return out;
      }
      const endDesc = count - 1 - pageNum * PAGE_SIZE;
      const startDesc = Math.max(0, endDesc - PAGE_SIZE + 1);
      const out: number[] = [];
      for (let i = endDesc; i >= startDesc; i--) out.push(i);
      return out;
    },
    []
  );

  // Clear local page cache when custom RPC changes and clamp page when totalPages changes
  useEffect(() => {
    pageCacheRef.current.clear();
  }, [customRpcUrl]);

  useEffect(() => {
    setPage((p) => Math.min(p, Math.max(0, totalPages - 1)));
  }, [totalPages]);

  useEffect(() => {
    if (totalCpus <= 0) return;
    const clampedPage = Math.min(page, totalPages - 1);
    const cacheKey = `${customRpcUrl}::${sortOrder}::${clampedPage}::${totalCpus}`;
    const cached = pageCacheRef.current.get(cacheKey);
    if (cached) {
      setPageItems(cached);
      setPageErr(null);
      return;
    }

    const indices = computePageIndices(clampedPage, sortOrder, totalCpus);
    if (indices.length === 0) return;

    const seq = ++reqSeqRef.current;
    setLoadingPage(true);
    setPageErr(null);
    void fetchCpuWindow(indices, seal?.consensus, customRpcUrl || undefined)
      .then((res) => {
        if (seq !== reqSeqRef.current) return;
        pageCacheRef.current.set(cacheKey, res);
        setPageItems(res);
      })
      .catch((err) => {
        if (seq !== reqSeqRef.current) return;
        setPageErr(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (seq === reqSeqRef.current) setLoadingPage(false);
      });
  }, [page, sortOrder, totalCpus, totalPages, seal?.consensus, customRpcUrl, computePageIndices]);

  const activeRows = pageItems.length > 0 ? pageItems : cpus;

  const displayedCpus = useMemo(() => {
    let base =
      lookedUpCpu && !activeRows.some((c) => c.index === lookedUpCpu.index)
        ? [lookedUpCpu, ...activeRows]
        : activeRows;
    if (onlyNonEmpty) {
      base = base.filter((c) => c.circuitCount > 0);
    }
    const q = filterText.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q) ||
          `#${c.index}`.includes(q)
      );
    }
    return base;
  }, [activeRows, lookedUpCpu, onlyNonEmpty, filterText]);

  const handleLookupCpu = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = lookupIdx.trim();
    if (!/^\d+$/.test(raw)) {
      setLookupErr(seal ? `Enter 0..${seal.cpuCount - 1}` : 'Invalid CPU index');
      return;
    }
    const num = Number.parseInt(raw, 10);
    if (!Number.isSafeInteger(num) || num < 0 || (seal && num >= seal.cpuCount)) {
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

  const maxIndexLabel = totalCpus > 0 ? `Index 0..${totalCpus - 1}` : 'Index 0..484';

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
            <div className="seg-control" role="tablist" aria-label="CPU sort order">
              <button
                type="button"
                role="tab"
                aria-selected={sortOrder === 'genesis'}
                className={`seg-btn ${sortOrder === 'genesis' ? 'active' : ''}`}
                onClick={() => {
                  setSortOrder('genesis');
                  setPage(0);
                }}
              >
                Genesis 0..
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sortOrder === 'newest'}
                className={`seg-btn ${sortOrder === 'newest' ? 'active' : ''}`}
                onClick={() => {
                  setSortOrder('newest');
                  setPage(0);
                }}
              >
                Newest
              </button>
            </div>

            <form onSubmit={(e) => void handleLookupCpu(e)} style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
              <input
                type="number"
                min={0}
                max={seal ? seal.cpuCount - 1 : 99999}
                className="text-input"
                style={{ height: '28px', width: '116px', fontSize: '11.5px' }}
                placeholder={maxIndexLabel}
                value={lookupIdx}
                onChange={(e) => setLookupIdx(e.target.value)}
                aria-label="Lookup CPU index"
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={lookingUp}>
                {lookingUp ? <Loader2 size={11} className="spin" /> : <Search size={11} />} {t.dirLookupBtn}
              </button>
            </form>

            <input
              type="text"
              className="text-input"
              style={{ height: '28px', width: '140px', fontSize: '11.5px' }}
              placeholder="Filter name / 0x..."
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              aria-label="Filter displayed CPUs"
            />

            <button
              type="button"
              className={`preset-btn ${onlyNonEmpty ? 'active' : ''}`}
              style={{ height: '28px' }}
              onClick={() => setOnlyNonEmpty((v) => !v)}
            >
              {t.dirFilterNonEmpty}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                pageCacheRef.current.clear();
                onRefresh();
              }}
              disabled={loading || loadingPage}
              aria-label="Refresh processor directory"
            >
              <RefreshCw size={12} className={loading || loadingPage ? 'spin' : undefined} />
            </button>
          </div>
        </div>

        {(directoryError || lookupErr || pageErr) && (
          <div style={{ padding: '10px 12px 0' }}>
            <div className="alert alert-fault">{directoryError ?? lookupErr ?? pageErr}</div>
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
                <th>Probe Circuits</th>
              </tr>
            </thead>
            <tbody>
              {loadingPage && displayedCpus.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '24px' }}>
                    <Loader2 size={14} className="spin" style={{ verticalAlign: 'middle', marginRight: '6px' }} />
                    Loading X Layer ProcessorFactory page...
                  </td>
                </tr>
              ) : displayedCpus.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '20px', color: 'var(--ink-tertiary)' }}>
                    No processors match current filter on this page. Try disabling &ldquo;Non-Empty Only&rdquo; or switching pages.
                  </td>
                </tr>
              ) : (
                displayedCpus.map((cpu) => {
                  const quickIds: number[] = [];
                  if (cpu.circuitCount >= 1) {
                    const maxQuick = Math.min(cpu.circuitCount, 3);
                    for (let id = 1; id <= maxQuick; id++) quickIds.push(id);
                    if (cpu.circuitCount > 3) quickIds.push(cpu.circuitCount);
                  }
                  return (
                    <tr key={cpu.index}>
                      <td className="tabular" style={{ color: 'var(--accent-ink)', fontWeight: 700 }}>
                        #{cpu.index}
                      </td>
                      <td style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>{cpu.name}</td>
                      <td>
                        {cpu.address.slice(0, 10)}...{cpu.address.slice(-6)}
                      </td>
                      <td className="tabular">
                        <span className={`badge ${cpu.circuitCount > 0 ? 'badge-ok' : 'badge-neutral'}`}>
                          {cpu.circuitCount}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
                          {quickIds.length === 0 ? (
                            <button type="button" className="btn btn-ghost btn-sm" disabled>
                              Empty
                            </button>
                          ) : (
                            quickIds.map((cid, idx) => (
                              <button
                                key={cid}
                                type="button"
                                className={`btn btn-sm ${idx === 0 ? 'btn-secondary' : 'btn-ghost'}`}
                                style={{ height: '24px', padding: '0 7px', fontSize: '10.5px' }}
                                onClick={() => onSelectCpuCircuit(cpu.index, cid)}
                                title={`Open ${cid}.2.${cpu.index}.tape`}
                              >
                                {idx === 0 ? `Probe #${cid}` : `#${cid}`}
                                {idx === 0 && <ArrowUpRight size={10} />}
                              </button>
                            ))
                          )}
                          <a
                            href={`${XLAYER_CONFIG.explorerUrl}/address/${cpu.address}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-ghost btn-sm"
                            style={{ textDecoration: 'none', height: '24px', padding: '0 6px' }}
                            title="View on OKLink"
                          >
                            <ExternalLink size={11} />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Full Mainnet Pagination Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '8px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--bg-canvas)',
            flexWrap: 'wrap',
          }}
        >
          <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
            {totalCpus > 0
              ? `Page ${page + 1} / ${totalPages} · ${totalCpus} deployed CPUs on X Layer`
              : 'Syncing ProcessorFactory...'}
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page <= 0 || loadingPage}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={12} /> Prev
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page >= totalPages - 1 || loadingPage}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next <ChevronRight size={12} />
            </button>
          </div>
        </div>
      </section>

      <details className="drawer" open>
        <summary>
          <span>{t.dirSealTitle}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            {seal && (
              <span
                className={`badge ${
                  seal.factorySealValid && seal.siteRegistrySealValid && seal.domainBindingSealValid
                    ? 'badge-ok'
                    : 'badge-fault'
                }`}
              >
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
                  if (!isSafeCustomRpcUrl(clean)) {
                    setRpcErr('Custom RPC must use https:// (or http://localhost for local nodes)');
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
