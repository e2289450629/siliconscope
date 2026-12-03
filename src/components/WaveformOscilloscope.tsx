import React, { useMemo } from 'react';
import { Pause, Play, Radio, RotateCcw, StepForward } from 'lucide-react';
import { I18N, Lang } from '../i18n';

export interface BeatSample {
  beat: number;
  inputs: number[];
  state: number[];
  outputs: number[];
}

interface WaveformOscilloscopeProps {
  lang: Lang;
  theme?: 'light' | 'dark';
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
  liveClock?: boolean;
  onToggleLiveClock?: () => void;
  onToggleInput: (idx: number) => void;
  onSetAllInputs: (val: 0 | 1) => void;
  onStepBeat: () => void;
  onRunBeats: (count: number) => void;
  onReset: () => void;
}

export const WaveformOscilloscope: React.FC<WaveformOscilloscopeProps> = ({
  lang,
  theme = 'light',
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
  liveClock = false,
  onToggleLiveClock,
  onToggleInput,
  onSetAllInputs,
  onStepBeat,
  onRunBeats,
  onReset,
}) => {
  const t = I18N[lang];

  const inputHex = useMemo(() => {
    if (nIn === 0) return null;
    let val = 0n;
    const count = Math.min(nIn, 32);
    for (let i = 0; i < count; i++) {
      if (currentInputs[i]) val |= 1n << BigInt(i);
    }
    const hexDigits = Math.max(1, Math.ceil(count / 4));
    return `0x${val.toString(16).padStart(hexDigits, '0')}`;
  }, [currentInputs, nIn]);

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

  const isLight = theme === 'light';
  const stepW = 28;
  const labelW = 68;
  const rowH = 26;
  const slots = Math.max(9, history.length);
  const svgW = labelW + slots * stepW + 10;
  const svgH = Math.max(76, channels.length * rowH + 20);
  const activeColIdx = Math.max(0, history.length - 1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* Tactile Hardware DIP Switch Bank */}
      <div className="rack-section">
        <div className="rack-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span className="rack-label">
              {t.inputsLabel} ({nIn})
            </span>
            {inputHex && nIn >= 4 && (
              <span className="badge badge-neutral" style={{ fontSize: '10px', padding: '1px 5px' }}>
                {inputHex}
              </span>
            )}
          </div>
          {nIn > 0 && (
            <div style={{ display: 'flex', gap: '4px' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSetAllInputs(0)}>
                {t.allZero}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSetAllInputs(1)}>
                {t.allOne}
              </button>
            </div>
          )}
        </div>

        {nIn === 0 ? (
          <div className="alert alert-copper" style={{ fontSize: '11.5px', padding: '6px 9px' }}>
            {t.autonomousHint}
          </div>
        ) : (
          <div className={nIn > 4 ? 'dip-bank-grid' : 'dip-bank'}>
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
                  <span className="dip-meta">
                    <span className="dip-label">{inputNames?.[idx] ?? `IN[${idx}]`}</span>
                    <span className="dip-val tabular">{bit}</span>
                  </span>
                  <span className="dip-track" aria-hidden="true">
                    <span className="dip-knob" />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Output & Latch LED Probes */}
      <div className="io-readout-grid">
        <div className="led-readout-box">
          <span className="rack-label">{t.outputsLabel}</span>
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
            {currentOutputs.slice(0, 12).map((b, i) => (
              <span key={i} className={`led-pill ${b ? 'on-green' : ''}`}>
                <span className="led-bulb" />
                {outputNames?.[i] ?? `OUT[${i}]`} = {b}
              </span>
            ))}
          </div>
        </div>

        {nState > 0 && (
          <div className="led-readout-box">
            <span className="rack-label">{t.stateLabel}</span>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {currentState.slice(0, 12).map((b, i) => (
                <span key={i} className={`led-pill ${b ? 'on-copper' : ''}`}>
                  <span className="led-bulb" />
                  {latchNames?.[i] ?? `Q[${i}]`} = {b}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Logic Analyzer Oscilloscope with Integrated Clock Bezel */}
      <div className="rack-section" style={{ gap: '5px' }}>
        <div className="rack-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
            {nState > 0 && onToggleLiveClock && (
              <button
                type="button"
                className={`btn btn-sm ${liveClock ? 'btn-primary' : 'btn-secondary'}`}
                onClick={onToggleLiveClock}
              >
                {liveClock ? <Pause size={11} /> : <Radio size={11} />}
                {liveClock
                  ? lang === 'zh'
                    ? '暂停时钟'
                    : 'Pause'
                  : lang === 'zh'
                  ? '实时振荡'
                  : 'Live 2Hz'}
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={onStepBeat}>
              <StepForward size={12} /> {t.step1}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRunBeats(8)}>
              <Play size={12} /> {t.run8}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
              <RotateCcw size={12} /> {t.reset}
            </button>
          </div>
          <span className="mono" style={{ fontSize: '10.5px', color: 'var(--ink-tertiary)' }}>
            T{history.length > 0 ? history[history.length - 1].beat : 0} ({history.length})
          </span>
        </div>

        <div className="scope-well scope-grid-bg">
          <svg
            width={svgW}
            height={svgH}
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ display: 'block' }}
            role="img"
            aria-label="Digital timing waveform oscilloscope"
          >
            {/* Active Beat Column Highlight */}
            {history.length > 0 && (
              <rect
                x={labelW + activeColIdx * stepW}
                y={16}
                width={stepW}
                height={svgH - 16}
                fill={isLight ? 'rgba(29, 78, 216, 0.07)' : 'rgba(240, 165, 0, 0.06)'}
              />
            )}

            {/* Vertical Beat Ticks */}
            {Array.from({ length: slots }).map((_, i) => {
              const x = labelW + i * stepW;
              const beatNum =
                history[i]?.beat ??
                (history.length > 0 ? history[history.length - 1].beat + (i - history.length + 1) : i);
              const isLatest = i === activeColIdx && history.length > 0;
              return (
                <g key={i}>
                  <line
                    x1={x}
                    y1={16}
                    x2={x}
                    y2={svgH}
                    stroke={
                      isLatest
                        ? isLight
                          ? 'rgba(29,78,216,0.35)'
                          : 'rgba(240,165,0,0.28)'
                        : isLight
                        ? 'rgba(15,23,42,0.06)'
                        : 'rgba(255,255,255,0.045)'
                    }
                    strokeWidth={1}
                  />
                  <text
                    x={x + stepW / 2}
                    y={11}
                    textAnchor="middle"
                    fill={isLatest ? (isLight ? '#1d4ed8' : '#f0a500') : isLight ? '#64748b' : '#586578'}
                    fontSize="9"
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={isLatest ? '700' : '500'}
                  >
                    T{beatNum}
                  </text>
                </g>
              );
            })}

            {/* Channels with Filled HIGH Pulse Area + Crisp Step Edges */}
            {channels.map((ch, rowIdx) => {
              const top = 18 + rowIdx * rowH;
              const yHi = top + 5;
              const yLo = top + 20;
              const strokeColor =
                ch.kind === 'out'
                  ? isLight
                    ? '#059669'
                    : '#10b981'
                  : ch.kind === 'state'
                  ? isLight
                    ? '#0284c7'
                    : '#38bdf8'
                  : isLight
                  ? '#d97706'
                  : '#f0a500';
              const fillColor =
                ch.kind === 'out'
                  ? isLight
                    ? 'rgba(5, 150, 105, 0.12)'
                    : 'rgba(16, 185, 129, 0.14)'
                  : ch.kind === 'state'
                  ? isLight
                    ? 'rgba(2, 132, 199, 0.12)'
                    : 'rgba(56, 189, 248, 0.14)'
                  : isLight
                  ? 'rgba(217, 119, 6, 0.12)'
                  : 'rgba(240, 165, 0, 0.13)';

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
                  <line
                    x1={0}
                    y1={top + rowH}
                    x2={svgW}
                    y2={top + rowH}
                    stroke={isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.04)'}
                    strokeWidth={1}
                  />
                  {ch.values.map((v, i) =>
                    v ? (
                      <rect
                        key={i}
                        x={labelW + i * stepW}
                        y={yHi}
                        width={stepW}
                        height={yLo - yHi}
                        fill={fillColor}
                      />
                    ) : null
                  )}
                  <text
                    x={7}
                    y={top + 16}
                    fill={strokeColor}
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight="600"
                  >
                    {ch.label.length > 8 ? `${ch.label.slice(0, 7)}…` : ch.label}
                  </text>
                  {pathD && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={1.8}
                      strokeLinejoin="miter"
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
