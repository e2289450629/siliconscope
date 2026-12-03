import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Cpu,
  FileCode2,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  Search,
  Server,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { CURATED_XLAYER_CIRCUITS, NetworkSealReport } from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface SiliconCatalogProps {
  lang: Lang;
  queryInput: string;
  loadingCircuit: boolean;
  seal: NetworkSealReport | null;
  liveFeeOkb: string | null;
  activeCanonicalName?: string;
  onChangeQuery: (val: string) => void;
  onSubmitQuery: (e: React.FormEvent) => void;
  onInspectChip: (cpuIndex: number, circuitId: number, goToProof?: boolean) => void;
  onOpenCompiler: () => void;
}

type FilterTab = 'all' | 'comb' | 'seq' | 'deweb';

const CHIP_ART_MAP: Record<string, { src: string; pos?: string }> = {
  '0-1': { src: '/art/chip-xor.jpg', pos: 'center 46%' },
  '1-1': { src: '/art/chip-oscillator.jpg', pos: 'center 46%' },
  '2-1': { src: '/art/chip-compact.jpg', pos: 'center 26%' },
  '476-1': { src: '/art/chip-tapegate.jpg', pos: 'center 46%' },
};

export const SiliconCatalog: React.FC<SiliconCatalogProps> = ({
  lang,
  queryInput,
  loadingCircuit,
  seal,
  liveFeeOkb,
  activeCanonicalName,
  onChangeQuery,
  onSubmitQuery,
  onInspectChip,
  onOpenCompiler,
}) => {
  const t = I18N[lang];
  const [filter, setFilter] = useState<FilterTab>('all');

  const filteredCircuits = useMemo(() => {
    if (filter === 'all') return CURATED_XLAYER_CIRCUITS;
    return CURATED_XLAYER_CIRCUITS.filter((c) => {
      const key = `${c.cpuIndex}-${c.circuitId}`;
      const meta = t.chipCards[key];
      if (!meta) return true;
      if (filter === 'comb') return meta.category === 'comb' || key === '0-1';
      if (filter === 'seq') return meta.category === 'seq';
      return meta.category === 'deweb';
    });
  }, [filter, t.chipCards]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
      {/* Cleanroom Editorial Hero */}
      <div className="catalog-hero">
        <div style={{ minWidth: 0 }}>
          <h1 className="hero-h1">{t.catalogTitle}</h1>
          <p className="hero-sub">{t.catalogSub}</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenCompiler}>
          <BookOpen size={12} /> {t.catalogTemplatesBtn}
        </button>
      </div>

      {/* Prominent Specification Search Bar */}
      <form className="hero-search-bar" onSubmit={onSubmitQuery}>
        <Search size={14} color="var(--ink-tertiary)" style={{ flexShrink: 0 }} />
        <input
          aria-label="Search X Layer TAP-02 silicon"
          value={queryInput}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder={t.catalogSearchPlaceholder}
        />
        <button type="submit" className="hero-search-submit" disabled={loadingCircuit}>
          {loadingCircuit && <Loader2 size={12} className="spin" />}
          {t.catalogSearchBtn}
        </button>
      </form>

      {/* 3 Calm Tinted Metrology Metric Cards (Zero traffic-light rainbow) */}
      <div className="kpi-row-3">
        <div className="kpi-card primary-tint">
          <div className="kpi-icon-box">
            <Server size={14} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="kpi-label">{t.kpiCpus}</div>
            <div className="kpi-val tabular">
              <span>{seal ? seal.cpuCount.toLocaleString() : '478'}</span>
              <span className="kpi-unit">{t.kpiCpusUnit}</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon-box">
            <Layers size={14} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="kpi-label">{t.kpiBlock}</div>
            <div className="kpi-val tabular" style={{ fontSize: '15px' }}>
              {seal ? `#${seal.consensus.pinnedBlock.toLocaleString()}` : '#77,509,687'}
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon-box">
            <FileCode2 size={14} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="kpi-label">{t.kpiFee}</div>
            <span className="kpi-code-chip tabular">
              TAP-02 / {liveFeeOkb ? `${liveFeeOkb} OKB` : '0.0013 OKB'}
            </span>
          </div>
        </div>
      </div>

      {/* Category Filter Sub-Tabs + Secondary Action */}
      <div className="catalog-subbar">
        <div className="subtab-group" role="tablist" aria-label="Silicon category filter">
          {(
            [
              { id: 'all', label: t.subtabAll },
              { id: 'comb', label: t.subtabComb },
              { id: 'seq', label: t.subtabSeq },
              { id: 'deweb', label: t.subtabDeweb },
            ] as Array<{ id: FilterTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={`subtab-btn ${filter === item.id ? 'active' : ''}`}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{ marginBottom: '4px' }}
          onClick={onOpenCompiler}
        >
          <Plus size={12} /> {t.registerChipBtn.replace(/^\+\s*/, '')}
        </button>
      </div>

      {/* Compact 2x2 Industrial Wafer Prober Workstation Cards */}
      <div className="chip-card-grid">
        {filteredCircuits.map((c) => {
          const key = `${c.cpuIndex}-${c.circuitId}`;
          const meta = t.chipCards[key];
          const art = CHIP_ART_MAP[key] ?? { src: '/art/chip-xor.jpg', pos: 'center' };
          const canonical = `${c.circuitId}.2.${c.cpuIndex}.tape`;
          const isSelected = activeCanonicalName === canonical;

          return (
            <article key={key} className={`chip-showcase-card ${isSelected ? 'selected' : ''}`}>
              <div className="chip-card-top">
                <span className="chip-station-name">
                  <Server size={12} color="var(--ink-tertiary)" style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {meta?.station ?? `CPU #${c.cpuIndex}`}
                  </span>
                </span>
                <span className="badge badge-ok">
                  <span className="live-dot" />
                  {meta?.status ?? 'Live'}
                </span>
              </div>

              <div className="chip-card-media">
                <img
                  src={art.src}
                  alt={meta?.name ?? c.cpuName}
                  style={{ objectPosition: art.pos }}
                  loading="lazy"
                />
              </div>

              <div className="chip-card-body">
                <div className="chip-title-row">
                  <Cpu size={14} className="chip-title-icon" />
                  <div style={{ minWidth: 0 }}>
                    <h2 className="chip-card-title">{meta?.name ?? `${c.cpuName} #${c.circuitId}`}</h2>
                    <p className="chip-card-desc">{meta?.desc ?? c.summary}</p>
                  </div>
                </div>

                <div className="chip-card-specs">
                  <div className="chip-spec-col">
                    <span className="chip-spec-k">
                      <BarChart3 size={10} /> {t.specColScale}
                    </span>
                    <span className="chip-spec-v tabular">{meta?.gates ?? c.tag}</span>
                  </div>
                  <div className="chip-spec-col">
                    <span className="chip-spec-k">
                      <FileCode2 size={10} /> {t.specColStandard}
                    </span>
                    <span className="chip-spec-pill">{meta?.specCode ?? canonical}</span>
                  </div>
                  <div className="chip-spec-col">
                    <span className="chip-spec-k">
                      <Sliders size={10} /> {t.specColAdapter}
                    </span>
                    <span className="chip-spec-v">{meta?.capability ?? 'TAP-02'}</span>
                  </div>
                </div>

                <div className="chip-card-actions">
                  <button
                    type="button"
                    className="btn-card-inspect"
                    disabled={loadingCircuit}
                    onClick={() => onInspectChip(c.cpuIndex, c.circuitId, false)}
                  >
                    <Maximize2 size={11} /> {t.catalogOpenScope}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ height: '30px' }}
                    disabled={loadingCircuit}
                    onClick={() => onInspectChip(c.cpuIndex, c.circuitId, true)}
                  >
                    <ShieldCheck size={11} /> {t.catalogVerifyNow}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
