import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Globe,
  HardDriveUpload,
  Loader2,
  PackageCheck,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  fetchAndVerifyDewebFile,
  OnchainCircuitBundle,
  VerifiedDewebFile,
  XLAYER_CONFIG,
} from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface DewebInspectorProps {
  lang: Lang;
  bundle: OnchainCircuitBundle | null;
  customRpcUrl?: string;
  onQuickSwitchChip?: (cpuIndex: number, circuitId: number) => void;
}

type PreviewTab = 'preview' | 'source' | 'audit';

interface PackagedAsset {
  path: string;
  size: number;
  contentType: string;
  sha256: string;
  chunks24k: number;
}

const DEWEB_CHUNK_BYTES = 24_000;

const DEWEB_SHOWCASE = [
  {
    cpuIndex: 476,
    circuitId: 1,
    canonical: '1.2.476.tape',
    label: 'TapeGate #1',
    sub: 'index.html · Dashboard',
  },
  {
    cpuIndex: 2,
    circuitId: 1,
    canonical: '1.2.2.tape',
    label: 'Xehemoth #1',
    sub: 'index.html · Live Game',
  },
  {
    cpuIndex: 0,
    circuitId: 1,
    canonical: '1.2.0.tape',
    label: 'OnlyTestXLayer #1',
    sub: 'taperelay.json · Manifest',
  },
];

