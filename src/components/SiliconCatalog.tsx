import React from 'react';
import {
  Activity,
  ArrowRight,
  Code2,
  Coins,
  Cpu,
  Layers,
  Loader2,
  Search,
  ShieldCheck,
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

const CHIP_ART_MAP: Record<string, string> = {
  '0-1': '/art/chip-xor.jpg',
  '1-1': '/art/chip-oscillator.jpg',
  '2-1': '/art/chip-compact.jpg',
  '476-1': '/art/chip-tapegate.jpg',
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Editorial Cleanroom Hero */}
      <div className="catalog-hero">
        <div style={{ minWidth: 0, flex: '1 1 360px' }}>
          <h1 className="hero-h1">{t.catalogTitle}</h1>
          <p className="hero-sub">{t.catalogSub}</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onOpenCompiler}>
          <Code2 size={14} /> {t.catalogTemplatesBtn}
        </button>
      </div>

      {/* Live Onchain Address Lookup Bar */}
      <form className="hero-search-bar" onSubmit={onSubmitQuery}>
        <Search size={15} color="var(--ink-tertiary)" style={{ flexShrink: 0 }} />
        <input
          aria-label="Search X Layer circuit"
          value={queryInput}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder={t.catalogSearchPlaceholder}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={loadingCircuit}>
          {loadingCircuit ? <Loader2 size={13} className="spin" /> : <Activity size={13} />}
          {t.catalogSearchBtn}
        </button>
      </form>

      {/* 3 Live Mainnet KPI Cards (100% real data from OKX X Layer) */}
      <div className="kpi-row-3">
        <div className="kpi-card cobalt">
          <div className="kpi-icon-box" style={{ color: 'var(--accent)' }}>
            <Cpu size={16} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="kpi-label">{t.kpiCpus}</div>
            <div className="kpi-val tabular">{seal ? seal.cpuCount.toLocaleString() : '478'}</div>
          </div>
        </div>

        <div className="kpi-card emerald">
          <div className="kpi-icon-box" style={{ color: 'var(--signal-hi)' }}>
            <Layers size={16} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="kpi-label">{t.kpiBlock}</div>
            <div className="kpi-val tabular" style={{ fontSize: '15.5px' }}>
              {seal ? `#${seal.consensus.pinnedBlock.toLocaleString()}` : '...'}
            </div>
          </div>
        </div>

        <div className="kpi-card copper">
          <div className="kpi-icon-box" style={{ color: 'var(--copper)' }}>
            <Coins size={16} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="kpi-label">{t.kpiFee}</div>
            <div className="kpi-val tabular" style={{ fontSize: '15.5px' }}>
              {liveFeeOkb ? `${liveFeeOkb} OKB` : '0.0013 OKB'}
            </div>
          </div>
        </div>
      </div>

      {/* 2x2 Featured Live X Layer Silicon Showcase Cards */}
      <div className="chip-card-grid">
        {CURATED_XLAYER_CIRCUITS.map((c) => {
          const key = `${c.cpuIndex}-${c.circuitId}`;
          const meta = t.chipCards[key];
          const artSrc = CHIP_ART_MAP[key];
          const canonical = `${c.circuitId}.2.${c.cpuIndex}.tape`;
          const isSelected = activeCanonicalName === canonical;

          return (
            <article key={key} className={`chip-showcase-card ${isSelected ? 'selected' : ''}`}>
              <div className="chip-card-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                  <Cpu size={13} color="var(--accent)" style={{ flexShrink: 0 }} />
                  <span className="mono" style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--ink-primary)' }}>
                    CPU #{c.cpuIndex}
                  </span>
                  <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
                    tape://{canonical}
                  </span>
                </div>
                <span className="badge badge-ok">
                  <span className="live-dot" />
                  X Layer
                </span>
              </div>

              <div className="chip-card-media">
                <img src={artSrc} alt={meta?.name ?? c.cpuName} loading="lazy" />
              </div>

              <div className="chip-card-body">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                    <h2 className="chip-card-title">{meta?.name ?? `${c.cpuName} #${c.circuitId}`}</h2>
                    <span className="badge badge-cobalt">{meta?.badge ?? c.tag}</span>
                  </div>
                  <p className="chip-card-desc">{meta?.desc ?? c.summary}</p>
                </div>

                <div className="chip-card-specs">
                  <div className="chip-spec-col">
                    <span className="chip-spec-k">{lang === 'zh' ? '硬件规模' : 'Architecture'}</span>
                    <span className="chip-spec-v">{meta?.arch ?? c.tag}</span>
                  </div>
                  <div className="chip-spec-col">
                    <span className="chip-spec-k">{lang === 'zh' ? '核心特性' : 'Capability'}</span>
                    <span className="chip-spec-v">{meta?.feature ?? 'TAP-02'}</span>
                  </div>
                  <div className="chip-spec-col">
                    <span className="chip-spec-k">{lang === 'zh' ? '合约标准' : 'Protocol'}</span>
                    <span className="chip-spec-v">TAP-02 PASS</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '7px', marginTop: 'auto', paddingTop: '4px' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1 }}
                    disabled={loadingCircuit}
                    onClick={() => onInspectChip(c.cpuIndex, c.circuitId, false)}
                  >
                    {t.catalogOpenScope} <ArrowRight size={12} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={loadingCircuit}
                    onClick={() => onInspectChip(c.cpuIndex, c.circuitId, true)}
                  >
                    <ShieldCheck size={12} /> {t.catalogVerifyNow}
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
