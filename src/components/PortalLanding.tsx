import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Cpu,
  Moon,
  Play,
  Sun,
} from 'lucide-react';
import { isValidEvmAddress, parseTapeTargetDetailed } from '../engine/xlayerRpc';
import { I18N, Lang } from '../i18n';

interface PortalLandingProps {
  lang: Lang;
  theme: 'light' | 'dark';
  liveFeeOkb: string | null;
  cpuCount: number | null;
  onSetLang: (l: Lang) => void;
  onToggleTheme: () => void;
  onOpenGuide: () => void;
  onOpenSpec: () => void;
  onEnterWorkspace: () => void;
  onInspectQuery: (rawQuery: string) => void;
  onAuditContract: (cpuAddress: string, circuitId: number) => void;
  onOpenCompiler: () => void;
  onStartAutoDemo: () => void;
}

type PortalTab = 'inspect' | 'audit' | 'tapeout';

export const PortalLanding: React.FC<PortalLandingProps> = ({
  lang,
  theme,
  liveFeeOkb,
  cpuCount,
  onSetLang,
  onToggleTheme,
  onOpenGuide,
  onOpenSpec,
  onEnterWorkspace,
  onInspectQuery,
  onAuditContract,
  onOpenCompiler,
  onStartAutoDemo,
}) => {
  const t = I18N[lang];
  const [tab, setTab] = useState<PortalTab>('inspect');
  const [tapeQuery, setTapeQuery] = useState('1.2.0.tape');
  const [contractAddr, setContractAddr] = useState('0x839bdd6fa7a66416a609a735e11de5411b98574e');
  const [circuitId, setCircuitId] = useState('1');
  const [formErr, setFormErr] = useState<string | null>(null);

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    const trimmed = tapeQuery.trim();
    if (!trimmed) {
      onEnterWorkspace();
      return;
    }
    const parsed = parseTapeTargetDetailed(trimmed);
    if (!parsed.ok) {
      setFormErr(parsed.error);
      return;
    }
    onInspectQuery(trimmed);
  };

  const handleAuditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    const clean = contractAddr.trim();
    const cid = Number.parseInt(circuitId.trim(), 10);
    if (!isValidEvmAddress(clean) || !Number.isInteger(cid) || cid < 1) {
      setFormErr(
        lang === 'zh'
          ? '请输入有效的 42 位 0x 处理器合约地址与正整数电路编号。'
          : 'Enter a valid 42-char 0x processor address and positive integer Circuit ID.'
      );
      return;
    }
    onAuditContract(clean, cid);
  };

  return (
    <div className="portal-shell">
      {/* Left Half: Crisp White Architectural Entry Column */}
      <section className="portal-left" aria-label="SiliconScope Entry Gateway">
        <div className="portal-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <button type="button" className="portal-doc-pill" onClick={onOpenSpec}>
              <BookOpen size={12} />
              <span>{t.portalDocBtn}</span>
              <span className="portal-doc-tag">DOC</span>
              <ArrowUpRight size={11} />
            </button>
            <button type="button" className="portal-doc-pill" onClick={onOpenGuide}>
              <BookOpen size={12} />
              <span>{t.headerGuide}</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div className="lang-segmented" role="group" aria-label="Language switch">
              <button
                type="button"
                className={`lang-opt ${lang === 'zh' ? 'active' : ''}`}
                onClick={() => onSetLang('zh')}
              >
                中文
              </button>
              <button
                type="button"
                className={`lang-opt ${lang === 'en' ? 'active' : ''}`}
                onClick={() => onSetLang('en')}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              className="header-chip-btn"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              title={theme === 'light' ? t.themeToDark : t.themeToLight}
            >
              {theme === 'light' ? <Moon size={12} /> : <Sun size={12} />}
            </button>
          </div>
        </div>

        <div className="portal-form-column">
          <div>
            <div className="portal-brand-row">
              <span className="portal-mark" aria-hidden="true">
                <Cpu size={17} />
              </span>
              <span className="portal-brand-text">SiliconScope</span>
            </div>
            <div className="portal-brand-sub">{t.brandTagline}</div>
          </div>

          <div>
            <h1 className="portal-headline">
              {t.portalHeadline1}
              <br />
              {t.portalHeadline2}
            </h1>
            <p className="portal-lead">{t.portalLead}</p>
          </div>

          {/* 3 Functional Entry Tabs */}
          <div className="portal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'inspect'}
              className={`portal-tab ${tab === 'inspect' ? 'active' : ''}`}
              onClick={() => {
                setFormErr(null);
                setTab('inspect');
              }}
            >
              {t.portalTabInspect}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'audit'}
              className={`portal-tab ${tab === 'audit' ? 'active' : ''}`}
              onClick={() => {
                setFormErr(null);
                setTab('audit');
              }}
            >
              {t.portalTabAudit}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tapeout'}
              className={`portal-tab ${tab === 'tapeout' ? 'active' : ''}`}
              onClick={() => {
                setFormErr(null);
                setTab('tapeout');
              }}
            >
              {t.portalTabTapeout}
            </button>
          </div>

          {tab === 'inspect' && (
            <form className="portal-panel" onSubmit={handleInspectSubmit}>
              <div className="field-group">
                <label className="field-label" htmlFor="portal-tape-id">
                  {t.portalFieldTarget}
                </label>
                <input
                  id="portal-tape-id"
                  className="text-input"
                  style={{ height: '32px' }}
                  value={tapeQuery}
                  onChange={(e) => setTapeQuery(e.target.value)}
                  placeholder="1.2.0.tape"
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="portal-quorum-info">
                  {t.portalFieldQuorum}
                </label>
                <input
                  id="portal-quorum-info"
                  className="text-input"
                  style={{ height: '32px', background: 'var(--bg-canvas)', color: 'var(--ink-secondary)' }}
                  value={t.portalQuorumVal}
                  readOnly
                />
              </div>
              {formErr && <div className="alert alert-fault">{formErr}</div>}
              <button type="submit" className="btn btn-primary btn-full" style={{ height: '34px', marginTop: '2px' }}>
                <ArrowRight size={13} /> {t.portalEnterBtn}
              </button>
            </form>
          )}

          {tab === 'audit' && (
            <form className="portal-panel" onSubmit={handleAuditSubmit}>
              <div className="field-group">
                <label className="field-label" htmlFor="portal-cpu-addr">
                  {t.portalFieldContract}
                </label>
                <input
                  id="portal-cpu-addr"
                  className="text-input"
                  style={{ height: '32px' }}
                  value={contractAddr}
                  onChange={(e) => setContractAddr(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="portal-cid">
                  {t.portalFieldCircuitId}
                </label>
                <input
                  id="portal-cid"
                  type="number"
                  min={1}
                  className="text-input"
                  style={{ height: '32px' }}
                  value={circuitId}
                  onChange={(e) => setCircuitId(e.target.value)}
                />
              </div>
              {formErr && <div className="alert alert-fault">{formErr}</div>}
              <button type="submit" className="btn btn-primary btn-full" style={{ height: '34px', marginTop: '2px' }}>
                <ArrowRight size={13} /> {t.portalAuditBtn}
              </button>
            </form>
          )}

          {tab === 'tapeout' && (
            <div className="portal-panel">
              <div className="field-group">
                <span className="field-label">{t.compTargetCpu}</span>
                <input
                  className="text-input"
                  style={{ height: '32px', background: 'var(--bg-canvas)', color: 'var(--ink-secondary)' }}
                  value="OKX X Layer Mainnet (Chain ID 196)"
                  readOnly
                />
              </div>
              <div className="field-group">
                <span className="field-label">{t.kpiFee}</span>
                <input
                  className="text-input"
                  style={{ height: '32px', background: 'var(--bg-canvas)', color: 'var(--ink-secondary)' }}
                  value={`TAPEOUT_FEE = ${liveFeeOkb ?? '0.0013'} OKB (${cpuCount ?? 478} CPUs)`}
                  readOnly
                />
              </div>
              <button
                type="button"
                className="btn btn-primary btn-full"
                style={{ height: '34px', marginTop: '2px' }}
                onClick={onOpenCompiler}
              >
                <ArrowRight size={13} /> {t.portalTapeoutBtn}
              </button>
            </div>
          )}

          <div className="portal-divider">{t.portalDivider}</div>

          <button type="button" className="portal-sandbox-btn" onClick={onEnterWorkspace}>
            <Play size={12} /> {t.portalSandboxBtn}
          </button>

          <p className="portal-note">{t.portalNote}</p>

          <button type="button" className="portal-text-link" onClick={onStartAutoDemo}>
            {t.portalAutoDemoLink}
          </button>

          <button type="button" className="portal-spec-bar" onClick={onOpenSpec}>
            {t.portalSpecBtn}
          </button>
        </div>

        <div className="portal-foot-meta">{t.portalFootMeta}</div>
      </section>

      {/* Right Half: Pale Lithography Drafting Grid + Cleanroom Wafer Prober Showcase */}
      <section className="portal-right" aria-label="Industrial Wafer Prober Overview">
        <div className="portal-showcase">
          <div className="portal-kicker-row">
            <span>{t.portalKicker1}</span>
            <span className="portal-kicker-sep" aria-hidden="true" />
            <span>{t.portalKicker2}</span>
            <span className="portal-kicker-sep" aria-hidden="true" />
            <span>{t.portalKicker3}</span>
          </div>

          <div className="portal-visual-frame">
            <img
              src="/art/chip-xor.jpg"
              alt="Cleanroom semiconductor wafer probe test station with logic analyzer PASS readout"
            />
          </div>

          <div>
            <h2 className="portal-caption-title">{t.portalRightTitle}</h2>
            <p className="portal-caption-sub">{t.portalRightSub}</p>
          </div>

          <div className="portal-flow-strip">
            {t.portalFlow.map((step, i) => (
              <React.Fragment key={step}>
                <span>{step}</span>
                {i < t.portalFlow.length - 1 && (
                  <span className="portal-flow-arrow" aria-hidden="true">
                    -&gt;
                  </span>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
