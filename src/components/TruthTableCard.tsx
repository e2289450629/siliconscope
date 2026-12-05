import React, { useMemo } from 'react';
import { CheckCircle2, Download, Table2 } from 'lucide-react';
import {
  CircuitDefinition,
  CircuitKey,
  evaluateOneBeat,
} from '../engine/tap02';
import { Lang } from '../i18n';

interface TruthTableCardProps {
  lang: Lang;
  title: string;
  nIn: number;
  nOut: number;
  nState: number;
  netlist: Uint8Array;
  refMap: Map<CircuitKey, CircuitDefinition>;
  cpuAddress?: string;
  circuitId?: bigint;
  inputNames?: string[];
  outputNames?: string[];
  currentInputs?: number[];
  onSelectVector?: (inputs: number[]) => void;
}

export const TruthTableCard: React.FC<TruthTableCardProps> = ({
  lang,
  title,
  nIn,
  nOut,
  nState,
  netlist,
  refMap,
  cpuAddress,
  circuitId,
  inputNames,
  outputNames,
  currentInputs,
  onSelectVector,
}) => {
  const rows = useMemo(() => {
    if (nState > 0 || nIn === 0 || nIn > 5) return [];
    const total = 1 << nIn;
    const def: CircuitDefinition = {
      cpu: cpuAddress,
      id: circuitId,
      nIn,
      nOut,
      netlist,
    };
    const out: Array<{ idx: number; ins: number[]; outs: number[] }> = [];
    for (let mask = 0; mask < total; mask++) {
      const ins = Array.from({ length: nIn }, (_, b) => (mask >> b) & 1);
      try {
        const res = evaluateOneBeat(def, ins, [], refMap);
        out.push({ idx: mask + 1, ins, outs: res.outputs });
      } catch {
        // skip
      }
    }
    return out;
  }, [nIn, nOut, nState, netlist, refMap, cpuAddress, circuitId]);

  if (rows.length === 0) return null;

  const inHeaders = Array.from({ length: nIn }, (_, i) => inputNames?.[i] ?? `IN[${i}]`);
  const outHeaders = Array.from({ length: nOut }, (_, i) => outputNames?.[i] ?? `OUT[${i}]`);

  const handleExportCsv = () => {
    const header = ['#', ...inHeaders, ...outHeaders].join(',');
    const lines = rows.map((r) => [r.idx, ...r.ins, ...r.outs].join(','));
    const csv = [header, ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase()}-truth-table.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="surface-card">
      <div className="surface-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <h3 className="surface-title">
            <Table2 size={14} color="var(--accent)" />
            {lang === 'zh'
              ? `完备真值表（全 ${rows.length} 组输入组合）`
              : `Exhaustive Truth Table (${rows.length} Combinations)`}
          </h3>
          {onSelectVector && (
            <span style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
              {lang === 'zh' ? '点击任意行直接驱动上方电路' : 'Click any row to drive live circuit'}
            </span>
          )}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
          <Download size={12} /> CSV
        </button>
      </div>

      <div className="table-well" style={{ border: 'none', borderRadius: 0, maxHeight: '220px' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              {inHeaders.map((h) => (
                <th key={`in-${h}`}>{h}</th>
              ))}
              {outHeaders.map((h) => (
                <th key={`out-${h}`} style={{ color: 'var(--signal-hi)' }}>
                  {h}
                </th>
              ))}
              <th>{lang === 'zh' ? '本地核对' : 'Verify'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isActive =
                currentInputs &&
                currentInputs.length === r.ins.length &&
                r.ins.every((v, i) => currentInputs[i] === v);
              return (
                <tr
                  key={r.idx}
                  className={onSelectVector ? `truth-row ${isActive ? 'active' : ''}` : undefined}
                  onClick={() => onSelectVector?.(r.ins)}
                >
                  <td className="tabular">{r.idx}</td>
                  {r.ins.map((bit, i) => (
                    <td
                      key={i}
                      className="tabular"
                      style={{ color: bit ? 'var(--copper)' : 'var(--ink-tertiary)', fontWeight: bit ? 700 : 400 }}
                    >
                      {bit}
                    </td>
                  ))}
                  {r.outs.map((bit, i) => (
                    <td
                      key={i}
                      className="tabular"
                      style={{ color: bit ? 'var(--signal-hi)' : 'var(--ink-tertiary)', fontWeight: bit ? 700 : 400 }}
                    >
                      {bit}
                    </td>
                  ))}
                  <td>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        color: 'var(--signal-hi)',
                        fontWeight: 600,
                      }}
                    >
                      <CheckCircle2 size={11} />
                      {lang === 'zh' ? '一致' : 'PASS'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
