import React, { useMemo, useState } from 'react';
import { ArrowRight, Code2, Cpu } from 'lucide-react';
import { CURATED_XLAYER_CIRCUITS } from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface SiliconCatalogProps {
  lang: Lang;
  loadingCircuit: boolean;
  activeCanonicalName?: string;
  onSelectSpecimen: (cpuIndex: number, circuitId: number) => void;
  onOpenCompiler: () => void;
}

type SpecimenFilter = 'all' | 'comb' | 'seq' | 'deweb';

const DIE_MICROGRAPH_MAP: Record<string, string> = {
  '0-1': '/art/die-xor.jpg',
  '1-1': '/art/die-oscillator.jpg',
  '2-1': '/art/die-compact.jpg',
  '476-1': '/art/die-tapegate.jpg',
  '12-7': '/art/die-xor.jpg',
};

export const SiliconCatalog: React.FC<SiliconCatalogProps> = ({
  lang,
  loadingCircuit,
  activeCanonicalName,
  onSelectSpecimen,
  onOpenCompiler,
}) => {
  const t = I18N[lang];
  const [filter, setFilter] = useState<SpecimenFilter>('all');

  const items = useMemo(() => {
    // Surface SiliconScope's own live-taped-out 0x02 REF chip right after Genesis #0
    const ordered = [...CURATED_XLAYER_CIRCUITS].sort((a, b) => {
      const rank = (x: typeof a) =>
        x.cpuIndex === 0 ? 0 : x.cpuIndex === 12 ? 1 : x.cpuIndex === 1 ? 2 : x.cpuIndex === 2 ? 3 : 4;
      return rank(a) - rank(b);
    });
    if (filter === 'all') return ordered;
    return ordered.filter((c) => {
      const key = `${c.cpuIndex}-${c.circuitId}`;
      const meta = t.specimens[key];
      if (!meta) return true;
      if (filter === 'comb') return meta.category === 'comb' || key === '0-1';
      if (filter === 'seq') return meta.category === 'seq';
      return meta.category === 'deweb' || key === '2-1';
    });
  }, [filter, t.specimens]);

  return (
    <aside className="wafer-cassette" aria-label="Onchain Wafer Specimens">
      <div className="cassette-head">
        <div className="cassette-title-row">
          <span className="cassette-title">
            <Cpu size={13} color="var(--accent)" />
            {t.cassetteTitle}
          </span>
          <span className="mono" style={{ fontSize: '10px', color: 'var(--ink-muted)' }}>
            CHAIN 196
          </span>
        </div>

        <div className="cassette-filters" role="tablist">
          {(
            [
              { id: 'all', label: t.filterAll },
              { id: 'comb', label: t.filterComb },
              { id: 'seq', label: t.filterSeq },
              { id: 'deweb', label: t.filterDeweb },
            ] as Array<{ id: SpecimenFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`cassette-filter-pill ${filter === f.id ? 'active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="specimen-list">
        {items.map((c) => {
          const key = `${c.cpuIndex}-${c.circuitId}`;
          const meta = t.specimens[key];
          const canonical = `${c.circuitId}.2.${c.cpuIndex}.tape`;
          const isSelected = activeCanonicalName === canonical;
          const dieSrc = DIE_MICROGRAPH_MAP[key] ?? '/art/die-xor.jpg';

          return (
            <button
              key={key}
              type="button"
              disabled={loadingCircuit}
              className={`specimen-row ${isSelected ? 'selected' : ''}`}
              onClick={() => onSelectSpecimen(c.cpuIndex, c.circuitId)}
            >
              <div className="specimen-die-thumb">
                <img src={dieSrc} alt={`${meta?.name ?? c.cpuName} GDSII floorplan`} />
              </div>

              <div className="specimen-info">
                <div className="specimen-top-line">
                  <span className="specimen-name">{meta?.name ?? `${c.cpuName} #${c.circuitId}`}</span>
                  <span className={`specimen-state-tag ${isSelected ? 'active' : ''}`}>
                    {isSelected ? t.activeProbeTag : meta?.badge ?? c.tag}
                  </span>
                </div>

                <div className="specimen-arch">{meta?.arch ?? c.tag}</div>

                <div className="specimen-bottom-line">
                  <span className="specimen-code">{meta?.code ?? canonical}</span>
                  <span className="specimen-cpu">CPU #{c.cpuIndex}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="synth-quick-box">
        <div className="synth-quick-head">
          <Code2 size={13} color="var(--accent)" />
          <span>{t.synthCalloutTitle}</span>
        </div>
        <p className="synth-quick-desc">{t.synthCalloutDesc}</p>
        <button type="button" className="btn btn-secondary btn-sm btn-full" onClick={onOpenCompiler}>
          <span>{t.synthCalloutBtn}</span>
          <ArrowRight size={11} />
        </button>
      </div>
    </aside>
  );
};
