import React from 'react';
import { Play, RotateCcw, StepForward } from 'lucide-react';
import { I18N, Lang } from '../i18n';

export interface BeatSample {
  beat: number;
  inputs: number[];
  state: number[];
  outputs: number[];
}

interface WaveformOscilloscopeProps {
  lang: Lang;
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
  lang,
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
  const t = I18N[lang];

  const channels: Array<{
    key: string;
    label: string;
    kind: 'in' | 'state' | 'out';
    values: number[];
  }> = [];

  const inShown = Math.min(nIn, 6);
  for (let i = 0; i < inShown; i++) {
    channels.push({
      key: `in-${i}`,
      label: inputNames?.[i] ?? `IN[${i}]`,
      kind: 'in',
      values: history.map((h) => h.inputs[i] ?? 0),
    });
  }

  const stateShown = Math.min(nState, 6);
  for (let i = 0; i < stateShown; i++) {
    channels.push({
      key: `st-${i}`,
      label: latchNames?.[i] ?? `Q[${i}]`,
      kind: 'state',
      values: history.map((h) => h.state[i] ?? 0),
    });
  }

  const outShown = Math.min(nOut, 6);
  for (let i = 0; i < outShown; i++) {
    channels.push({
      key: `out-${i}`,
      label: outputNames?.[i] ?? `OUT[${i}]`,
      kind: 'out',
      values: history.map((h) => h.outputs[i] ?? 0),
    });
  }

  const stepW = 30;
  const labelW = 78;
  const rowH = 28;
  const slots = Math.max(9, history.length);
  const svgW = labelW + slots * stepW + 14;
  const svgH = Math.max(84, channels.length * rowH + 22);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* DIP Switch Input Bank */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span className="field-label">
            {t.inputsLabel} ({nIn})
          </span>
          {nIn > 0 && (
            <div style={{ display: 'flex', gap: '5px' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetAllInputs(0)}>
                {t.allZero}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetAllInputs(1)}>
                {t.allOne}
              </button>
            </div>
          )}
        </div>

        {nIn === 0 ? (
          <div className="alert alert-copper" style={{ fontSize: '12px', padding: '7px 10px' }}>
            {t.autonomousHint}
          </div>
        ) : (
          <div className="dip-bank" style={{ maxHeight: nIn > 12 ? '132px' : undefined, overflowY: nIn > 12 ? 'auto' : undefined }}>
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

      {/* Live Output & Memory Readout */}
      <div style={{ display: 'grid', gridTemplateColumns: nState > 0 ? '1fr 1fr' : '1fr', gap: '8px' }}>
        <div
          style={{
            padding: '8px 10px',
            background: 'var(--well)',
            border: '1px solid var(--hairline)',
            borderRadius: 'var(--r-md)',
          }}
        >
          <div className="field-label" style={{ marginBottom: '5px' }}>
            {t.outputsLabel}
          </div>
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
            {currentOutputs.slice(0, 12).map((b, i) => (
              <span key={i} className={`badge ${b ? 'badge-ok' : 'badge-neutral'}`}>
                {outputNames?.[i] ?? `OUT[${i}]`} = {b}
              </span>
            ))}
          </div>
        </div>

        {nState > 0 && (
          <div
            style={{
              padding: '8px 10px',
              background: 'var(--well)',
              border: '1px solid var(--hairline)',
              borderRadius: 'var(--r-md)',
            }}
          >
            <div className="field-label" style={{ marginBottom: '5px' }}>
              {t.stateLabel}
            </div>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {currentState.slice(0, 12).map((b, i) => (
                <span key={i} className={`badge ${b ? 'badge-copper' : 'badge-neutral'}`}>
                  {latchNames?.[i] ?? `Q[${i}]`}={b}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Clock Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={onStepBeat}>
          <StepForward size={13} /> {t.step1}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRunBeats(8)}>
          <Play size={13} /> {t.run8}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onReset}>
          <RotateCcw size={13} /> {t.reset}
        </button>
        <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)', marginLeft: 'auto' }}>
          Latest: T{history.length > 0 ? history[history.length - 1].beat : 0} ({history.length})
        </span>
      </div>

      {/* Compact Digital Timing Waveform */}
      <div className="scope-well scope-grid-bg">
        <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} role="img" aria-label="Digital timing waveform">
          {Array.from({ length: slots }).map((_, i) => {
            const x = labelW + i * stepW;
            const beatNum =
              history[i]?.beat ??
              (history.length > 0 ? history[history.length - 1].beat + (i - history.length + 1) : i);
            return (
              <g key={i}>
                <line x1={x} y1={18} x2={x} y2={svgH} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
                <text
                  x={x + stepW / 2}
                  y={12}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  T{beatNum}
                </text>
              </g>
            );
          })}

          {channels.map((ch, rowIdx) => {
            const top = 20 + rowIdx * rowH;
            const yHi = top + 6;
            const yLo = top + 21;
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
                if (prevY !== y) pathD += ` L ${x0} ${y}`;
                pathD += ` L ${x1} ${y}`;
              }
            });

            return (
              <g key={ch.key}>
                <line x1={0} y1={top + rowH} x2={svgW} y2={top + rowH} stroke="rgba(255,255,255,0.04)" strokeWidth={1} />
                <text
                  x={8}
                  y={top + 17}
                  fill={strokeColor}
                  fontSize="10.5"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {ch.label.length > 9 ? `${ch.label.slice(0, 8)}…` : ch.label}
                </text>
                {pathD && <path d={pathD} fill="none" stroke={strokeColor} strokeWidth={2} strokeLinejoin="miter" />}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
