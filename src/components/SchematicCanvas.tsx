import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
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
  expandedWide?: boolean;
  onToggleWide?: () => void;
  onToggleInput?: (inputIndex: number) => void;
  onInspectRef?: (cpuAddress: string, circuitId: bigint) => void;
}

interface PositionedNode {
  id: string;
  signal: number;
  inputIndex?: number;
  kind: 'INPUT' | 'NAND' | 'LATCH' | 'REF' | 'BRIDGE' | 'OUTPUT';
  label: string;
  sublabel: string;
  layer: number;
  x: number;
  y: number;
  inSignals: number[];
  outSignals: number[];
  element?: NetlistElement;
}

const DEFAULT_MAX_RENDER = 48;
const EXPANDED_MAX_RENDER = 260;
const NODE_W = 124;
const NODE_H = 42;

export const SchematicCanvas: React.FC<SchematicCanvasProps> = ({
  decoded,
  signals,
  lang = 'en',
  theme = 'light',
  inputNames,
  outputNames,
  drillLabel = 'REF:',
  compact = false,
  expandedWide = false,
  onToggleWide,
  onToggleInput,
  onInspectRef,
}) => {
  const isLight = theme === 'light';
  const [selectedSignal, setSelectedSignal] = useState<number | null>(null);
  const [showAllGates, setShowAllGates] = useState(false);

  const graph = useMemo(() => {
    const cap = showAllGates ? EXPANDED_MAX_RENDER : DEFAULT_MAX_RENDER;
    const truncated = decoded.elements.length > cap;
    const hiddenCount = truncated ? decoded.elements.length - cap : 0;
    const visibleElements = truncated ? decoded.elements.slice(0, cap) : decoded.elements;
    const maxStageCol = showAllGates ? 28 : 10;

    const signalLayer = new Map<number, number>();
    signalLayer.set(0, 0);
    signalLayer.set(1, 0);

    const nodes: PositionedNode[] = [];
    const referencedInputs = new Set<number>();

    let usesConst0 = false;
    let usesConst1 = false;
    for (const el of visibleElements) {
      const checkSig = (s: number) => {
        if (s === 0) usesConst0 = true;
        else if (s === 1) usesConst1 = true;
        else if (s >= 2 && s < 2 + decoded.nIn) referencedInputs.add(s - 2);
      };
      if (el.op === 'NAND') {
        checkSig(el.a);
        checkSig(el.b);
      } else if (el.op === 'LATCH') {
        checkSig(el.d);
      } else {
        for (const s of el.ins) checkSig(s);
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

    const inputIndicesToShow: number[] = [];
    const maxInputsCap = showAllGates ? Math.min(decoded.nIn, 32) : Math.min(decoded.nIn, 16);
    if (!truncated || decoded.nIn <= maxInputsCap) {
      for (let i = 0; i < Math.min(decoded.nIn, 32); i++) inputIndicesToShow.push(i);
    } else {
      for (let i = 0; i < decoded.nIn; i++) {
        if (referencedInputs.has(i)) inputIndicesToShow.push(i);
      }
      if (inputIndicesToShow.length === 0) {
        for (let i = 0; i < maxInputsCap; i++) inputIndicesToShow.push(i);
      }
    }

    for (const i of inputIndicesToShow) {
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
        const layer = Math.min(maxStageCol, Math.max(la, lb) + 1);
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
        const layer = Math.min(maxStageCol, maxIn + 1);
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

    // If truncated, add a clean interactive Pipeline Bridge node connecting frontier signals -> tail outputs
    // so OUTPUT pins are NEVER left floating/disconnected on dense 208-gate dies like TapeGate #1!
    const bridgeLayer = truncated ? maxElemLayer + 1 : maxElemLayer;
    const outLayer = truncated ? bridgeLayer + 1 : maxElemLayer + 1;
    const firstOutSig = decoded.totalSignals - decoded.nOut;
    const maxOutputsShown = Math.min(decoded.nOut, 16);

    const renderedOutSignals = new Set<number>();
    for (const n of nodes) {
      for (const s of n.outSignals) renderedOutSignals.add(s);
    }

    let bridgeNode: PositionedNode | null = null;
    if (truncated) {
      const frontier = nodes
        .filter((n) => n.layer === maxElemLayer && n.kind !== 'INPUT')
        .slice(-4)
        .map((n) => n.signal);
      const bridgeIn = frontier.length > 0 ? frontier : [visibleElements[visibleElements.length - 1]?.op === 'REF' ? (visibleElements[visibleElements.length - 1] as { firstOutSignal: number }).firstOutSignal : (visibleElements[visibleElements.length - 1] as { outSignal: number }).outSignal].filter((x): x is number => x !== undefined);
      const missingOuts: number[] = [];
      for (let i = 0; i < maxOutputsShown; i++) {
        const sig = firstOutSig + i;
        if (!renderedOutSignals.has(sig)) missingOuts.push(sig);
      }
      bridgeNode = {
        id: 'pipeline-bridge',
        signal: missingOuts[0] ?? firstOutSig,
        kind: 'BRIDGE',
        label: `+${hiddenCount} GATES`,
        sublabel: 'Click to expand',
        layer: bridgeLayer,
        x: 0,
        y: 0,
        inSignals: bridgeIn,
        outSignals: missingOuts,
      };
      nodes.push(bridgeNode);
    }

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

    const colGap = 158;
    const rowGap = 54;
    const padX = 20;
    const headerH = 26;
    const padY = 16;

    const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
    let maxRows = 1;
    for (const layerNum of sortedLayers) {
      const len = byLayer.get(layerNum)!.length;
      if (len > maxRows) maxRows = len;
    }

    const naturalW = padX * 2 + Math.max(0, sortedLayers.length - 1) * colGap + NODE_W;
    const width = Math.max(500, naturalW);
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
      else if (colNodes.every((n) => n.kind === 'BRIDGE')) title = 'PIPELINE';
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
              ? -8
              : 8
            : n.inSignals.length > 2
            ? (i - (n.inSignals.length - 1) / 2) * 5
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

    const height = Math.max(compact ? 185 : 230, headerH + padY * 2 + contentH);
    const isDenseGraph = columns.length > 5 || maxRows > 6;

    return {
      nodes,
      edges,
      columns,
      width,
      height,
      truncated,
      hiddenCount,
      visibleCount: visibleElements.length,
      maxRows,
      isDenseGraph,
    };
  }, [decoded, inputNames, outputNames, compact, showAllGates]);

  // Smart default: small circuits fit symmetrically; dense multi-stage circuits (like 208G TapeGate or 9-stage Full Adder)
  // open at crisp 100% 1:1 readable scale with smooth drag-to-pan so labels are NEVER crushed into tiny ants!
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>(() =>
    graph.isDenseGraph ? 'manual' : 'fit'
  );
  const [zoom, setZoom] = useState<number>(() => (compact && graph.isDenseGraph ? 0.88 : 1));
  const [panning, setPanning] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const panOriginRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null);

  useEffect(() => {
    setShowAllGates(false);
  }, [decoded]);

  useEffect(() => {
    setSelectedSignal(null);
    if (graph.isDenseGraph) {
      setZoomMode('manual');
      setZoom(compact ? 0.88 : 1);
    } else {
      setZoomMode('fit');
      setZoom(1);
    }
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0;
      scrollRef.current.scrollTop = 0;
    }
  }, [decoded, graph.isDenseGraph, compact]);

  const selectedNode = useMemo(() => {
    if (selectedSignal === null) return null;
    return graph.nodes.find((n) => n.signal === selectedSignal) ?? null;
  }, [graph.nodes, selectedSignal]);

  const useResponsiveFit = zoomMode === 'fit';
  const effectiveZoom = zoomMode === 'fit' ? 1 : zoom;
  const scaledW = Math.round(graph.width * effectiveZoom);
  const scaledH = Math.round(graph.height * effectiveZoom);

  const fitMaxW =
    graph.columns.length <= 3 ? Math.min(graph.width + 60, 580) : Math.max(graph.width + 40, 1240);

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

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.altKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    setZoomMode('manual');
    setZoom((z) => Math.min(1.8, Math.max(0.45, Number((z + delta).toFixed(2)))));
  };

  const handleNodeActivate = (n: PositionedNode) => {
    if (n.kind === 'BRIDGE') {
      setShowAllGates(true);
      return;
    }
    if (n.kind === 'INPUT' && n.inputIndex !== undefined && onToggleInput) {
      onToggleInput(n.inputIndex);
      return;
    }
    if (n.kind === 'REF' && n.element?.op === 'REF' && onInspectRef) {
      onInspectRef(n.element.cpu, n.element.id);
      return;
    }
    setSelectedSignal(selectedSignal === n.signal ? null : n.signal);
  };

  return (
    <div className="schematic-stage" style={compact ? { minHeight: '220px' } : undefined}>
      {/* Die Legend + Readable 100% / Fit / Wide Controls */}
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
          {decoded.elements.length > DEFAULT_MAX_RENDER && (
            <button
              type="button"
              className="zoom-btn"
              style={{
                border: '1px solid var(--copper-ring)',
                background: showAllGates ? 'var(--bg-tint-primary)' : 'var(--bg-tint-copper)',
                color: showAllGates ? 'var(--accent-ink)' : 'var(--copper)',
                fontWeight: 700,
                padding: '1px 7px',
                height: '20px',
              }}
              onClick={() => setShowAllGates((v) => !v)}
              title="Toggle full gate netlist rendering"
            >
              {showAllGates
                ? `Showing ${graph.visibleCount}/${decoded.elements.length} (Compact)`
                : `${graph.visibleCount}/${decoded.elements.length} gates · Show All ${Math.min(decoded.elements.length, EXPANDED_MAX_RENDER)}`}
            </button>
          )}
          {zoomMode === 'manual' && graph.isDenseGraph && (
            <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
              {lang === 'zh' ? '按住空白处拖拽平移' : 'Drag canvas to pan'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <div className="zoom-group" role="group" aria-label="Schematic zoom">
            <button
              type="button"
              className="zoom-btn"
              onClick={() => {
                setZoomMode('manual');
                setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))));
              }}
              aria-label="Zoom out"
            >
              -
            </button>
            <button
              type="button"
              className="zoom-btn tabular"
              style={
                zoomMode === 'manual' && Math.abs(zoom - 1) < 0.05
                  ? { color: 'var(--accent-ink)', fontWeight: 700, background: 'var(--bg-tint-primary)' }
                  : undefined
              }
              onClick={() => {
                setZoomMode('manual');
                setZoom(1);
              }}
              title="1:1 Crisp 100% Scale"
            >
              {zoomMode === 'manual' ? `${Math.round(zoom * 100)}%` : '100%'}
            </button>
            <button
              type="button"
              className="zoom-btn"
              onClick={() => {
                setZoomMode('manual');
                setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))));
              }}
              aria-label="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              className="zoom-btn"
              style={
                zoomMode === 'fit'
                  ? { color: 'var(--copper)', fontWeight: 700, background: 'var(--bg-tint-copper)' }
                  : undefined
              }
              onClick={() => {
                setZoomMode('fit');
                setZoom(1);
              }}
              title={lang === 'zh' ? '缩放到全景鸟瞰' : 'Bird-eye Fit Overview'}
            >
              {lang === 'zh' ? '全景' : 'Fit'}
            </button>
          </div>

          {onToggleWide && (
            <button
              type="button"
              className="zoom-btn"
              style={{
                border: '1px solid var(--border)',
                background: expandedWide ? 'var(--bg-tint-primary)' : 'var(--bg-surface)',
                color: expandedWide ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                height: '22px',
                padding: '0 7px',
              }}
              onClick={onToggleWide}
            >
              {expandedWide ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
              <span>{expandedWide ? (lang === 'zh' ? '并排视图' : 'Split') : lang === 'zh' ? '宽屏展开' : 'Wide'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive SVG Die Canvas */}
      <div
        ref={scrollRef}
        className="schematic-canvas-scroll"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endPan}
        onMouseLeave={endPan}
        onWheel={handleWheel}
        style={{
          ...(compact
            ? { height: '275px', minHeight: '240px', padding: '8px' }
            : { maxHeight: expandedWide ? '540px' : '480px' }),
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
            margin: useResponsiveFit ? (compact ? 'auto' : '8px auto auto') : '0',
            flexShrink: useResponsiveFit ? 1 : 0,
            maxWidth: useResponsiveFit ? `${fitMaxW}px` : 'none',
            maxHeight: useResponsiveFit ? (compact ? '100%' : '450px') : undefined,
          }}
          role="img"
          aria-label="TAP-02 silicon gate-level schematic diagram"
        >
          {/* Stage Rail Headers & Subtle Zone Guides */}
          {graph.columns.map((col) => (
            <g key={col.colIdx}>
              <text
                x={col.x + NODE_W / 2}
                y={16}
                textAnchor="middle"
                fill={isLight ? '#475569' : '#7d8ba0'}
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                {col.title}
              </text>
              <line
                x1={col.x + NODE_W / 2}
                y1={22}
                x2={col.x + NODE_W / 2}
                y2={graph.height - 8}
                stroke={isLight ? 'rgba(15,23,42,0.07)' : 'rgba(255,255,255,0.03)'}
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
              ? '#94a3b8'
              : '#334155';
            const dx = Math.max(26, Math.abs(e.toX - e.fromX) * 0.48);
            const d = e.isFeedback
              ? `M ${e.fromX} ${e.fromY} C ${e.fromX + 36} ${e.fromY - 44}, ${e.toX - 36} ${e.toY - 44}, ${e.toX} ${e.toY}`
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
                    strokeWidth={highlighted ? 5.8 : 4.5}
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={highlighted ? 2.5 : val ? 2.1 : 1.4}
                  strokeDasharray={e.isFeedback ? '4 3' : undefined}
                  strokeLinecap="round"
                />
                {val === 1 && !e.isFeedback && !dimmed && (
                  <path
                    d={d}
                    fill="none"
                    stroke={isLight ? '#fef3c7' : '#ffe599'}
                    strokeWidth={1.6}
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

            let border = val ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#94a3b8' : 'rgba(255,255,255,0.18)';
            let fill = isLight ? '#ffffff' : '#0e1218';
            let accentBar = val ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#64748b' : '#475569';

            if (n.kind === 'LATCH') {
              border = val ? (isLight ? '#059669' : '#10b981') : isLight ? '#34d399' : 'rgba(16,185,129,0.45)';
              fill = isLight ? (val ? '#ecfdf5' : '#f8fafc') : val ? '#0c1c16' : '#0b1411';
              accentBar = isLight ? '#059669' : '#10b981';
            } else if (n.kind === 'REF') {
              border = isLight ? '#0284c7' : '#38bdf8';
              fill = isLight ? '#f0f9ff' : '#0b1721';
              accentBar = isLight ? '#0284c7' : '#38bdf8';
            } else if (n.kind === 'BRIDGE') {
              border = isLight ? '#b8660b' : '#f59e0b';
              fill = isLight ? '#fffbeb' : '#1b1408';
              accentBar = isLight ? '#b8660b' : '#f59e0b';
            } else if (n.kind === 'OUTPUT') {
              border = val ? (isLight ? '#059669' : '#10b981') : isLight ? '#94a3b8' : 'rgba(255,255,255,0.22)';
              fill = isLight ? (val ? '#ecfdf5' : '#ffffff') : val ? '#0c2017' : '#0e1218';
              accentBar = val ? (isLight ? '#059669' : '#10b981') : isLight ? '#64748b' : '#475569';
            } else if (n.kind === 'INPUT') {
              fill = isLight ? (val ? '#fffbeb' : '#ffffff') : val ? '#1c1507' : '#0e1218';
            } else if (isLight && val) {
              fill = '#fffdf7';
            }

            if (isSelected) border = isLight ? '#1d3b58' : '#ffffff';

            const labelFill = isLight ? '#0f172a' : '#f1f5f9';
            const subFill = isDrillableRef
              ? isLight
                ? '#0369a1'
                : '#38bdf8'
              : isLight
              ? '#334155'
              : '#94a3b8';
            const pillOffBg = isLight ? '#e2e8f0' : '#1e293b';
            const pillOffInk = isLight ? '#334155' : '#94a3b8';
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
                      ? `点击进入内部子电路 ${n.label}`
                      : `Click to inspect inner subcircuit ${n.label}`
                    : `${n.label} (${n.sublabel}) = ${val}`}
                </title>

                {/* Left Input Pin Leads */}
                {n.inSignals.length === 1 && (
                  <circle
                    cx={0}
                    cy={NODE_H / 2}
                    r={2.8}
                    fill={(signals[n.inSignals[0]] ?? 0) ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#64748b' : '#475569'}
                  />
                )}
                {n.inSignals.length >= 2 && (
                  <>
                    <circle
                      cx={0}
                      cy={NODE_H / 2 - 8}
                      r={2.8}
                      fill={(signals[n.inSignals[0]] ?? 0) ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#64748b' : '#475569'}
                    />
                    <circle
                      cx={0}
                      cy={NODE_H / 2 + 8}
                      r={2.8}
                      fill={(signals[n.inSignals[1]] ?? 0) ? (isLight ? '#d97706' : '#f0a500') : isLight ? '#64748b' : '#475569'}
                    />
                  </>
                )}

                {/* Right Output Solder Pad */}
                {n.kind !== 'OUTPUT' && (
                  <circle cx={NODE_W} cy={NODE_H / 2} r={3} fill={val ? accentBar : isLight ? '#64748b' : '#475569'} />
                )}

                {/* Main IC Die Package Body */}
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={5}
                  fill={fill}
                  stroke={border}
                  strokeWidth={isSelected ? 2.1 : isDrillableRef || n.kind === 'BRIDGE' ? 1.5 : 1.3}
                  strokeDasharray={n.kind === 'BRIDGE' ? '4 3' : undefined}
                />

                {/* Pin-1 dot / Clock triangle indicator */}
                {n.kind === 'LATCH' ? (
                  <polygon points="4,26 10,30 4,34" fill="none" stroke={accentBar} strokeWidth="1.25" />
                ) : (
                  <circle cx={9} cy={13} r={2.3} fill={accentBar} opacity={val || isDrillableRef ? 1 : 0.55} />
                )}

                {/* Gate Label (Crisp 11.2px Bold) */}
                <text
                  x={16}
                  y={16.5}
                  fill={labelFill}
                  fontSize="11.2"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="700"
                >
                  {n.label.length > 11 ? `${n.label.slice(0, 10)}..` : n.label}
                </text>

                {/* Sublabel / Signal Equation (High-contrast 10px) */}
                <text
                  x={n.kind === 'LATCH' ? 14 : 9}
                  y={31.5}
                  fill={subFill}
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="500"
                >
                  {isDrillableRef
                    ? lang === 'zh'
                      ? '点击钻入子电路 ↗'
                      : 'Inspect inner ↗'
                    : n.sublabel.length > 15
                    ? `${n.sublabel.slice(0, 14)}..`
                    : n.sublabel}
                </text>

                {/* Live Bit Value Pill */}
                <g transform={`translate(${NODE_W - 23}, 10)`}>
                  <rect width={18} height={21} rx={3.5} fill={val ? pillOnBg : pillOffBg} />
                  <text
                    x={9}
                    y={14.5}
                    textAnchor="middle"
                    fill={val ? pillOnInk : pillOffInk}
                    fontSize="11"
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
                  style={{ border: '1px solid var(--border)', padding: '1px 6px' }}
                  onClick={() => setSelectedSignal(null)}
                >
                  Clear
                </button>
              </>
            ) : (
              <span style={{ color: 'var(--ink-secondary)' }}>
                {decoded.localNandCount} NAND / {decoded.localLatchCount} LATCH / {decoded.localRefCount} REF -{' '}
                {lang === 'zh'
                  ? '点输入引脚拨 0/1，按住画布拖拽漫游，Ctrl+滚轮无级缩放'
                  : 'Click INPUT pins to flip 0/1, drag canvas to pan, Ctrl+Scroll to zoom'}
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
                    {dep.nIns}-&gt;{dep.nOuts}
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
