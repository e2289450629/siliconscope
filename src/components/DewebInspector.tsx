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
  onQuickSwitchChip?: (cpuIndex: number, circuitId: number) => void;
}

export const DewebInspector: React.FC<DewebInspectorProps> = ({
  lang,
  bundle,
  onQuickSwitchChip,
}) => {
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

  const handleInspectFile = async (path: string) => {
    if (!bundle?.containerAddress) return;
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
    <section className="surface-card">
      <div className="surface-head">
        <h2 className="surface-title">
          <FileCode2 size={14} color="var(--signal-ref)" /> {t.dewebTitle}
        </h2>
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          <span className={`badge ${bundle?.isContainerOpened ? 'badge-ok' : 'badge-neutral'}`}>
            {bundle?.isContainerOpened ? 'ERC-6551 Open' : 'Unopened'}
          </span>
          <span className="badge badge-neutral">
            {bundle ? `${bundle.dewebPathCount} file(s)` : '0 file(s)'}
          </span>
        </div>
      </div>

      <div className="surface-body">
        {!bundle || bundle.dewebPaths.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="alert alert-cobalt">{t.dewebEmpty}</div>
            {onQuickSwitchChip && (
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onQuickSwitchChip(0, 1)}
                >
                  OnlyTestXLayer #1 (.well-known/taperelay.json)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onQuickSwitchChip(476, 1)}
                >
                  TapeGate #1 (208-Gate DeWEB)
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', color: 'var(--ink-tertiary)' }}>{t.dewebHint}</span>
              <div className="preset-rail">
                {bundle.dewebPaths.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`preset-btn ${selectedPath === p ? 'active' : ''}`}
                    onClick={() => void handleInspectFile(p)}
                    disabled={loading}
                  >
                    {loading && selectedPath === p ? <Loader2 size={11} className="spin" /> : <ShieldCheck size={11} />}
                    <span className="mono">{p}</span>
                  </button>
                ))}
              </div>
            </div>

            {bundle.containerAddress && (
              <div className="mono" style={{ fontSize: '11px', color: 'var(--ink-tertiary)' }}>
                ERC-6551 Container: {bundle.containerAddress}
              </div>
            )}

            {error && (
              <div className="alert alert-fault">
                <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                <span>{error}</span>
              </div>
            )}

            {file && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className={`alert ${file.sha256Match ? 'alert-ok' : 'alert-fault'}`}>
                  {file.sha256Match ? (
                    <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                  ) : (
                    <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <strong>
                      {file.sha256Match
                        ? `${t.dewebVerified} (${file.size} B · ${file.contentType})`
                        : 'SHA-256 mismatch!'}
                    </strong>
                    <div className="mono" style={{ fontSize: '10.5px', marginTop: '2px', wordBreak: 'break-all' }}>
                      SHA-256: {file.computedSha256} · Block #{file.pinnedBlock.toLocaleString()}
                    </div>
                  </div>
                </div>

                {file.textPreview !== null && (
                  <pre className="code-snippet-box" style={{ maxHeight: '220px', whiteSpace: 'pre-wrap' }}>
                    {file.textPreview}
                  </pre>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
