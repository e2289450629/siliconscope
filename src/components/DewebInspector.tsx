import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileCode2, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import {
  fetchAndVerifyDewebFile,
  OnchainCircuitBundle,
  VerifiedDewebFile,
} from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface DewebInspectorProps {
  lang: Lang;
  bundle: OnchainCircuitBundle | null;
}

export const DewebInspector: React.FC<DewebInspectorProps> = ({ lang, bundle }) => {
  const t = I18N[lang];
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [file, setFile] = useState<VerifiedDewebFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  const bundleKey = bundle ? `${bundle.cpuAddress}:${bundle.circuitId.toString()}` : null;
  useEffect(() => {
    reqSeqRef.current += 1;
    setSelectedPath(null);
    setFile(null);
    setError(null);
    setLoading(false);
  }, [bundleKey]);

  if (!bundle || !bundle.containerAddress) return null;

  const handleInspectFile = async (path: string) => {
    if (!bundle.containerAddress) return;
    const reqId = ++reqSeqRef.current;
    setSelectedPath(path);
    setLoading(true);
    setError(null);
    try {
      const verified = await fetchAndVerifyDewebFile(bundle.containerAddress, path, bundle.consensus);
      if (reqId !== reqSeqRef.current) return;
      setFile(verified);
    } catch (err) {
      if (reqId !== reqSeqRef.current) return;
      setFile(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === reqSeqRef.current) setLoading(false);
    }
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title-wrap">
          <h2 className="panel-title">
            <FileCode2 size={15} color="var(--signal-ref)" /> {t.dewebTitle}
          </h2>
          <p className="panel-hint">{bundle.dewebPaths.length > 0 ? t.dewebHint : t.dewebEmpty}</p>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <span className={`badge ${bundle.isContainerOpened ? 'badge-ok' : 'badge-neutral'}`}>
            {bundle.isContainerOpened ? 'ERC-6551 Opened' : 'Unopened'}
          </span>
          <span className="badge badge-neutral">
            {bundle.dewebPathCount} file(s)
          </span>
        </div>
      </div>

      {bundle.dewebPaths.length > 0 && (
        <div className="panel-body">
          <div className="preset-rail">
            {bundle.dewebPaths.map((p) => (
              <button
                key={p}
                type="button"
                className={`preset-btn ${selectedPath === p ? 'active' : ''}`}
                onClick={() => void handleInspectFile(p)}
                disabled={loading}
              >
                {loading && selectedPath === p ? <Loader2 size={12} className="spin" /> : <ShieldCheck size={12} />}
                <span className="mono">{p}</span>
              </button>
            ))}
          </div>

          {error && (
            <div className="alert alert-fault">
              <XCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{error}</span>
            </div>
          )}

          {file && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className={`alert ${file.sha256Match ? 'alert-ok' : 'alert-fault'}`}>
                {file.sha256Match ? (
                  <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                ) : (
                  <XCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                )}
                <div style={{ minWidth: 0 }}>
                  <strong>
                    {file.sha256Match
                      ? `${t.dewebVerified} (${file.size} B · ${file.contentType})`
                      : 'SHA-256 mismatch!'}
                  </strong>
                  <div className="mono" style={{ fontSize: '11px', marginTop: '3px', wordBreak: 'break-all' }}>
                    SHA-256: {file.computedSha256} · Block #{file.pinnedBlock} ({file.consensusMode})
                  </div>
                </div>
              </div>

              {file.textPreview !== null && (
                <pre
                  className="hex-box"
                  style={{ margin: 0, maxHeight: '180px', whiteSpace: 'pre-wrap', color: 'var(--ink-primary)' }}
                >
                  {file.textPreview}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
