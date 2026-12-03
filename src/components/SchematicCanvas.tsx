import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DecodedNetlist, NetlistElement } from '../engine/tap02';

interface SchematicCanvasProps {
  decoded: DecodedNetlist;
  signals: number[];
  lang?: 'en' | 'zh';
  theme?: 'light' | 'dark';
  inputNames?: string[];
  outputNames?: string[];
  drillLabel?: string;
  compact?: boolean;
  onToggleInput?: (inputIndex: number) => void;
  onInspectRef?: (cpuAddress: string, circuitId: bigint) => void;
}

interface PositionedNode {
  id: string;
  signal: number;
  inputIndex?: number;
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
const NODE_W = 114;
const NODE_H = 36;

export const SchematicCanvas: React.FC<SchematicCanvasProps> = ({
  decoded,
  signals,
  lang = 'en',
  theme = 'light',
  inputNames,
  outputNames,
  drillLabel = 'REF:',
  compact = false,
  onToggleInput,
  onInspectRef,
}) => {
  const isLight = theme === 'light';
  const [selectedSignal, setSelectedSignal] = useState<number | null>(null);
  // 'fit' fits the entire circuit symmetrically into the viewport; 'manual' uses explicit zoom %
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [zoom, setZoom] = useState<number>(1);
  const [panning, setPanning] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const panOriginRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null);