const SAMPLE_DEWEB_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>7.2.12.tape · SiliconScope Onchain 0x02 REF Proof Card</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 24px; background: #f8fafc; color: #0f172a; }
    .card { max-width: 520px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px; background: #fff; }
    .pill { display:inline-block; font:600 11px ui-monospace,monospace; padding:3px 8px; border-radius:999px; background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; }
  </style>
</head>
<body>
  <div class="card">
    <span class="pill">7.2.12.tape · OKX X LAYER (196) · BLOCK #77,682,482</span>
    <h2>Composable 0x02 REF Full Adder</h2>
    <p>7 local NANDs + 2x REF (1.2.0.tape) · 123 bytes · 8/8 mainnet eval() verified via TAP-02 &amp; TAP-10 SHA-256.</p>
  </div>
</body>
</html>`;

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return (
    '0x' +
    Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

function guessContentType(name: string, fallback?: string): string {
  if (fallback && fallback !== 'application/octet-stream') return fallback;
  const lower = name.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  return 'application/octet-stream';
}

export const DewebInspector: React.FC<DewebInspectorProps> = ({
  lang,
  bundle,
  customRpcUrl,
  onQuickSwitchChip,
}) => {
  const t = I18N[lang];
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [file, setFile] = useState<VerifiedDewebFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PreviewTab>('preview');
  const [copiedSrc, setCopiedSrc] = useState(false);
  const [packagedAssets, setPackagedAssets] = useState<PackagedAsset[]>([]);
  const [packaging, setPackaging] = useState(false);
  const reqSeqRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bundleRef = useRef<OnchainCircuitBundle | null>(bundle);
  bundleRef.current = bundle;

  const bundleKey = bundle
    ? `${bundle.cpuAddress}:${bundle.circuitId.toString()}:${bundle.dewebPaths.join(',')}`
    : null;

  const isRenderableHtml = useMemo(() => {
    if (!file || !file.sha256Match || file.textPreview === null) return false;
    const lowerPath = file.path.toLowerCase();
    const lowerCt = file.contentType.toLowerCase();
    return (
      lowerCt.includes('text/html') ||
      lowerCt.includes('image/svg+xml') ||
      lowerPath.endsWith('.html') ||
      lowerPath.endsWith('.htm') ||
      lowerPath.endsWith('.svg') ||
      /^\s*<!doctype\s+html/i.test(file.textPreview)
    );
  }, [file]);

  const handleInspectFile = useCallback(async (path: string) => {
    const cur = bundleRef.current;
    if (!cur?.containerAddress) return;
    const reqId = ++reqSeqRef.current;
    setSelectedPath(path);
    setLoading(true);
    setError(null);
    try {
      const verified = await fetchAndVerifyDewebFile(
        cur.containerAddress,
        path,
        undefined,
        customRpcUrl
      );
      if (reqId !== reqSeqRef.current) return;
      setFile(verified);
      const lowerPath = verified.path.toLowerCase();
      const lowerCt = verified.contentType.toLowerCase();
      const canPreview =
        verified.sha256Match &&
        verified.textPreview !== null &&
        (lowerCt.includes('text/html') ||
          lowerCt.includes('image/svg+xml') ||
          lowerPath.endsWith('.html') ||
          lowerPath.endsWith('.htm') ||
          lowerPath.endsWith('.svg') ||
          /^\s*<!doctype\s+html/i.test(verified.textPreview));
      setActiveTab(!verified.sha256Match ? 'audit' : canPreview ? 'preview' : 'source');
    } catch (err) {
      if (reqId !== reqSeqRef.current) return;
      setFile(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === reqSeqRef.current) setLoading(false);
    }
  }, [customRpcUrl]);

  useEffect(() => {
    reqSeqRef.current += 1;
    setSelectedPath(null);
    setFile(null);
    setError(null);
    setLoading(false);

    const cur = bundleRef.current;
    if (cur?.containerAddress && cur.dewebPaths.length > 0) {
      const preferred =
        cur.dewebPaths.find((p) => /^index\.html?$/i.test(p)) ?? cur.dewebPaths[0];
      void handleInspectFile(preferred);
    }
  }, [bundleKey, handleInspectFile]);

  const handleCopySource = async () => {
    if (!file?.textPreview) return;
    try {
      await navigator.clipboard.writeText(file.textPreview);
      setCopiedSrc(true);
      setTimeout(() => setCopiedSrc(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleDownloadVerified = () => {
    if (!file) return;
    const copy = new Uint8Array(file.bytes.byteLength);
    copy.set(file.bytes);
    const blob = new Blob([copy.buffer], { type: file.contentType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.path.split('/').pop() || 'deweb-file.bin';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePackageFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setPackaging(true);
    try {
      const items: PackagedAsset[] = [];
      for (const f of Array.from(fileList)) {
        const buf = new Uint8Array(await f.arrayBuffer());
        const hash = await sha256Hex(buf);
        items.push({
          path: f.name.replace(/^\/+/, ''),
          size: buf.byteLength,
          contentType: guessContentType(f.name, f.type),
          sha256: hash,
          chunks24k: Math.max(1, Math.ceil(buf.byteLength / DEWEB_CHUNK_BYTES)),
        });
      }
      setPackagedAssets(items);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setPackaging(false);
    }
  };

  const handleLoadSamplePackage = async () => {
    setPackaging(true);
    try {
      const htmlBytes = new TextEncoder().encode(SAMPLE_DEWEB_HTML);
      const relayJson = new TextEncoder().encode(
        JSON.stringify(
          {
            version: 1,
            account: bundle?.canonicalTapeName ?? '1.2.0.tape',
            generatedBy: 'SiliconScope TAP-10 Packager',
          },
          null,
          2
        )
      );
      setPackagedAssets([
        {
          path: 'index.html',
          size: htmlBytes.byteLength,
          contentType: 'text/html; charset=utf-8',
          sha256: await sha256Hex(htmlBytes),
          chunks24k: Math.max(1, Math.ceil(htmlBytes.byteLength / DEWEB_CHUNK_BYTES)),
        },
        {
          path: '.well-known/taperelay.json',
          size: relayJson.byteLength,
          contentType: 'application/json',
          sha256: await sha256Hex(relayJson),
          chunks24k: Math.max(1, Math.ceil(relayJson.byteLength / DEWEB_CHUNK_BYTES)),
        },
      ]);
    } finally {
      setPackaging(false);
    }
  };

  const handleExportManifest = () => {
    if (packagedAssets.length === 0) return;
    const manifest = {
      spec: 'TAP-10/DeWEB-Upload-Manifest',
      network: XLAYER_CONFIG.name,
      chainId: XLAYER_CONFIG.chainId,
      siteRegistry: XLAYER_CONFIG.contracts.siteRegistry,
      targetContainer: bundle?.containerAddress ?? null,
      chunkSizeBytes: DEWEB_CHUNK_BYTES,
      totalBytes: packagedAssets.reduce((s, a) => s + a.size, 0),
      totalChunks: packagedAssets.reduce((s, a) => s + a.chunks24k, 0),
      generatedAtUtc: new Date().toISOString(),
      files: packagedAssets,
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tap10-deweb-manifest.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const totalPackBytes = packagedAssets.reduce((s, a) => s + a.size, 0);
  const totalPackChunks = packagedAssets.reduce((s, a) => s + a.chunks24k, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Live X Layer DeWEB Container Switcher + SHA-256 Sandbox Verifier */}
      <section className="surface-card">
        <div className="surface-head">
          <h2 className="surface-title">
            <FileCode2 size={14} color="var(--signal-ref)" /> {t.dewebTitle}
          </h2>
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
            {bundle && (
              <span className="badge badge-cobalt">{bundle.canonicalTapeName}</span>
            )}
            <span className={`badge ${bundle?.isContainerOpened ? 'badge-ok' : 'badge-neutral'}`}>
              {bundle?.isContainerOpened ? 'ERC-6551 Open' : 'Unopened'}
            </span>
            {bundle?.isContainerLive && <span className="badge badge-copper">Domain Live</span>}
            <span className="badge badge-neutral">
              {bundle ? `${bundle.dewebPathCount} file(s)` : '0 file(s)'}
            </span>
          </div>
        </div>

        <div className="surface-body">
          {/* Quick-Switch Live Onchain DeWEB Showcase Containers */}
          {onQuickSwitchChip && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <div className="preset-rail">
                {DEWEB_SHOWCASE.map((item) => {
                  const isActive = bundle?.canonicalTapeName === item.canonical;
                  return (
                    <button
                      key={item.canonical}
                      type="button"
                      className={`preset-btn ${isActive ? 'active' : ''}`}
                      onClick={() => onQuickSwitchChip(item.cpuIndex, item.circuitId)}
                    >
                      <span>{item.label}</span>
                      <span className="preset-tag">{item.sub}</span>
                    </button>
                  );
                })}
              </div>
              {bundle?.containerAddress && (
                <a
                  href={`${XLAYER_CONFIG.explorerUrl}/address/${bundle.containerAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <span className="mono">
                    {bundle.containerAddress.slice(0, 8)}...{bundle.containerAddress.slice(-6)}
                  </span>
                  <ExternalLink size={11} />
                </a>
              )}
            </div>
          )}

          {!bundle || bundle.dewebPaths.length === 0 ? (
            <div className="alert alert-cobalt">
              <span>
                This circuit container currently stores 0 files on X Layer SiteRegistry. Choose{' '}
                <strong>TapeGate #1</strong>, <strong>Xehemoth #1</strong>, or{' '}
                <strong>OnlyTestXLayer #1</strong> above to inspect and preview live onchain DeWEB assets.
              </span>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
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
                        <Loader2 size={11} className="spin" />
                      ) : (
                        <ShieldCheck size={11} />
                      )}
                      <span className="mono">{p}</span>
                    </button>
                  ))}
                </div>

                {file && (
                  <div className="seg-control" role="tablist" aria-label="DeWEB inspection view">
                    {isRenderableHtml && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'preview'}
                        className={`seg-btn ${activeTab === 'preview' ? 'active' : ''}`}
                        onClick={() => setActiveTab('preview')}
                      >
                        <Eye size={11} /> Live Sandbox
                      </button>
                    )}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'source'}
                      className={`seg-btn ${activeTab === 'source' ? 'active' : ''}`}
                      onClick={() => setActiveTab('source')}
                    >
                      <Code2 size={11} /> Source
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'audit'}
                      className={`seg-btn ${activeTab === 'audit' ? 'active' : ''}`}
                      onClick={() => setActiveTab('audit')}
                    >
                      <ShieldCheck size={11} /> Hash Audit
                    </button>
                  </div>
                )}
              </div>

              {loading && !file && (
                <div className="alert alert-cobalt">
                  <Loader2 size={13} className="spin" style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>
                    Streaming onchain chunks for <strong className="mono">{selectedPath}</strong> under OKX + dRPC
                    dual-RPC consensus and computing browser SHA-256...
                  </span>
                </div>
              )}

              {error && (
                <div className="alert alert-fault">
                  <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>{error}</span>
                </div>
              )}

              {file && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div className={`alert ${file.sha256Match ? 'alert-ok' : 'alert-fault'}`} style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px', minWidth: 0 }}>
                      {file.sha256Match ? (
                        <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                      ) : (
                        <XCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <strong>
                          {file.sha256Match
                            ? `${t.dewebVerified} (${file.size.toLocaleString()} B · ${file.contentType})`
                            : 'SHA-256 mismatch detected!'}
                        </strong>
                        <div className="mono" style={{ fontSize: '10.5px', marginTop: '2px', wordBreak: 'break-all' }}>
                          SHA-256: {file.computedSha256} · Block #{file.pinnedBlock.toLocaleString()} · {file.consensusMode}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                      {file.textPreview !== null && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopySource()}>
                          <Copy size={11} /> {copiedSrc ? 'Copied' : 'Copy'}
                        </button>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadVerified}>
                        <Download size={11} /> Save File
                      </button>
                    </div>
                  </div>

                  {/* Tab 1: Isolated Sandboxed Live DeWEB Renderer (strictly gated on SHA-256 verification) */}
                  {activeTab === 'preview' && file.sha256Match && isRenderableHtml && file.textPreview !== null && (
                    <div className="deweb-sandbox-frame">
                      <div className="deweb-sandbox-chrome">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                          <Globe size={12} color="var(--signal-hi)" />
                          <span className="mono" style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ink-primary)' }}>
                            tape://{bundle.canonicalTapeName}/{file.path}
                          </span>
                        </div>
                        <span className="badge badge-ok">Isolated Sandbox · Zero Server</span>
                      </div>
                      <iframe
                        title={`DeWEB Sandbox Preview - ${bundle.canonicalTapeName}/${file.path}`}
                        sandbox="allow-scripts"
                        referrerPolicy="no-referrer"
                        srcDoc={
                          file.contentType.toLowerCase().includes('svg') || file.path.toLowerCase().endsWith('.svg')
                            ? `<!doctype html><html><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#f8fafc">${file.textPreview}</body></html>`
                            : file.textPreview
                        }
                        className="deweb-sandbox-iframe"
                      />
                    </div>
                  )}

                  {/* Tab 2: Verified Source Code */}
                  {(activeTab === 'source' || (!isRenderableHtml && activeTab === 'preview')) &&
                    (file.textPreview !== null ? (
                      <pre className="code-snippet-box" style={{ maxHeight: '380px', whiteSpace: 'pre-wrap' }}>
                        {file.textPreview}
                      </pre>
                    ) : (
                      <div className="alert alert-cobalt">
                        <span>
                          Binary asset or payload larger than 256 KB ({file.size.toLocaleString()} bytes). Use{' '}
                          <strong>Save File</strong> or inspect <strong>Hash Audit</strong>.
                        </span>
                      </div>
                    ))}

                  {/* Tab 3: Cryptographic Chunk & Storage Metadata Audit */}
                  {activeTab === 'audit' && (
                    <div className="table-well">
                      <table className="data-table">
                        <tbody>
                          <tr>
                            <td style={{ width: '210px', fontWeight: 600, color: 'var(--ink-primary)' }}>DeWEB Path</td>
                            <td>tape://{bundle.canonicalTapeName}/{file.path}</td>
                          </tr>
                          <tr>
                            <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>ERC-6551 Container</td>
                            <td>{bundle.containerAddress}</td>
                          </tr>
                          <tr>
                            <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Onchain SiteRegistry SHA-256</td>
                            <td style={{ wordBreak: 'break-all' }}>{file.onchainSha256}</td>
                          </tr>
                          <tr>
                            <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Local WebCrypto SHA-256</td>
                            <td style={{ wordBreak: 'break-all', color: file.sha256Match ? 'var(--signal-hi)' : 'var(--fault)', fontWeight: 600 }}>
                              {file.computedSha256}
                            </td>
                          </tr>
                          <tr>
                            <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Payload Size / Chunks</td>
                            <td>{file.size.toLocaleString()} bytes · {file.chunkCount} onchain chunk(s) · {file.contentType}</td>
                          </tr>
                          <tr>
                            <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Consensus & Pinned Block</td>
                            <td>Block #{file.pinnedBlock.toLocaleString()} · {file.consensusMode}</td>
                          </tr>
                          <tr>
                            <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Onchain Updated At</td>
                            <td>{file.updatedAt > 0 ? new Date(file.updatedAt * 1000).toISOString() : 'N/A'}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* TAP-10 DeWEB Asset Packager & 24 KB Chunk Planner */}
      <section className="surface-card">
        <div className="surface-head">
          <h2 className="surface-title">
            <PackageCheck size={14} color="var(--accent)" /> TAP-10 DeWEB Site Packager &amp; SHA-256 Chunk Planner
          </h2>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handlePackageFiles(e.target.files)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={packaging}
            >
              <HardDriveUpload size={12} /> Select Local Files
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleLoadSamplePackage()}
              disabled={packaging}
            >
              Load Sample Site
            </button>
            {packagedAssets.length > 0 && (
              <button type="button" className="btn btn-primary btn-sm" onClick={handleExportManifest}>
                <Download size={12} /> Export TAP-10 Manifest
              </button>
            )}
          </div>
        </div>

        <div className="surface-body">
          {packagedAssets.length === 0 ? (
            <div style={{ fontSize: '11.5px', color: 'var(--ink-tertiary)', lineHeight: 1.5 }}>
              Prepare static web assets (<span className="mono">index.html</span>, JS, CSS, SVG, JSON) for X Layer{' '}
              <span className="mono">SiteRegistry</span> upload. Computes exact browser WebCrypto{' '}
              <span className="mono">SHA-256</span> digests and 24 KB chunk budgets locally with zero server uploads.
            </div>
          ) : (
            <>
              <div className="stat-strip-4">
                <div className="stat-cell">
                  <span className="stat-k">Files Staged</span>
                  <span className="stat-v tabular">{packagedAssets.length}</span>
                </div>
                <div className="stat-cell">
                  <span className="stat-k">Total Size</span>
                  <span className="stat-v tabular">{(totalPackBytes / 1024).toFixed(1)} KB</span>
                </div>
                <div className="stat-cell">
                  <span className="stat-k">24 KB Chunks</span>
                  <span className="stat-v tabular">{totalPackChunks}</span>
                </div>
                <div className="stat-cell">
                  <span className="stat-k">TAP-10 Status</span>
                  <span className="stat-v" style={{ color: 'var(--signal-hi)', fontSize: '12.5px' }}>READY</span>
                </div>
              </div>

              <div className="table-well">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Path</th>
                      <th>Content-Type</th>
                      <th>Bytes</th>
                      <th>Chunks</th>
                      <th>SHA-256 Digest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {packagedAssets.map((a, idx) => (
                      <tr key={`${a.path}-${idx}`}>
                        <td style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{a.path}</td>
                        <td>{a.contentType}</td>
                        <td className="tabular">{a.size.toLocaleString()}</td>
                        <td className="tabular">{a.chunks24k}</td>
                        <td style={{ color: 'var(--signal-hi)' }}>
                          {a.sha256.slice(0, 18)}...{a.sha256.slice(-10)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
