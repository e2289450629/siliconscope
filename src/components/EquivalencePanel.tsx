import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { EquivalenceCertificate, runOnchainEquivalenceAudit } from '../engine/equivalence';
import { OnchainCircuitBundle } from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface EquivalencePanelProps {
  lang: Lang;
  bundle: OnchainCircuitBundle | null;
  triggerSeq?: number;
  onVerified?: (cert: EquivalenceCertificate) => void;
}

export const EquivalencePanel: React.FC<EquivalencePanelProps> = ({
  lang,
  bundle,
  triggerSeq = 0,
  onVerified,
}) => {
  const t = I18N[lang];
  const [sampleCount, setSampleCount] = useState(4);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [cert, setCert] = useState<EquivalenceCertificate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runSeqRef = useRef(0);
  const lastTriggerRef = useRef(triggerSeq);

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
        if (reqId === runSeqRef.current) setProgress({ done, total });
      });
      if (reqId !== runSeqRef.current) return;
      setCert(result);
      onVerified?.(result);
    } catch (err) {
      if (reqId !== runSeqRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === runSeqRef.current) setRunning(false);
    }
  };

  useEffect(() => {
    if (triggerSeq > lastTriggerRef.current && bundle) {
      lastTriggerRef.current = triggerSeq;
      void handleRun();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerSeq, bundleId]);

  const handleDownload = () => {
    if (!cert) return;
    const blob = new Blob([JSON.stringify(cert, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tap02-proof-${cert.target.canonicalName.replace(/[^a-z0-9.-]/gi, '_')}-blk${cert.pinnedBlock}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!bundle) {
    return (
      <div style={{ fontSize: '12px', color: 'var(--ink-tertiary)', paddingTop: '4px' }}>
        {t.verifyNeedChain}
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        paddingTop: '10px',
        borderTop: '1px solid var(--hairline)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="field-label">{t.verifyTitle}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <select
            aria-label="Vector count"
            className="select-input"
            style={{ height: '30px', width: '68px', fontSize: '12px' }}
            value={sampleCount}
            onChange={(e) => setSampleCount(Number(e.target.value))}
            disabled={running}
          >
            <option value={4}>4×</option>
            <option value={8}>8×</option>
            <option value={12}>12×</option>
          </select>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleRun()} disabled={running}>
            {running ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />}
            {running && progress ? `${t.verifyingBtn} ${progress.done}/${progress.total}` : t.verifyBtn}
          </button>
          {cert && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownload}>
              <Download size={13} /> {t.exportCert}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-fault" style={{ fontSize: '12px' }}>
          <XCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{error}</span>
        </div>
      )}

      {cert && (
        <div className={`alert ${cert.allMatched ? 'alert-ok' : 'alert-fault'}`} style={{ fontSize: '12px' }}>
          {cert.allMatched ? (
            <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          ) : (
            <XCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          )}
          <div>
            <strong>
              {cert.allMatched
                ? `${t.verifyPass} (${cert.vectorsChecked}/${cert.vectorsChecked})`
                : t.verifyFail}
            </strong>
            <div className="mono" style={{ fontSize: '11px', marginTop: '3px', opacity: 0.9 }}>
              Block #{cert.pinnedBlock} · {cert.consensusMode} · REF deps: {cert.target.refDependencies.length}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
