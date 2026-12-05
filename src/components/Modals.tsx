import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  Loader2,
  LogOut,
  Play,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { XLAYER_CONFIG } from '../engine/xlayerRpc';
import {
  DetectedWallet,
  Eip1193Provider,
  FALLBACK_ICONS,
  getAvailableWallets,
  initWalletDiscovery,
  isUserRejectedError,
  requestWithTimeout,
} from '../engine/walletProvider';
import { Lang } from '../i18n';

export interface ConnectedSession {
  walletId?: string;
  walletName: string;
  walletIcon: string;
  address: string;
  chainHex: string;
  provider?: Eip1193Provider;
}

interface XLayerWalletModalProps {
  lang: Lang;
  session: ConnectedSession | null;
  onSessionChange: (next: ConnectedSession | null) => void;
  onClose: () => void;
}

export const XLayerWalletModal: React.FC<XLayerWalletModalProps> = ({
  lang,
  session,
  onSessionChange,
  onClose,
}) => {
  const [wallets, setWallets] = useState<DetectedWallet[]>([]);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const attemptSeqRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    initWalletDiscovery();
    const refresh = () => {
      const list = getAvailableWallets();
      const nonBinance = list.filter((w) => !w.isBinance);
      setWallets(nonBinance.length > 0 ? nonBinance : list);
    };
    refresh();
    const timer = window.setTimeout(refresh, 160);
    return () => window.clearTimeout(timer);
  }, []);

  const handleConnectWallet = async (target: DetectedWallet) => {
    const seq = ++attemptSeqRef.current;
    setWalletErr(null);
    setConnectingId(target.id);
    try {
      const accounts = (await requestWithTimeout(
        target.provider.request({ method: 'eth_requestAccounts' }),
        20000,
        lang === 'zh'
          ? `${target.name} 未响应，请检查右上角插件弹窗是否被折叠。`
          : `${target.name} did not respond. Please check your browser extension popup.`
      )) as string[];
      if (seq !== attemptSeqRef.current) return;
      const addr = accounts[0];
      if (!addr) throw new Error(lang === 'zh' ? '未获取到账户地址' : 'No account returned');

      let chain = (await target.provider.request({ method: 'eth_chainId' })) as string;
      if (chain?.toLowerCase() !== XLAYER_CONFIG.chainIdHex) {
        try {
          await target.provider.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: XLAYER_CONFIG.chainIdHex }],
          });
          chain = XLAYER_CONFIG.chainIdHex;
        } catch (switchErr) {
          if (!isUserRejectedError(switchErr)) {
            try {
              await target.provider.request({
                method: 'wallet_addEthereumChain',
                params: [
                  {
                    chainId: XLAYER_CONFIG.chainIdHex,
                    chainName: XLAYER_CONFIG.name,
                    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
                    rpcUrls: ['https://rpc.xlayer.tech'],
                    blockExplorerUrls: [XLAYER_CONFIG.explorerUrl],
                  },
                ],
              });
              chain = XLAYER_CONFIG.chainIdHex;
            } catch {
              // Keep connected even if user declined network switch
            }
          }
        }
      }

      if (seq !== attemptSeqRef.current) return;
      onSessionChange({
        walletId: target.id,
        walletName: target.name,
        walletIcon: target.icon ?? FALLBACK_ICONS.generic,
        address: addr,
        chainHex: chain,
        provider: target.provider,
      });
      // Auto-close smoothly after fresh connection so user returns straight to workbench
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 480);
    } catch (err) {
      if (seq !== attemptSeqRef.current) return;
      setWalletErr(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === attemptSeqRef.current) {
        setConnectingId(null);
      }
    }
  };

  const handleCopyAddress = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(session.address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1500);
    } catch {
      // ignore
    }
  };

  const onXLayer = session?.chainHex?.toLowerCase() === XLAYER_CONFIG.chainIdHex;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Wallet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog wallet-modal-clean">
        <div className="modal-head">
          <div>
            <h2 className="modal-title">
              {session
                ? lang === 'zh'
                  ? '已连接账户'
                  : 'Connected Account'
                : lang === 'zh'
                ? '连接钱包'
                : 'Connect a Wallet'}
            </h2>
            <div className="wallet-modal-sub">OKX X Layer Mainnet</div>
          </div>
          <button type="button" className="modal-close-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: '14px 16px 16px', gap: '12px' }}>
          {session ? (
            <div className="connected-account-card">
              <div className="connected-account-top">
                <img src={session.walletIcon} alt={session.walletName} className="wallet-brand-logo" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="connected-addr mono">
                    {session.address.slice(0, 8)}...{session.address.slice(-6)}
                  </div>
                  <div className="connected-net">
                    <span className="live-dot" style={{ color: onXLayer ? 'var(--signal-hi)' : 'var(--copper)' }} />
                    <span>
                      {session.walletName} · {onXLayer ? 'X Layer Mainnet' : `Chain ${session.chainHex}`}
                    </span>
                  </div>
                </div>
                <CheckCircle2 size={16} color="var(--signal-hi)" />
              </div>

              <div className="connected-actions-row">
                <button type="button" className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={() => void handleCopyAddress()}>
                  {copiedAddr ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedAddr ? (lang === 'zh' ? '已复制' : 'Copied') : lang === 'zh' ? '复制地址' : 'Copy Address'}</span>
                </button>
                <a
                  href={`${XLAYER_CONFIG.explorerUrl}/address/${session.address}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1, textDecoration: 'none' }}
                >
                  <span>OKLink</span>
                  <ExternalLink size={11} />
                </a>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onSessionChange(null)}
                  title={lang === 'zh' ? '断开连接' : 'Disconnect'}
                >
                  <LogOut size={12} />
                </button>
              </div>
            </div>
          ) : wallets.length > 0 ? (
            <div className="wallet-list-clean">
              {wallets.map((w) => {
                const isBusy = connectingId === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    className={`wallet-row-btn ${w.isOkx ? 'recommended' : ''}`}
                    disabled={connectingId !== null && !isBusy}
                    onClick={() => void handleConnectWallet(w)}
                  >
                    <img
                      src={w.icon ?? FALLBACK_ICONS.generic}
                      alt={w.name}
                      className="wallet-brand-logo"
                    />
                    <span className="wallet-row-name">{w.name}</span>
                    {isBusy ? (
                      <span className="wallet-row-tag active">
                        <Loader2 size={11} className="spin" />
                        {lang === 'zh' ? '请求授权中' : 'Connecting'}
                      </span>
                    ) : w.isOkx ? (
                      <span className="wallet-row-tag active">
                        {lang === 'zh' ? '推荐' : 'Recommended'}
                      </span>
                    ) : (
                      <span className="wallet-row-tag">
                        {lang === 'zh' ? '已安装' : 'Installed'}
                      </span>
                    )}
                    <ChevronRight size={14} color="var(--ink-muted)" />
                  </button>
                );
              })}

              {connectingId !== null && (
                <button
                  type="button"
                  className="wallet-cancel-link"
                  onClick={() => {
                    attemptSeqRef.current += 1;
                    setConnectingId(null);
                  }}
                >
                  {lang === 'zh' ? '取消等待并重选钱包' : 'Cancel & choose another wallet'}
                </button>
              )}
            </div>
          ) : (
            <div className="wallet-list-clean">
              <div style={{ fontSize: '11.5px', color: 'var(--ink-tertiary)', lineHeight: 1.45, marginBottom: '2px' }}>
                {lang === 'zh'
                  ? '当前浏览器尚未安装钱包扩展。浏览与验证芯片免钱包可用；如需在 X Layer 流片上链，可一键安装：'
                  : 'No browser wallet extension detected yet. Browsing & verifying need no wallet; install one below to deploy on X Layer:'}
              </div>
              {[
                {
                  name: 'OKX Wallet',
                  href: 'https://www.okx.com/web3',
                  icon: FALLBACK_ICONS.okx,
                  recommended: true,
                },
                {
                  name: 'MetaMask',
                  href: 'https://metamask.io/download/',
                  icon: FALLBACK_ICONS.metamask,
                  recommended: false,
                },
                {
                  name: 'Rabby Wallet',
                  href: 'https://rabby.io/',
                  icon: FALLBACK_ICONS.rabby,
                  recommended: false,
                },
              ].map((item) => (
                <a
                  key={item.name}
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className={`wallet-row-btn ${item.recommended ? 'recommended' : ''}`}
                  style={{ textDecoration: 'none' }}
                >
                  <img src={item.icon} alt={item.name} className="wallet-brand-logo" />
                  <span className="wallet-row-name">{item.name}</span>
                  <span className={`wallet-row-tag ${item.recommended ? 'active' : ''}`}>
                    {item.recommended
                      ? lang === 'zh'
                        ? '推荐安装'
                        : 'Recommended'
                      : lang === 'zh'
                      ? '官网获取'
                      : 'Install'}
                  </span>
                  <ExternalLink size={13} color="var(--ink-muted)" />
                </a>
              ))}
            </div>
          )}

          {walletErr && (
            <div className="alert alert-fault">
              <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>{walletErr}</span>
            </div>
          )}

          <div className="wallet-foot-caption">
            {lang === 'zh'
              ? '浏览晶圆、真值表推演与主网一致性核验无需连接钱包；仅在广播新芯片上链时发起签名。'
              : 'Browsing chips and running mainnet proofs require no wallet. Signing is only requested when deploying new silicon.'}
          </div>
        </div>
      </div>
    </div>
  );
};

export type ManualJumpTarget = 'bench' | 'proof' | 'compiler' | 'directory';

interface QuickGuideModalProps {
  lang: Lang;
  cpuCount?: number;
  onClose: () => void;
  onStartDemo: () => void;
  onNavigateModule?: (target: ManualJumpTarget) => void;
}

export const QuickGuideModal: React.FC<QuickGuideModalProps> = ({
  lang,
  cpuCount,
  onClose,
  onStartDemo,
  onNavigateModule,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const liveCpus = cpuCount && cpuCount > 0 ? cpuCount : 485;
  const cards: Array<{
    keyNum: string;
    icon: React.ReactNode;
    title: string;
    desc: string;
    cta: string;
    target: ManualJumpTarget;
  }> =
    lang === 'zh'
      ? [
          {
            keyNum: '1',
            icon: <Cpu size={14} />,
            title: '晶圆门级总控',
            desc: '点选左侧 4 块真实链上芯片，直接点电路引脚或真值表行看信号流转；点蓝色子模块可下钻内部结构。',
            cta: '去试拨引脚',
            target: 'bench',
          },
          {
            keyNum: '2',
            icon: <ShieldCheck size={14} />,
            title: '主网等价复算',
            desc: '在同一锁定区块高度比对本地网表求值与 X Layer 主网合约返回值，一键导出可核查的审计报告。',
            cta: '去主网核验',
            target: 'proof',
          },
          {
            keyNum: '3',
            icon: <Code2 size={14} />,
            title: 'SiliconHDL 综合',
            desc: '选用全加器、计数器或多签模板，实时生成门级蓝图与完备真值表，完成流片预检并部署上链。',
            cta: '去编写芯片',
            target: 'compiler',
          },
          {
            keyNum: '4-5',
            icon: <Database size={14} />,
            title: '链上容器与处理器目录',
            desc: `对芯片绑定的链上文件做 SHA-256 校验与沙箱预览，或检索 X Layer 主网全部 ${liveCpus} 台已登记处理器。`,
            cta: `浏览 ${liveCpus} 台 CPU`,
            target: 'directory',
          },
        ]
      : [
          {
            keyNum: '1',
            icon: <Cpu size={14} />,
            title: 'Wafer & Logic Bench',
            desc: 'Select any live X Layer die, click input pins or Truth Table rows to drive signals, and click cyan blocks to inspect subcircuits.',
            cta: 'Open Logic Bench',
            target: 'bench',
          },
          {
            keyNum: '2',
            icon: <ShieldCheck size={14} />,
            title: 'Mainnet Equivalence',
            desc: 'Verify local netlist evaluation against live X Layer contract outputs on a pinned block and sign or export JSON audit certificates.',
            cta: 'Run Mainnet Proof',
            target: 'proof',
          },
          {
            keyNum: '3',
            icon: <Code2 size={14} />,
            title: 'SiliconHDL Studio',
            desc: 'Compose circuits with 0x02 REF onchain IP, Full Adder, Counter, or Multisig presets and preflight deployments on X Layer.',
            cta: 'Synthesize Chip',
            target: 'compiler',
          },
          {
            keyNum: '4-5',
            icon: <Database size={14} />,
            title: `DeWEB & ${liveCpus} CPU Index`,
            desc: `Verify & preview live DeWEB HTML apps in a sandbox, package assets, or paginate all ${liveCpus} deployed processors on X Layer.`,
            cta: `Browse ${liveCpus} CPUs`,
            target: 'directory',
          },
        ];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="SiliconScope Manual"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" style={{ maxWidth: '620px' }}>
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={15} color="var(--accent)" />
            <h2 className="modal-title">
              {lang === 'zh' ? '快速上手指南' : 'Quick-Start Guide'}
            </h2>
          </div>
          <button type="button" className="modal-close-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: '12px' }}>
          <div className="manual-pipeline-bar">
            <div className="manual-pipe-step">
              <span className="manual-pipe-num">01</span>
              <span>{lang === 'zh' ? '双节点同块读取网表' : 'Dual-Node Netlist Read'}</span>
            </div>
            <ArrowRight size={12} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            <div className="manual-pipe-step">
              <span className="manual-pipe-num">02</span>
              <span>{lang === 'zh' ? '本地门级电路实时推演' : 'Live Gate Simulation'}</span>
            </div>
            <ArrowRight size={12} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            <div className="manual-pipe-step">
              <span className="manual-pipe-num">03</span>
              <span>{lang === 'zh' ? 'X Layer 主网逐位核验' : 'Mainnet Bit-Exact Proof'}</span>
            </div>
          </div>

          <div className="manual-bento-grid">
            {cards.map((c) => (
              <div key={c.keyNum} className="manual-bento-card">
                <div className="manual-card-top">
                  <span className="manual-card-icon">{c.icon}</span>
                  <span className="manual-card-title">{c.title}</span>
                  <span className="mod-key" style={{ marginLeft: 'auto' }}>
                    {c.keyNum}
                  </span>
                </div>
                <p className="manual-card-desc">{c.desc}</p>
                {onNavigateModule && (
                  <button
                    type="button"
                    className="manual-jump-btn"
                    onClick={() => {
                      onNavigateModule(c.target);
                      onClose();
                    }}
                  >
                    <span>{c.cta}</span>
                    <ArrowRight size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="manual-footer-row">
            <span className="manual-shortcut-hint">
              {lang === 'zh'
                ? '快捷键：键盘数字键 1-6 秒切模块 · 电路画布支持按住拖拽与 Ctrl+滚轮缩放'
                : 'Shortcuts: Keys 1-6 switch modules · Drag canvas to pan, Ctrl+Scroll to zoom'}
            </span>

            <div style={{ display: 'flex', gap: '7px', flexShrink: 0 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                {lang === 'zh' ? '关闭' : 'Close'}
              </button>
              <button
                type="button"
                className="btn-autotest"
                onClick={() => {
                  onClose();
                  onStartDemo();
                }}
              >
                <Play size={11} fill="currentColor" />
                <span>{lang === 'zh' ? '运行 8 秒自动实测' : 'Run 8s Auto-Test'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
