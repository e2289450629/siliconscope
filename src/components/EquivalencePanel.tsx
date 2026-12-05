import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  Loader2,
  PenTool,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  EquivalenceCertificate,
  runOnchainEquivalenceAudit,
  verifyCertificateIntegrity,
} from '../engine/equivalence';
import { bytesToHex } from '../engine/tap02';
import { OnchainCircuitBundle } from '../engine/xlayerRpc';
import type { ConnectedSession } from './Modals';
import { I18N, Lang } from '../i18n';

interface EquivalencePanelProps {
  lang: Lang;
  bundle: OnchainCircuitBundle | null;
  triggerSeq?: number;
  expanded?: boolean;
  customRpcUrl?: string;
  initialCert?: EquivalenceCertificate | null;
  walletSession?: ConnectedSession | null;
  onRequestConnectWallet?: () => void;
  onVerified?: (cert: EquivalenceCertificate) => void;
  onError?: (message: string) => void;
}

const SAMPLE_OPTIONS = [4, 8, 12] as const;

export const EquivalencePanel: React.FC<EquivalencePanelProps> = ({
  lang,
  bundle,
  triggerSeq = 0,
  expanded = false,
  customRpcUrl,
  initialCert = null,
  walletSession,
  onRequestConnectWallet,
  onVerified,
  onError,
}) => {
  const t = I18N[lang];
  const [sampleCount, setSampleCount] = useState<number>(4);
  const [running, setRunning] = useState(false);
  const [signing, setSigning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [cert, setCert] = useState<EquivalenceCertificate | null>(() => {
    if (
      initialCert &&
      bundle &&
      initialCert.target.cpuAddress.toLowerCase() === bundle.cpuAddress.toLowerCase() &&
      initialCert.target.circuitId === bundle.circuitId.toString()
    ) {
      return initialCert;
    }
    return null;
  });
  const [error, setError] = useState<string | null>(null);
  const [importVerifyResult, setImportVerifyResult] = useState<{
    valid: boolean;
    reason: string;
  } | null>(null);
  const runSeqRef = useRef(0);
  const lastTriggerRef = useRef(triggerSeq);
  const certUploadRef = useRef<HTMLInputElement | null>(null);

  const bundleId = bundle ? `${bundle.cpuAddress}:${bundle.circuitId.toString()}` : null;
  useEffect(() => {
    runSeqRef.current += 1;
    setRunning(false);
    setSigning(false);
    if (
      initialCert &&
      bundle &&
      initialCert.target.cpuAddress.toLowerCase() === bundle.cpuAddress.toLowerCase() &&
      initialCert.target.circuitId === bundle.circuitId.toString()
    ) {
      setCert(initialCert);
    } else {
      setCert(null);
    }
    setError(null);
    setProgress(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleId]);

  const handleRun = async () => {
    if (!bundle) return;
    const reqId = ++runSeqRef.current;
    setRunning(true);
    setError(null);
    setProgress({ done: 0, total: sampleCount });
    try {
      const result = await runOnchainEquivalenceAudit(
        bundle,
        sampleCount,
        (done, total) => {
          if (reqId === runSeqRef.current) setProgress({ done, total });
        },
        customRpcUrl
      );
      if (reqId !== runSeqRef.current) return;
      setCert(result);
      onVerified?.(result);
    } catch (err) {
      if (reqId !== runSeqRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      onError?.(msg);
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

  const handleSignAttestation = async () => {
    if (!cert) return;
    if (!walletSession?.provider || !walletSession.address) {
      onRequestConnectWallet?.();
      return;
    }
    setSigning(true);
    setError(null);
    try {
      const message = [
        'SiliconScope TAP-02 §7 Equivalence Attestation',
        `Circuit: ${cert.target.canonicalName} (${cert.target.cpuAddress}#${cert.target.circuitId})`,
        `Network: OKX X Layer Mainnet (Chain ID ${cert.chainId})`,
        `Pinned Block: #${cert.pinnedBlock} (${cert.consensusMode})`,
        `Vectors Matched: ${cert.vectorsChecked}/${cert.vectorsChecked}`,
        `Commitment SHA-256: ${cert.commitmentSha256}`,
      ].join('\n');
      const msgHex = bytesToHex(new TextEncoder().encode(message), true);
      const signature = (await walletSession.provider.request({
        method: 'personal_sign',
        params: [msgHex, walletSession.address],
      })) as string;
      const signed: EquivalenceCertificate = {
        ...cert,
        attestation: {
          scheme: 'EIP-191-personal_sign',
          auditor: walletSession.address,
          walletName: walletSession.walletName,
          signedAtUtc: new Date().toISOString(),
          message,
          signature,
        },
      };
      setCert(signed);
      onVerified?.(signed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSigning(false);
    }
  };

  const handleDownload = () => {
    if (!cert) return;
    const blob = new Blob([JSON.stringify(cert, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tap02-proof-${cert.target.canonicalName.replace(/[^a-z0-9.-]/gi, '_')}-blk${cert.pinnedBlock}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleVerifyImportedFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      const parsed = JSON.parse(text) as unknown;
      const check = await verifyCertificateIntegrity(parsed);
      setImportVerifyResult({ valid: check.valid, reason: check.reason });
    } catch (err) {
      setImportVerifyResult({
        valid: false,
        reason: err instanceof Error ? err.message : 'Failed to parse JSON certificate.',
      });
    } finally {
      if (certUploadRef.current) certUploadRef.current.value = '';
    }
  };

  if (!bundle) {
    return <div className="alert alert-cobalt">{t.verifyNeedChain}</div>;
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '9px',
        paddingTop: expanded ? 0 : '10px',
        borderTop: expanded ? 'none' : '1px solid var(--border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="rack-label">{t.verifyTitle}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <div className="seg-control" role="radiogroup" aria-label="Equivalence vector count">
            {SAMPLE_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={sampleCount === n}
                className={`seg-btn ${sampleCount === n ? 'active' : ''}`}
                disabled={running}
                onClick={() => setSampleCount(n)}
              >
                {n}×
              </button>
            ))}
          </div>

          <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleRun()} disabled={running}>
            {running ? <Loader2 size={12} className="spin" /> : <ShieldCheck size={12} />}
            {running && progress ? `${t.verifyingBtn} ${progress.done}/${progress.total}` : t.verifyBtn}
          </button>

          {cert && cert.allMatched && expanded && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleSignAttestation()}
              disabled={signing}
              title={
                walletSession
                  ? `Sign SHA-256 proof with ${walletSession.walletName}`
                  : 'Connect wallet to cryptographically sign audit proof'
              }
            >
              {signing ? <Loader2 size={12} className="spin" /> : <PenTool size={12} />}
              {cert.attestation ? 'Re-Sign' : 'Sign Proof'}
            </button>
          )}

          {cert && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownload}>
              <Download size={12} /> {t.exportCert}
            </button>
          )}

          {expanded && (
            <>
              <input
                ref={certUploadRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => void handleVerifyImportedFile(e.target.files)}
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => certUploadRef.current?.click()}
                title="Upload any exported TAP-02 JSON proof to verify its SHA-256 integrity"
              >
                <FileCheck2 size={12} /> Verify JSON
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-fault">
          <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{error}</span>
        </div>
      )}

      {importVerifyResult && (
        <div className={`alert ${importVerifyResult.valid ? 'alert-ok' : 'alert-fault'}`}>
          {importVerifyResult.valid ? (
            <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          ) : (
            <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          )}
          <span>
            <strong>Imported Proof Check:</strong> {importVerifyResult.reason}
          </span>
        </div>
      )}

      {cert && (
        <div className={`alert ${cert.allMatched ? 'alert-ok' : 'alert-fault'}`}>
          {cert.allMatched ? (
            <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          ) : (
            <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          )}
          <div style={{ minWidth: 0 }}>
            <strong>
              {cert.allMatched
                ? `${t.verifyPass} (${cert.vectorsChecked}/${cert.vectorsChecked})`
                : t.verifyFail}
            </strong>
            <div className="mono" style={{ fontSize: '10.5px', marginTop: '2px', opacity: 0.92, wordBreak: 'break-all' }}>
              Block #{cert.pinnedBlock.toLocaleString()} · {cert.consensusMode} · SHA-256{' '}
              {cert.commitmentSha256.slice(0, 14)}...{cert.commitmentSha256.slice(-8)}
              {cert.attestation &&
                ` · Signed by ${cert.attestation.auditor.slice(0, 6)}...${cert.attestation.auditor.slice(-4)}`}
            </div>
          </div>
        </div>
      )}

      {expanded && cert && (
        <div className="table-well">
          <table className="data-table">
            <thead>
              <tr>
                <th>Vector</th>
                <th>Input Hex</th>
                <th>Local TAP-02</th>
                <th>X Layer Mainnet</th>
                <th>Match</th>
              </tr>
            </thead>
            <tbody>
              {cert.vectors.map((v) => (
                <tr key={v.index}>
                  <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{v.label}</td>
                  <td>{v.inputHex}</td>
                  <td>{v.localOutputHex}</td>
                  <td>{v.onchainOutputHex}</td>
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
      )}
    </div>
  );
};
