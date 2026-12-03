import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileCode2, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import {
  fetchAndVerifyDewebFile,
  OnchainCircuitBundle,
  VerifiedDewebFile,
} from '../engine/xlayerRpc';

interface DewebInspectorProps {
  bundle: OnchainCircuitBundle | null;
}

export const DewebInspector: React.FC<DewebInspectorProps> = ({ bundle }) => {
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

  if (!bundle || !bundle.containerAddress) {
    return null;
  }

  const handleInspectFile = async (path: string) => {
    if (!bundle.containerAddress) return;
    const reqId = ++reqSeqRef.current;
    setSelectedPath(path);
    setLoading(true);
    setError(null);
    try {
      const verified = await fetchAndVerifyDewebFile(
        bundle.containerAddress,
        path,
        bundle.consensus
      );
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
        <h2 className="panel-title">
          <FileCode2 size={15} color="var(--signal-ref)" /> TAP-10 DeWEB Container &amp; SHA-256 Verifier
        </h2>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <span className={`badge ${bundle.isContainerOpened ? 'badge-ok' : 'badge-neutral'}`}>
            {bundle.isContainerOpened ? 'ERC-6551 Opened' : 'Container Unopened'}
          </span>
          <span className={`badge ${bundle.isContainerLive ? 'badge-copper' : 'badge-neutral'}`}>
            {bundle.isContainerLive ? 'Domain Live' : 'Unpaid / Preview'}
          </span>
        </div>
      </div>

      <div className="panel-body">
        <div
          className="mono"
          style={{
            fontSize: '12px',
            color: 'var(--ink-secondary)',
            display: 'flex',
            gap: '16px',
            flexWrap: 'wrap',
            wordBreak: 'break-all',
          }}
        >
          <span>Container: {bundle.containerAddress}</span>
          <span>SiteRegistry Files: {bundle.dewebPathCount}</span>
        </div>

        {bundle.dewebPaths.length === 0 ? (
          <div style={{ fontSize: '12.5px', color: 'var(--ink-tertiary)' }}>
            No onchain files are currently stored in X Layer SiteRegistry for this ERC-6551 container.
            Try <strong>OnlyTestXLayer #1</strong> or <strong>TapeGate #1</strong> to inspect and SHA-256 verify live onchain DeWEB payloads.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="preset-rail">
              {bundle.dewebPaths.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`preset-btn ${selectedPath === p ? 'active' : ''}`}
                  onClick={() => void handleInspectFile(p)}
                  disabled={loading}
                >
                  {loading && selectedPath === p ? (
                    <Loader2 size={12} className="spin" />
                  ) : (
                    <ShieldCheck size={12} />
                  )}
                  <span>{p}</span>
                </button>
              ))}
            </div>

            {error && (
              <div className="alert alert-fault">
                <XCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{error}</span>
              </div>
            )}

            {file && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div className={`alert ${file.sha256Match ? 'alert-ok' : 'alert-fault'}`}>
                  {file.sha256Match ? (
                    <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                  ) : (
                    <XCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <strong>
                      {file.sha256Match
                        ? `SHA-256 Byte-Verified (${file.size} bytes · ${file.contentType})`
                        : 'SHA-256 integrity mismatch against onchain SiteRegistry!'}
                    </strong>
                    <div className="mono" style={{ fontSize: '11px', marginTop: '4px', wordBreak: 'break-all' }}>
                      Onchain SHA-256: {file.onchainSha256}
                      <br />
                      WebCrypto SHA-256: {file.computedSha256} · Pinned Block #{file.pinnedBlock} ({file.consensusMode})
                    </div>
                  </div>
                </div>

                {file.textPreview !== null && (
                  <pre
                    className="hex-box"
                    style={{
                      margin: 0,
                      maxHeight: '220px',
                      whiteSpace: 'pre-wrap',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {file.textPreview}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
