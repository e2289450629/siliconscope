import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ShieldCheck, XCircle, Loader2 } from 'lucide-react';
import {
  EquivalenceCertificate,
  runOnchainEquivalenceAudit,
} from '../engine/equivalence';
import { OnchainCircuitBundle } from '../engine/xlayerRpc';

interface EquivalencePanelProps {
  bundle: OnchainCircuitBundle | null;
}

export const EquivalencePanel: React.FC<EquivalencePanelProps> = ({ bundle }) => {
  const [sampleCount, setSampleCount] = useState(8);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [cert, setCert] = useState<EquivalenceCertificate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runSeqRef = useRef(0);

  const bundleId = bundle ? `${bundle.cpuAddress}:${bundle.circuitId.toString()}` : null;
  useEffect(() => {
    runSeqRef.current += 1;
    setRunning(false);
    setCert(null);
    setError(null);
    setProgress(null);
  }, [bundleId]);

  const handleRun = async () => {
    if (!bundle) return;
    const reqId = ++runSeqRef.current;
    setRunning(true);
    setError(null);
    setProgress({ done: 0, total: sampleCount });
    try {
      const result = await runOnchainEquivalenceAudit(bundle, sampleCount, (done, total) => {
        if (reqId === runSeqRef.current) {
          setProgress({ done, total });
        }
      });
      if (reqId !== runSeqRef.current) return;
      setCert(result);
    } catch (err) {
      if (reqId !== runSeqRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === runSeqRef.current) {
        setRunning(false);
      }
    }
  };

  const handleDownload = () => {
    if (!cert) return;
    const blob = new Blob([JSON.stringify(cert, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tap02-equivalence-${cert.target.canonicalName.replace(/[^a-z0-9.-]/gi, '_')}-blk${cert.pinnedBlock}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!bundle) {
    return (
      <div className="alert alert-copper">
        Load a live circuit from OKX X Layer first to run bit-exact local vs. onchain eval()/step() equivalence verification.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <label className="field-label" htmlFor="eq-count">
            Vectors / Beats
          </label>
          <select
            id="eq-count"
            className="select-input"
            style={{ height: '32px', width: '96px' }}
            value={sampleCount}
            onChange={(e) => setSampleCount(Number(e.target.value))}
            disabled={running}
          >
            <option value={4}>4</option>
            <option value={8}>8</option>
            <option value={12}>12</option>
            <option value={16}>16</option>
          </select>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRun}
            disabled={running}
          >
            {running ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
            {running && progress
              ? `Proving ${progress.done}/${progress.total}...`
              : 'Verify Bit-Exact vs X Layer'}
          </button>
        </div>

        {cert && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownload}>
            <Download size={14} /> Export TAP-02 §7 JSON Certificate
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-fault">
          <XCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{error}</span>
        </div>
      )}

      {cert && (
        <>
          <div className={`alert ${cert.allMatched ? 'alert-ok' : 'alert-fault'}`}>
            {cert.allMatched ? (
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            ) : (
              <XCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            )}
            <div>
              <strong>
                {cert.allMatched
                  ? `100% Bit-Exact Match (${cert.vectorsChecked}/${cert.vectorsChecked} vectors)`
                  : 'Mismatch detected between local TAP-02 engine and X Layer contract'}
              </strong>
              <div className="mono" style={{ fontSize: '11px', marginTop: '4px', opacity: 0.9 }}>
                Pinned Block #{cert.pinnedBlock} · Consensus: {cert.consensusMode} · REF deps:{' '}
                {cert.target.refDependencies.length} · Circuit Impl: {cert.factorySealCircuitImpl.slice(0, 12)}...
              </div>
            </div>
          </div>

          <div className="scope-well" style={{ maxHeight: '280px' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vector</th>
                  <th>Input (LSB)</th>
                  <th>State In</th>
                  <th>Local Out</th>
                  <th>X Layer Out</th>
                  <th>Next State</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {cert.vectors.map((v) => (
                  <tr key={v.index}>
                    <td>{v.label}</td>
                    <td>{v.inputHex}</td>
                    <td>{v.stateInHex}</td>
                    <td>{v.localOutputHex}</td>
                    <td>{v.onchainOutputHex}</td>
                    <td>{v.onchainNewStateHex}</td>
                    <td>
                      <span className={`badge ${v.match ? 'badge-ok' : 'badge-fault'}`}>
                        {v.match ? 'MATCH' : 'DIFF'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
