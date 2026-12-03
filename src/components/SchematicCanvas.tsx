import React, { useMemo, useState } from 'react';
import { DecodedNetlist, NetlistElement } from '../engine/tap02';

interface SchematicCanvasProps {
  decoded: DecodedNetlist;
  signals: number[];
  inputNames?: string[];
  outputNames?: string[];
  drillLabel?: string;
  onInspectRef?: (cpuAddress: string, circuitId: bigint) => void;
}

interface PositionedNode {
  id: string;
  signal: number;
  kind: 'INPUT' | 'NAND' | 'LATCH' | 'REF' | 'OUTPUT';
  label: string;
  sublabel: string;
  layer: number;
  x: number;
  y: number;
  inSignals: number[];
  outSignals: number[];
  element?: NetlistElement;
}

const MAX_RENDER_ELEMENTS = 48;

export const SchematicCanvas: React.FC<SchematicCanvasProps> = ({
  decoded,
  signals,
  inputNames,
  outputNames,
  drillLabel = 'Drill into REF Subcircuit:',
  onInspectRef,
}) => {
  const [selectedSignal, setSelectedSignal] = useState<number | null>(null);

  const graph = useMemo(() => {
    const truncated = decoded.elements.length > MAX_RENDER_ELEMENTS;
    const visibleElements = truncated
      ? decoded.elements.slice(0, MAX_RENDER_ELEMENTS)
      : decoded.elements;

    const signalLayer = new Map<number, number>();
    signalLayer.set(0, 0);
    signalLayer.set(1, 0);

    const nodes: PositionedNode[] = [];
    const maxInputsShown = Math.min(decoded.nIn, 16);

    // Check whether visible elements reference constant 0 (s0) or constant 1 (s1)
    let usesConst0 = false;
    let usesConst1 = false;
    for (const el of visibleElements) {
      if (el.op === 'NAND') {
        if (el.a === 0 || el.b === 0) usesConst0 = true;
        if (el.a === 1 || el.b === 1) usesConst1 = true;
      } else if (el.op === 'LATCH') {
        if (el.d === 0) usesConst0 = true;
        if (el.d === 1) usesConst1 = true;
      } else {
        for (const s of el.ins) {
          if (s === 0) usesConst0 = true;
          if (s === 1) usesConst1 = true;
        }
      }
    }

    if (usesConst0) {
      nodes.push({
        id: 'const-0',
        signal: 0,
        kind: 'INPUT',
        label: 'CONST 0',
        sublabel: 's0 (GND)',
        layer: 0,
        x: 0,
        y: 0,
        inSignals: [],
        outSignals: [0],
      });
    }
    if (usesConst1) {
      nodes.push({
        id: 'const-1',
        signal: 1,
        kind: 'INPUT',
        label: 'CONST 1',
        sublabel: 's1 (VDD)',
        layer: 0,
        x: 0,
        y: 0,
        inSignals: [],
        outSignals: [1],
      });
    }

    for (let i = 0; i < maxInputsShown; i++) {
      const sig = 2 + i;
      signalLayer.set(sig, 0);
      nodes.push({
        id: `in-${sig}`,
        signal: sig,
        kind: 'INPUT',
        label: inputNames?.[i] ?? `IN[${i}]`,
        sublabel: `s${sig}`,
        layer: 0,
        x: 0,
        y: 0,
        inSignals: [],
        outSignals: [sig],
      });
    }

    // Reserve layers for elements
    let maxElemLayer = 1;
    for (const el of visibleElements) {
      if (el.op === 'LATCH') {
        signalLayer.set(el.outSignal, 1);
        nodes.push({
          id: `el-${el.index}`,
          signal: el.outSignal,
          kind: 'LATCH',
          label: `LATCH #${el.stateBitIndex}`,
          sublabel: `d=s${el.d} -> s${el.outSignal}`,
          layer: 1,
          x: 0,
          y: 0,
          inSignals: [el.d],
          outSignals: [el.outSignal],
          element: el,
        });
      } else if (el.op === 'NAND') {
        const la = signalLayer.get(el.a) ?? 0;
        const lb = signalLayer.get(el.b) ?? 0;
        const layer = Math.min(8, Math.max(la, lb) + 1);
        signalLayer.set(el.outSignal, layer);
        if (layer > maxElemLayer) maxElemLayer = layer;
        nodes.push({
          id: `el-${el.index}`,
          signal: el.outSignal,
          kind: 'NAND',
          label: `NAND`,
          sublabel: `(${el.a},${el.b})->s${el.outSignal}`,
          layer,
          x: 0,
          y: 0,
          inSignals: [el.a, el.b],
          outSignals: [el.outSignal],
          element: el,
        });
      } else {
        const maxIn = el.ins.reduce((acc, s) => Math.max(acc, signalLayer.get(s) ?? 0), 0);
        const layer = Math.min(8, maxIn + 1);
        const outs: number[] = [];
        for (let k = 0; k < el.nOuts; k++) {
          signalLayer.set(el.firstOutSignal + k, layer);
          outs.push(el.firstOutSignal + k);
        }
        if (layer > maxElemLayer) maxElemLayer = layer;
        nodes.push({
          id: `el-${el.index}`,
          signal: el.firstOutSignal,
          kind: 'REF',
          label: `REF #${el.id.toString()}`,
          sublabel: `${el.cpu.slice(0, 8)} (${el.nIns}in/${el.nOuts}out)`,
          layer,
          x: 0,
          y: 0,
          inSignals: el.ins,
          outSignals: outs,
          element: el,
        });
      }
    }

    // Output terminals column
    const outLayer = maxElemLayer + 1;
    const firstOutSig = decoded.totalSignals - decoded.nOut;
    const maxOutputsShown = Math.min(decoded.nOut, 16);
    for (let i = 0; i < maxOutputsShown; i++) {
      const sig = firstOutSig + i;
      nodes.push({
        id: `out-${sig}`,
        signal: sig,
        kind: 'OUTPUT',
        label: outputNames?.[i] ?? `OUT[${i}]`,
        sublabel: `s${sig}`,
        layer: outLayer,
        x: 0,
        y: 0,
        inSignals: [sig],
        outSignals: [],
      });
    }

    // Group nodes by layer and assign coordinates
    const byLayer = new Map<number, PositionedNode[]>();
    for (const n of nodes) {
      const arr = byLayer.get(n.layer) ?? [];
      arr.push(n);
      byLayer.set(n.layer, arr);
    }

    const colGap = 152;
    const rowGap = 52;
    const padX = 20;
    const padY = 24;
    let maxRows = 1;

    const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
    sortedLayers.forEach((layerNum, colIdx) => {
      const colNodes = byLayer.get(layerNum)!;
      if (colNodes.length > maxRows) maxRows = colNodes.length;
      colNodes.forEach((n, rowIdx) => {
        n.x = padX + colIdx * colGap;
        n.y = padY + rowIdx * rowGap;
      });
    });

    const nodeBySignal = new Map<number, PositionedNode>();
    for (const n of nodes) {
      if (n.kind !== 'OUTPUT') {
        for (const s of n.outSignals) nodeBySignal.set(s, n);
      }
    }

    const edges: Array<{
      key: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      signal: number;
      isFeedback: boolean;
    }> = [];

    for (const n of nodes) {
      const targetX = n.x;
      const targetY = n.y + 18;
      for (let i = 0; i < n.inSignals.length; i++) {
        const s = n.inSignals[i];
        const src = nodeBySignal.get(s);
        if (!src) continue;
        const srcX = src.x + 118;
        const srcY = src.y + 18;
        edges.push({
          key: `${src.id}->${n.id}:${s}:${i}`,
          fromX: srcX,
          fromY: srcY,
          toX: targetX,
          toY: targetY + (n.inSignals.length > 1 ? (i === 0 ? -5 : 5) : 0),
          signal: s,
          isFeedback: n.kind === 'LATCH' && src.layer >= n.layer,
        });
      }
    }

    const width = Math.max(580, padX * 2 + (sortedLayers.length - 1) * colGap + 118);
    const height = Math.max(220, padY * 2 + maxRows * rowGap);

    return { nodes, edges, width, height, truncated };
  }, [decoded, inputNames, outputNames]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          fontSize: '12px',
          color: 'var(--ink-tertiary)',
        }}
      >
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <span className="mono">
            <span style={{ color: 'var(--copper)' }}>■</span> HIGH (1)
          </span>
          <span className="mono">
            <span style={{ color: 'var(--signal-lo)' }}>■</span> LOW (0)
          </span>
          <span className="mono">
            <span style={{ color: 'var(--signal-hi)' }}>■</span> LATCH (State)
          </span>
          <span className="mono">
            <span style={{ color: 'var(--signal-ref)' }}>■</span> REF Subcircuit
          </span>
        </div>
        {graph.truncated && (
          <span className="badge badge-copper">
            Showing first {MAX_RENDER_ELEMENTS} of {decoded.elements.length} elements
          </span>
        )}
      </div>

      <div className="scope-well scope-grid-bg" style={{ maxHeight: '420px' }}>
        <svg
          width={graph.height > 380 ? graph.width : '100%'}
          height={graph.height > 380 ? graph.height : undefined}
          viewBox={`0 0 ${graph.width} ${graph.height}`}
          style={{
            display: 'block',
            minWidth: graph.width > 760 ? `${graph.width}px` : undefined,
          }}
          role="img"
          aria-label="TAP-02 gate-level schematic diagram"
        >
          {/* Signal Traces */}
          {graph.edges.map((e) => {
            const val = signals[e.signal] ?? 0;
            const highlighted = selectedSignal !== null && selectedSignal === e.signal;
            const stroke = highlighted
              ? '#ffffff'
              : e.isFeedback
              ? val
                ? '#22c55e'
                : '#166534'
              : val
              ? '#e5a00d'
              : '#334155';
            const midX = (e.fromX + e.toX) / 2;
            const d = e.isFeedback
              ? `M ${e.fromX} ${e.fromY} C ${e.fromX + 36} ${e.fromY - 42}, ${e.toX - 36} ${e.toY - 42}, ${e.toX} ${e.toY}`
              : `M ${e.fromX} ${e.fromY} C ${midX} ${e.fromY}, ${midX} ${e.toY}, ${e.toX} ${e.toY}`;
            return (
              <path
                key={e.key}
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={highlighted ? 2.4 : val ? 1.8 : 1.2}
                strokeDasharray={e.isFeedback ? '4 3' : undefined}
                opacity={selectedSignal !== null && !highlighted ? 0.25 : 0.92}
              />
            );
          })}

          {/* Gate & Pin Nodes */}
          {graph.nodes.map((n) => {
            const val = signals[n.signal] ?? 0;
            const isSelected = selectedSignal === n.signal;
            let border = val ? '#e5a00d' : 'rgba(255,255,255,0.14)';
            let fill = '#13171c';
            if (n.kind === 'LATCH') {
              border = val ? '#22c55e' : 'rgba(34,197,94,0.45)';
              fill = '#0f1b14';
            } else if (n.kind === 'REF') {
              border = '#38bdf8';
              fill = '#0d1a24';
            } else if (n.kind === 'OUTPUT') {
              border = val ? '#22c55e' : 'rgba(255,255,255,0.22)';
              fill = val ? '#102217' : '#13171c';
            } else if (n.kind === 'INPUT') {
              fill = val ? '#221a08' : '#13171c';
            }
            if (isSelected) border = '#ffffff';

            return (
              <g
                key={n.id}
                transform={`translate(${n.x}, ${n.y})`}
                tabIndex={0}
                role="button"
                aria-pressed={isSelected}
                aria-label={`${n.label} (${n.sublabel}), current value ${val}`}
                onClick={() => setSelectedSignal(isSelected ? null : n.signal)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setSelectedSignal(isSelected ? null : n.signal);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  width={118}
                  height={36}
                  rx={5}
                  fill={fill}
                  stroke={border}
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                <text
                  x={8}
                  y={15}
                  fill="#edf1f5"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {n.label}
                </text>
                <text
                  x={8}
                  y={28}
                  fill="#8b98a8"
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {n.sublabel.length > 15 ? `${n.sublabel.slice(0, 14)}…` : n.sublabel}
                </text>
                {/* Bit value indicator pill */}
                <rect
                  x={95}
                  y={9}
                  width={17}
                  height={18}
                  rx={3}
                  fill={val ? (n.kind === 'OUTPUT' || n.kind === 'LATCH' ? '#22c55e' : '#e5a00d') : '#1e252e'}
                />
                <text
                  x={103.5}
                  y={21.5}
                  textAnchor="middle"
                  fill={val ? '#090b0e' : '#7b8798'}
                  fontSize="10.5"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="700"
                >
                  {val}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {onInspectRef && decoded.refDeps.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className="field-label">{drillLabel}</span>
          {decoded.refDeps.map((dep, i) => (
            <button
              key={`${dep.cpu}-${dep.id.toString()}-${i}`}
              type="button"
              className="preset-btn"
              onClick={() => onInspectRef(dep.cpu, dep.id)}
            >
              <span>
                {dep.cpu.slice(0, 10)}...#{dep.id.toString()}
              </span>
              <span style={{ color: 'var(--signal-ref)' }}>
                ({dep.nIns}in/{dep.nOuts}out)
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