  // Reset probe selection & fit mode whenever a different circuit loads
  useEffect(() => {
    setSelectedSignal(null);
    setZoomMode('fit');
    setZoom(1);
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0;
      scrollRef.current.scrollTop = 0;
    }
  }, [decoded]);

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
        label: 'GND (0)',
        sublabel: 's0',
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
        label: 'VDD (1)',
        sublabel: 's1',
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
        inputIndex: i,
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

    let maxElemLayer = 1;
    for (const el of visibleElements) {
      if (el.op === 'LATCH') {
        signalLayer.set(el.outSignal, 1);
        nodes.push({
          id: `el-${el.index}`,
          signal: el.outSignal,
          kind: 'LATCH',
          label: `LATCH #${el.stateBitIndex}`,
          sublabel: `d:s${el.d} -> s${el.outSignal}`,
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
          sublabel: `s${el.a},s${el.b} -> s${el.outSignal}`,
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
          sublabel: `${el.nIns}in/${el.nOuts}out -> s${el.firstOutSignal}`,
          layer,
          x: 0,
          y: 0,
          inSignals: el.ins,
          outSignals: outs,
          element: el,
        });
      }
    }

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

    const byLayer = new Map<number, PositionedNode[]>();
    for (const n of nodes) {
      const arr = byLayer.get(n.layer) ?? [];
      arr.push(n);
      byLayer.set(n.layer, arr);
    }

    const colGap = 144;
    const rowGap = 48;
    const padX = 20;
    const headerH = 24;
    const padY = 16;

    const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
    let maxRows = 1;
    for (const layerNum of sortedLayers) {
      const len = byLayer.get(layerNum)!.length;
      if (len > maxRows) maxRows = len;
    }

    const naturalW = padX * 2 + Math.max(0, sortedLayers.length - 1) * colGap + NODE_W;
    const width = Math.max(480, naturalW);
    // Center columns horizontally when the circuit has only 2-3 stages (e.g., My4004 #1 REF wrapper)
    const startX = padX + Math.max(0, (width - naturalW) / 2);

    const contentH = maxRows * rowGap;
    const columns: Array<{ colIdx: number; x: number; title: string }> = [];

    sortedLayers.forEach((layerNum, colIdx) => {
      const colNodes = byLayer.get(layerNum)!;
      const colH = colNodes.length * rowGap;
      const offsetY = (contentH - colH) / 2;
      const x = startX + colIdx * colGap;

      let title = `STAGE ${colIdx}`;
      if (colIdx === 0 && colNodes.every((n) => n.kind === 'INPUT')) title = 'INPUTS';
      else if (colIdx === sortedLayers.length - 1) title = 'OUTPUTS';
      else if (colNodes.every((n) => n.kind === 'REF')) title = 'SUBCIRCUIT';
      columns.push({ colIdx, x, title });

      colNodes.forEach((n, rowIdx) => {
        n.x = x;
        n.y = headerH + padY + offsetY + rowIdx * rowGap;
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
      const targetY = n.y + NODE_H / 2;
      for (let i = 0; i < n.inSignals.length; i++) {
        const s = n.inSignals[i];
        const src = nodeBySignal.get(s);
        if (!src) continue;
        const srcX = src.x + NODE_W;
        const srcY = src.y + NODE_H / 2;
        const pinOffset =
          n.inSignals.length === 2
            ? i === 0
              ? -7
              : 7
            : n.inSignals.length > 2
            ? (i - (n.inSignals.length - 1) / 2) * 4.5
            : 0;
        edges.push({
          key: `${src.id}->${n.id}:${s}:${i}`,
          fromX: srcX,
          fromY: srcY,
          toX: targetX,
          toY: targetY + pinOffset,
          signal: s,
          isFeedback: n.kind === 'LATCH' && src.layer >= n.layer,
        });
      }
    }

    const height = Math.max(compact ? 165 : 210, headerH + padY * 2 + contentH);

    return { nodes, edges, columns, width, height, truncated, maxRows };
  }, [decoded, inputNames, outputNames, compact]);

  const selectedNode = useMemo(() => {
    if (selectedSignal === null) return null;
    return graph.nodes.find((n) => n.signal === selectedSignal) ?? null;
  }, [graph.nodes, selectedSignal]);

  // In 'fit' mode, always fit the full die cleanly inside the viewport (even for large 48-gate views);
  // clicking '+' or '-' switches to 'manual' with flexShrink: 0 and mouse drag-to-pan!
  const useResponsiveFit = zoomMode === 'fit';
  const effectiveZoom = zoomMode === 'fit' ? 1 : zoom;
  const scaledW = Math.round(graph.width * effectiveZoom);
  const scaledH = Math.round(graph.height * effectiveZoom);

  // Cap max render width for tiny 2-stage circuits so nodes stay crisp rather than oversized
  const fitMaxW = graph.columns.length <= 3 ? Math.min(graph.width + 60, 560) : Math.max(graph.width + 40, 1180);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[role="button"]')) return;
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    setPanning(true);
    panOriginRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!panning || !panOriginRef.current || !scrollRef.current) return;
    const dx = e.clientX - panOriginRef.current.x;
    const dy = e.clientY - panOriginRef.current.y;
    scrollRef.current.scrollLeft = panOriginRef.current.scrollLeft - dx;
    scrollRef.current.scrollTop = panOriginRef.current.scrollTop - dy;
  };

  const endPan = () => {
    setPanning(false);
    panOriginRef.current = null;
  };

  const handleNodeActivate = (n: PositionedNode) => {
    // Direct toggle when clicking a live user INPUT pin!
    if (n.kind === 'INPUT' && n.inputIndex !== undefined && onToggleInput) {
      onToggleInput(n.inputIndex);
      return;
    }
    // Direct drill-in when clicking a REF subcircuit chip!
    if (n.kind === 'REF' && n.element?.op === 'REF' && onInspectRef) {
      onInspectRef(n.element.cpu, n.element.id);
      return;
    }
    setSelectedSignal(selectedSignal === n.signal ? null : n.signal);
  };

  return (
    <div className="schematic-stage" style={compact ? { minHeight: '200px' } : undefined}>
      {/* Compact Die Legend & Zoom / Fit Controls */}
      <div className="schematic-toolbar">
        <div className="legend-row">
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: isLight ? '#d97706' : '#f0a500' }} />
            HIGH (1)
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: isLight ? '#94a3b8' : '#3b4758' }} />
            LOW (0)
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: isLight ? '#059669' : '#10b981' }} />
            LATCH / OUT
          </span>
          {decoded.localRefCount > 0 && (
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: isLight ? '#0284c7' : '#38bdf8' }} />
              REF
            </span>
          )}
          {graph.truncated && (
            <span className="badge badge-copper">
              {MAX_RENDER_ELEMENTS}/{decoded.elements.length} gates
            </span>
          )}
        </div>

        <div className="zoom-group" role="group" aria-label="Schematic zoom">
          <button
            type="button"
            className="zoom-btn"
            onClick={() => {
              setZoomMode('manual');
              setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))));
            }}
            aria-label="Zoom out"
          >
            -
          </button>
          <button
            type="button"
            className="zoom-btn tabular"
            style={zoomMode === 'fit' ? { color: 'var(--copper-bright)' } : undefined}
            onClick={() => {
              setZoomMode('fit');
              setZoom(1);
            }}
            aria-label="Fit schematic to viewport"
          >
            {zoomMode === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            type="button"
            className="zoom-btn"
            onClick={() => {
              setZoomMode('manual');
              setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))));
            }}
            aria-label="Zoom in"
          >
            +
          </button>
        </div>
      </div>

      {/* Interactive SVG Die Canvas (supports Drag-to-Pan when zoomed) */}
      <div
        ref={scrollRef}
        className="schematic-canvas-scroll"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endPan}
        onMouseLeave={endPan}
        style={{
          ...(compact
            ? { height: '215px', minHeight: '185px', padding: '6px' }
            : { maxHeight: '465px' }),
          cursor: panning ? 'grabbing' : zoomMode === 'manual' ? 'grab' : 'default',
          userSelect: panning ? 'none' : undefined,
        }}
      >
        <svg
          width={useResponsiveFit ? '100%' : scaledW}
          height={useResponsiveFit ? (compact ? '100%' : undefined) : scaledH}
          viewBox={`0 0 ${graph.width} ${graph.height}`}
          preserveAspectRatio="xMidYMid meet"
          style={{
            display: 'block',
            margin: compact ? 'auto' : '8px auto auto',
            flexShrink: useResponsiveFit ? 1 : 0,
            maxWidth: useResponsiveFit ? `${fitMaxW}px` : 'none',
            maxHeight: useResponsiveFit ? (compact ? '100%' : '445px') : undefined,
          }}
          role="img"
          aria-label="TAP-02 silicon gate-level schematic diagram"
        >
          {/* Stage Rail Headers & Subtle Zone Guides */}
          {graph.columns.map((col) => (
            <g key={col.colIdx}>
              <text
                x={col.x + NODE_W / 2}
                y={15}
                textAnchor="middle"
                fill={isLight ? '#64748b' : '#526074'}
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
                fontWeight="600"
                letterSpacing="0.08em"
              >
                {col.title}
              </text>
              <line
                x1={col.x + NODE_W / 2}
                y1={21}
                x2={col.x + NODE_W / 2}
                y2={graph.height - 8}
                stroke={isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.025)'}
                strokeDasharray="2 4"
              />
            </g>
          ))}

          {/* Copper & Semantic Signal Traces */}
          {graph.edges.map((e) => {
            const val = signals[e.signal] ?? 0;
            const highlighted = selectedSignal !== null && selectedSignal === e.signal;
            const dimmed = selectedSignal !== null && !highlighted;
            const stroke = highlighted
              ? isLight
                ? '#1d3b58'
                : '#ffffff'
              : e.isFeedback
              ? val
                ? isLight
                  ? '#059669'
                  : '#10b981'
                : isLight
                ? '#a7f3d0'
                : '#14532d'
              : val
              ? isLight
                ? '#d97706'
                : '#f0a500'
              : isLight
              ? '#cbd5e1'
              : '#2b3646';
            const dx = Math.max(24, Math.abs(e.toX - e.fromX) * 0.48);
            const d = e.isFeedback
              ? `M ${e.fromX} ${e.fromY} C ${e.fromX + 36} ${e.fromY - 42}, ${e.toX - 36} ${e.toY - 42}, ${e.toX} ${e.toY}`
              : `M ${e.fromX} ${e.fromY} C ${e.fromX + dx} ${e.fromY}, ${e.toX - dx} ${e.toY}, ${e.toX} ${e.toY}`;
            return (
              <g key={e.key} opacity={dimmed ? 0.18 : 1}>
                {(val === 1 || highlighted) && !e.isFeedback && (
                  <path
                    d={d}
                    fill="none"
                    stroke={
                      highlighted
                        ? isLight
                          ? 'rgba(29,59,88,0.22)'
                          : 'rgba(255,255,255,0.22)'
                        : isLight
                        ? 'rgba(217,119,6,0.18)'
                        : 'rgba(240,165,0,0.22)'
                    }
                    strokeWidth={highlighted ? 5.5 : 4.2}
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={highlighted ? 2.4 : val ? 1.9 : 1.25}
                  strokeDasharray={e.isFeedback ? '4 3' : undefined}
                  strokeLinecap="round"
                />
                {val === 1 && !e.isFeedback && !dimmed && (
                  <path
                    d={d}
                    fill="none"
                    stroke={isLight ? '#fef3c7' : '#ffe599'}
                    strokeWidth={1.55}
                    strokeLinecap="round"
                    className="wire-pulse"
                    opacity={isLight ? 0.95 : 0.85}
                  />
                )}
              </g>
            );
          })}

          {/* Hardware IC Gate & Pin Packages */}
          {graph.nodes.map((n) => {
            const val = signals[n.signal] ?? 0;
            const isSelected = selectedSignal === n.signal;
            const dimmed = selectedSignal !== null && !isSelected && !n.inSignals.includes(selectedSignal);
            const isInteractiveInput = n.kind === 'INPUT' && n.inputIndex !== undefined && !!onToggleInput;
            const isDrillableRef = n.kind === 'REF' && n.element?.op === 'REF' && !!onInspectRef;

            let border = val ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#cbd5e1' : 'rgba(255,255,255,0.13)';
            let fill = isLight ? '#ffffff' : '#0e1218';
            let accentBar = val ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#94a3b8' : '#334155';

            if (n.kind === 'LATCH') {
              border = val ? (isLight ? '#059669' : '#10b981') : isLight ? '#6ee7b7' : 'rgba(16,185,129,0.42)';
              fill = isLight ? (val ? '#ecfdf5' : '#f8fafc') : val ? '#0c1c16' : '#0b1411';
              accentBar = isLight ? '#059669' : '#10b981';
            } else if (n.kind === 'REF') {
              border = isLight ? '#0284c7' : '#38bdf8';
              fill = isLight ? '#f0f9ff' : '#0b1721';
              accentBar = isLight ? '#0284c7' : '#38bdf8';
            } else if (n.kind === 'OUTPUT') {
              border = val ? (isLight ? '#059669' : '#10b981') : isLight ? '#cbd5e1' : 'rgba(255,255,255,0.18)';
              fill = isLight ? (val ? '#ecfdf5' : '#ffffff') : val ? '#0c2017' : '#0e1218';
              accentBar = val ? (isLight ? '#059669' : '#10b981') : isLight ? '#94a3b8' : '#334155';
            } else if (n.kind === 'INPUT') {
              fill = isLight ? (val ? '#fffbeb' : '#ffffff') : val ? '#1c1507' : '#0e1218';
            } else if (isLight && val) {
              fill = '#fffdf7';
            }

            if (isSelected) border = isLight ? '#1d3b58' : '#ffffff';

            const labelFill = isLight ? '#0f172a' : '#eef2f6';
            const subFill = isDrillableRef
              ? isLight
                ? '#0284c7'
                : '#38bdf8'
              : isLight
              ? '#64748b'
              : '#7e8da3';
            const pillOffBg = isLight ? '#f1f5f9' : '#161d27';
            const pillOffInk = isLight ? '#64748b' : '#7a879a';
            const pillOnBg =
              n.kind === 'OUTPUT' || n.kind === 'LATCH'
                ? isLight
                  ? '#059669'
                  : '#10b981'
                : isLight
                ? '#d97706'
                : '#f0a500';
            const pillOnInk = isLight ? '#ffffff' : '#090b0e';

            return (
              <g
                key={n.id}
                transform={`translate(${n.x}, ${n.y})`}
                opacity={dimmed ? 0.35 : 1}
                tabIndex={0}
                role="button"
                aria-pressed={isSelected}
                aria-label={
                  isInteractiveInput
                    ? `Toggle ${n.label} (currently ${val})`
                    : isDrillableRef
                    ? `Open subcircuit ${n.label}`
                    : `${n.label} (${n.sublabel}), value ${val}`
                }
                onClick={() => handleNodeActivate(n)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    handleNodeActivate(n);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <title>
                  {isInteractiveInput
                    ? lang === 'zh'
                      ? `点击切换 ${n.label} (0/1)`
                      : `Click to toggle ${n.label} (0/1)`
                    : isDrillableRef
                    ? lang === 'zh'
                      ? `点击进入内部子芯片 ${n.label}`
                      : `Click to inspect inner subcircuit ${n.label}`
                    : `${n.label} (${n.sublabel}) = ${val}`}
                </title>

                {/* Left Input Pin Leads */}
                {n.inSignals.length === 1 && (
                  <circle
                    cx={0}
                    cy={NODE_H / 2}
                    r={2.6}
                    fill={(signals[n.inSignals[0]] ?? 0) ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#94a3b8' : '#475569'}
                  />
                )}
                {n.inSignals.length >= 2 && (
                  <>
                    <circle
                      cx={0}
                      cy={NODE_H / 2 - 7}
                      r={2.5}
                      fill={(signals[n.inSignals[0]] ?? 0) ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#94a3b8' : '#475569'}
                    />
                    <circle
                      cx={0}
                      cy={NODE_H / 2 + 7}
                      r={2.5}
                      fill={(signals[n.inSignals[1]] ?? 0) ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#94a3b8' : '#475569'}
                    />
                  </>
                )}

                {/* Right Output Solder Pad */}
                {n.kind !== 'OUTPUT' && (
                  <circle cx={NODE_W} cy={NODE_H / 2} r={2.8} fill={val ? accentBar : isLight ? '#94a3b8' : '#475569'} />
                )}

                {/* Main IC Die Package Body */}
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={5}
                  fill={fill}
                  stroke={border}
                  strokeWidth={isSelected ? 1.9 : isDrillableRef ? 1.4 : 1.2}
                />

                {/* Pin-1 dot / Clock triangle indicator */}
                {n.kind === 'LATCH' ? (
                  <polygon points="4,24 9.5,27.5 4,31" fill="none" stroke={accentBar} strokeWidth="1.15" />
                ) : (
                  <circle cx={8.5} cy={11.5} r={2} fill={accentBar} opacity={val || isDrillableRef ? 1 : 0.45} />
                )}

                {/* Gate Label */}
                <text
                  x={15}
                  y={14.5}
                  fill={labelFill}
                  fontSize="10.2"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {n.label.length > 10 ? `${n.label.slice(0, 9)}…` : n.label}
                </text>

                {/* Sublabel / Drill cue */}
                <text
                  x={n.kind === 'LATCH' ? 13 : 8.5}
                  y={28}
                  fill={subFill}
                  fontSize="8.8"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {isDrillableRef
                    ? lang === 'zh'
                      ? '点击透视内部 ↗'
                      : 'Inspect inner ↗'
                    : n.sublabel.length > 14
                    ? `${n.sublabel.slice(0, 13)}…`
                    : n.sublabel}
                </text>

                {/* Live Bit Value Pill */}
                <g transform={`translate(${NODE_W - 21}, 9)`}>
                  <rect width={16} height={18} rx={3} fill={val ? pillOnBg : pillOffBg} />
                  <text
                    x={8}
                    y={12.5}
                    textAnchor="middle"
                    fill={val ? pillOnInk : pillOffInk}
                    fontSize="10.2"
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight="700"
                  >
                    {val}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Live Probe Status Bar + REF Subcircuit Drill */}
      {!compact && (
        <div className="schematic-probe-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap' }}>
            {selectedNode ? (
              <>
                <span className="badge badge-copper">PROBE s{selectedNode.signal}</span>
                <span>
                  {selectedNode.label} ({selectedNode.sublabel}) ={' '}
                  <strong
                    style={{
                      color: (signals[selectedNode.signal] ?? 0) ? 'var(--copper-bright)' : 'var(--ink-secondary)',
                    }}
                  >
                    {signals[selectedNode.signal] ?? 0}
                  </strong>
                </span>
                <button
                  type="button"
                  className="zoom-btn"
                  style={{ border: '1px solid var(--hairline)', padding: '1px 6px' }}
                  onClick={() => setSelectedSignal(null)}
                >
                  Clear
                </button>
              </>
            ) : (
              <span style={{ color: 'var(--ink-tertiary)' }}>
                {decoded.localNandCount} NAND · {decoded.localLatchCount} LATCH · {decoded.localRefCount} REF ·{' '}
                {lang === 'zh'
                  ? onToggleInput && decoded.nIn > 0
                    ? '点输入引脚可直接拨开关，点门芯片高亮信号线'
                    : '点击门芯片高亮信号线，点击蓝色 REF 透视内部'
                  : onToggleInput && decoded.nIn > 0
                  ? 'Click INPUT pins to flip 0/1 · Click gates to isolate net'
                  : 'Click gates to isolate net · Click cyan REF to drill in'}
              </span>
            )}
          </div>

          {onInspectRef && decoded.refDeps.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--signal-ref)', fontSize: '10.5px' }}>{drillLabel}</span>
              {decoded.refDeps.map((dep, i) => (
                <button
                  key={`${dep.cpu}-${dep.id.toString()}-${i}`}
                  type="button"
                  className="preset-btn"
                  style={{ height: '22px', fontSize: '10.5px', padding: '0 6px' }}
                  onClick={() => onInspectRef(dep.cpu, dep.id)}
                >
                  <span>#{dep.id.toString()}</span>
                  <span style={{ color: 'var(--signal-ref)' }}>
                    {dep.nIns}→{dep.nOuts}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
