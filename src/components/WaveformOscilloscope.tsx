import React from 'react';
import { Play, RotateCcw, StepForward } from 'lucide-react';

export interface BeatSample {
  beat: number;
  inputs: number[];
  state: number[];
  outputs: number[];
}

interface WaveformOscilloscopeProps {
  nIn: number;
  nOut: number;
  nState: number;
  inputNames?: string[];
  outputNames?: string[];
  latchNames?: string[];
  currentInputs: number[];
  currentState: number[];
  currentOutputs: number[];
  history: BeatSample[];
  onToggleInput: (idx: number) => void;
  onSetAllInputs: (val: 0 | 1) => void;
  onStepBeat: () => void;
  onRunBeats: (count: number) => void;
  onReset: () => void;
}

export const WaveformOscilloscope: React.FC<WaveformOscilloscopeProps> = ({
  nIn,
  nOut,
  nState,
  inputNames,
  outputNames,
  latchNames,
  currentInputs,
  currentState,
  currentOutputs,
  history,
  onToggleInput,
  onSetAllInputs,
  onStepBeat,
  onRunBeats,
  onReset,
}) => {
  // Build oscilloscope channels (capped cleanly for ultra-wide 32-input circuits)
  const channels: Array<{
    key: string;
    label: string;
    kind: 'in' | 'state' | 'out';
    values: number[];
    current: number;
  }> = [];

  const inShown = Math.min(nIn, 8);
  for (let i = 0; i < inShown; i++) {
    channels.push({
      key: `in-${i}`,
      label: inputNames?.[i] ?? `IN[${i}]`,
      kind: 'in',
      values: history.map((h) => h.inputs[i] ?? 0),
      current: currentInputs[i] ?? 0,
    });
  }

  const stateShown = Math.min(nState, 8);
  for (let i = 0; i < stateShown; i++) {
    channels.push({
      key: `st-${i}`,
      label: latchNames?.[i] ?? `Q[${i}]`,
      kind: 'state',
      values: history.map((h) => h.state[i] ?? 0),
      current: currentState[i] ?? 0,
    });
  }

  const outShown = Math.min(nOut, 8);
  for (let i = 0; i < outShown; i++) {
    channels.push({
      key: `out-${i}`,
      label: outputNames?.[i] ?? `OUT[${i}]`,
      kind: 'out',
      values: history.map((h) => h.outputs[i] ?? 0),
      current: currentOutputs[i] ?? 0,
    });
  }

  const stepW = 36;
  const labelW = 92;
  const rowH = 34;
  const slots = Math.max(10, history.length);
  const svgW = labelW + slots * stepW + 18;
  const svgH = Math.max(100, channels.length * rowH + 26);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* DIP Switch Input Bank */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span className="field-label">
            Input Pin DIP Bank ({nIn} {nIn === 1 ? 'bit' : 'bits'})
          </span>
          {nIn > 0 && (
            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetAllInputs(0)}>
                All 0
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetAllInputs(1)}>
                All 1
              </button>
            </div>
          )}
        </div>

        {nIn === 0 ? (
          <div className="alert alert-copper" style={{ fontSize: '12px' }}>
            Autonomous 0-input circuit driven purely by internal LATCH state. Press Clock Beat below to observe state oscillations.
          </div>
        ) : (
          <div className="dip-bank">
            {Array.from({ length: Math.min(nIn, 32) }).map((_, idx) => {
              const bit = currentInputs[idx] ?? 0;
              return (
                <button
                  key={idx}
                  type="button"
                  className="dip-switch"
                  aria-pressed={bit === 1}
                  onClick={() => onToggleInput(idx)}
                >
                  <span className="dip-label">{inputNames?.[idx] ?? `IN[${idx}]`}</span>
                  <span className="dip-val tabular">{bit}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Output & State Terminal Readout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: nState > 0 ? '1fr 1fr' : '1fr',
          gap: '10px',
        }}
      >
        <div
          style={{
            padding: '10px 12px',
            background: 'var(--well)',
            border: '1px solid var(--hairline)',
            borderRadius: 'var(--r-md)',
          }}
        >
          <div className="field-label" style={{ marginBottom: '6px' }}>
            Output Pins (LSB first)
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {currentOutputs.slice(0, 16).map((b, i) => (
              <span key={i} className={`badge ${b ? 'badge-ok' : 'badge-neutral'}`}>
                {outputNames?.[i] ?? `OUT[${i}]`}={b}
              </span>
            ))}
          </div>
        </div>

        {nState > 0 && (
          <div
            style={{
              padding: '10px 12px',
              background: 'var(--well)',
              border: '1px solid var(--hairline)',
              borderRadius: 'var(--r-md)',
            }}
          >
            <div className="field-label" style={{ marginBottom: '6px' }}>
              Latch State Vector ({nState} bits)
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {currentState.slice(0, 16).map((b, i) => (
                <span key={i} className={`badge ${b ? 'badge-copper' : 'badge-neutral'}`}>
                  {latchNames?.[i] ?? `Q[${i}]`}={b}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Clock Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={onStepBeat}>
          <StepForward size={14} /> Step 1 Beat
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRunBeats(8)}>
          <Play size={14} /> Clock 8 Beats
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onReset}>
          <RotateCcw size={14} /> Reset Trace
        </button>
        <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-tertiary)', marginLeft: 'auto' }}>
          Latest: T{history.length > 0 ? history[history.length - 1].beat : 0} ({history.length} shown)
        </span>
      </div>

      {/* Digital Logic Waveform SVG */}
      <div className="scope-well scope-grid-bg">
        <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} role="img" aria-label="Digital timing waveform">
          {/* Beat grid lines & real beat numbers */}
          {Array.from({ length: slots }).map((_, i) => {
            const x = labelW + i * stepW;
            const beatNum = history[i]?.beat ?? (history.length > 0 ? history[history.length - 1].beat + (i - history.length + 1) : i);
            return (
              <g key={i}>
                <line
                  x1={x}
                  y1={20}
                  x2={x}
                  y2={svgH}
                  stroke="rgba(255,255,255,0.05)"
                  strokeWidth={1}
                />
                <text
                  x={x + stepW / 2}
                  y={14}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  T{beatNum}
                </text>
              </g>
            );
          })}

          {channels.map((ch, rowIdx) => {
            const top = 24 + rowIdx * rowH;
            const yHi = top + 7;
            const yLo = top + 25;
            const strokeColor =
              ch.kind === 'out' ? '#22c55e' : ch.kind === 'state' ? '#38bdf8' : '#e5a00d';

            let pathD = '';
            ch.values.forEach((v, i) => {
              const x0 = labelW + i * stepW;
              const x1 = x0 + stepW;
              const y = v ? yHi : yLo;
              if (i === 0) {
                pathD += `M ${x0} ${y} L ${x1} ${y}`;
              } else {
                const prevY = ch.values[i - 1] ? yHi : yLo;
                if (prevY !== y) {
                  pathD += ` L ${x0} ${y}`;
                }
                pathD += ` L ${x1} ${y}`;
              }
            });

            return (
              <g key={ch.key}>
                <line
                  x1={0}
                  y1={top + rowH}
                  x2={svgW}
                  y2={top + rowH}
                  stroke="rgba(255,255,255,0.04)"
                  strokeWidth={1}
                />
                <text
                  x={10}
                  y={top + 20}
                  fill={strokeColor}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {ch.label.length > 10 ? `${ch.label.slice(0, 9)}…` : ch.label}
                </text>
                {pathD && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={2}
                    strokeLinejoin="miter"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
