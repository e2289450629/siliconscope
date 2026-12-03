import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Code2,
  Cpu,
  Database,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { isValidEvmAddress, XLAYER_CONFIG } from '../engine/xlayerRpc';
import {
  DetectedWallet,
  getAvailableWallets,
  initWalletDiscovery,
  requestWithTimeout,
} from '../engine/walletProvider';
import { Lang } from '../i18n';

interface XLayerWalletModalProps {
  lang: Lang;
  pinnedBlock: number | null;
  onClose: () => void;
  onInspectAddress: (cpuAddress: string, circuitId: number) => void;
}

export const XLayerWalletModal: React.FC<XLayerWalletModalProps> = ({
  lang,
  pinnedBlock,
  onClose,
  onInspectAddress,
}) => {
  const [wallets, setWallets] = useState<DetectedWallet[]>([]);
  const [activeWallet, setActiveWallet] = useState<DetectedWallet | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [chainHex, setChainHex] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [walletMsg, setWalletMsg] = useState<string | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);
  const attemptSeqRef = useRef(0);

  const [cpuAddr, setCpuAddr] = useState('0x839bdd6fa7a66416a609a735e11de5411b98574e');
  const [circuitId, setCircuitId] = useState('1');

  useEffect(() => {
    initWalletDiscovery();
    const refresh = () => {
      const list = getAvailableWallets();
      // Hide region-blocked Binance Wallet when OKX / MetaMask / other wallets are present
      const nonBinance = list.filter((w) => !w.isBinance);
      setWallets(nonBinance.length > 0 ? nonBinance : list);
    };
    refresh();
    const timer = window.setTimeout(refresh, 150);
    return () => window.clearTimeout(timer);
  }, []);

  const handleConnectWallet = async (target: DetectedWallet) => {
    const seq = ++attemptSeqRef.current;
    setWalletErr(null);
    setWalletMsg(null);
    setConnectingId(target.id);
    try {
      const accounts = (await requestWithTimeout(
        target.provider.request({ method: 'eth_requestAccounts' }),
        20000,
        lang === 'zh'
          ? `${target.name} 未响应。请检查浏览器右上角插件弹窗是否被折叠或拦截，也可换选其他钱包。`
          : `${target.name} did not respond. Check if its extension popup is minimized or choose another wallet.`
      )) as string[];
      if (seq !== attemptSeqRef.current) return;
      const chain = (await target.provider.request({ method: 'eth_chainId' })) as string;
      if (seq !== attemptSeqRef.current) return;
      setActiveWallet(target);
      setAccount(accounts[0] ?? null);
      setChainHex(chain);
      setWalletMsg(
        chain?.toLowerCase() === XLAYER_CONFIG.chainIdHex
          ? lang === 'zh'
            ? `已通过 ${target.name} 连接 OKX X Layer 主网 (Chain ID 196)。`
            : `Connected to OKX X Layer Mainnet (Chain ID 196) via ${target.name}.`
          : lang === 'zh'
          ? `已连接 ${target.name}（当前链 ${chain}），点击右侧按钮可切换至 X Layer (196)。`
          : `Connected ${target.name} on ${chain}. Click Switch to X Layer (196).`
      );
    } catch (err) {
      if (seq !== attemptSeqRef.current) return;
      setWalletErr(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === attemptSeqRef.current) {
        setConnectingId(null);
      }
    }
  };

  const handleCancelConnecting = () => {
    attemptSeqRef.current += 1;
    setConnectingId(null);
  };

  const handleSwitchXLayer = async () => {
    const provider = activeWallet?.provider ?? wallets[0]?.provider;
    if (!provider) return;
    setWalletErr(null);
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: XLAYER_CONFIG.chainIdHex }],
      });
      setChainHex(XLAYER_CONFIG.chainIdHex);
      setWalletMsg(
        lang === 'zh'
          ? '已切换至 OKX X Layer 主网 (Chain ID 196)。'
          : 'Switched to OKX X Layer Mainnet (Chain ID 196).'
      );
    } catch {
      try {
        await provider.request({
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
        setChainHex(XLAYER_CONFIG.chainIdHex);
      } catch (err) {
        setWalletErr(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleQuickInspect = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAddr = cpuAddr.trim();
    const idNum = Number.parseInt(circuitId.trim(), 10);
    if (!isValidEvmAddress(cleanAddr) || !Number.isInteger(idNum) || idNum < 1) {
      setWalletErr(
        lang === 'zh'
          ? '请输入有效的 42 位 0x 处理器合约地址与正整数 Circuit ID。'
          : 'Enter a valid 42-char 0x processor address and positive integer Circuit ID.'
      );
      return;
    }
    onInspectAddress(cleanAddr, idNum);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="X Layer TapeOut Console">
      <div className="modal-dialog">
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={15} color="var(--accent)" />
            <h2 className="modal-title">
              {lang === 'zh' ? 'X Layer 主网钱包与合约直连台' : 'X Layer Wallet & Contract Console'}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span className="badge badge-ok">OKX X Layer (Chain 196)</span>
            <span className="badge badge-cobalt">EIP-6963 Multi-Wallet</span>
            {pinnedBlock && (
              <span className="badge badge-neutral">Block #{pinnedBlock.toLocaleString()}</span>
            )}
          </div>

          {/* Explicit Multi-Wallet Buttons (OKX Wallet #1, never hijacked by Binance Wallet!) */}
          <div className="field-group">
            <span className="field-label">
              {lang === 'zh' ? '选择浏览器钱包连接（优先直连 OKX Wallet）' : 'Select Browser Wallet (OKX Wallet Prioritized)'}
            </span>
            {wallets.length > 0 ? (
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', alignItems: 'center' }}>
                {wallets.map((w, idx) => {
                  const isBusy = connectingId === w.id;
                  const isConnectedThis = activeWallet?.id === w.id && !!account;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className={`btn btn-sm ${w.isOkx || idx === 0 ? 'btn-primary' : 'btn-secondary'}`}
                      disabled={connectingId !== null}
                      onClick={() => void handleConnectWallet(w)}
                    >
                      {isBusy ? <Loader2 size={12} className="spin" /> : <Wallet size={12} />}
                      <span>
                        {isConnectedThis && account
                          ? `${w.name}: ${account.slice(0, 6)}...${account.slice(-4)}`
                          : w.isOkx
                          ? lang === 'zh'
                            ? `连接 ${w.name} (推荐)`
                            : `Connect ${w.name}`
                          : lang === 'zh'
                          ? `连接 ${w.name}`
                          : `Connect ${w.name}`}
                      </span>
                    </button>
                  );
                })}

                {connectingId !== null && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleCancelConnecting}>
                    {lang === 'zh' ? '取消等待' : 'Cancel'}
                  </button>
                )}

                {account && chainHex?.toLowerCase() !== XLAYER_CONFIG.chainIdHex && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSwitchXLayer()}>
                    {lang === 'zh' ? '切到 X Layer (196)' : 'Switch to X Layer (196)'}
                  </button>
                )}
              </div>
            ) : (
              <div className="alert alert-copper">
                <span>
                  {lang === 'zh'
                    ? '未检测到钱包插件。只读透视与主网复算无需钱包；如需广播流片交易，请安装 OKX Wallet 或 MetaMask。'
                    : 'No wallet extension detected. Read-only inspection and mainnet proofs require zero wallet; install OKX Wallet to broadcast tapeout().'}
                </span>
              </div>
            )}
          </div>

          <div className="alert alert-cobalt">
            <ShieldCheck size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>
              {lang === 'zh'
                ? '晶圆透视、完备真值表、主网 eval()/step() 复算与 DeWEB SHA-256 校验全程免钱包、零 Gas；仅在「SiliconHDL 综合」广播上链时才需钱包签名。'
                : 'Schematic inspection, truth tables, mainnet eval()/step() proofs, and DeWEB SHA-256 checks require zero wallet or gas. Signing is only used for tapeout().'}
            </span>
          </div>

          {walletMsg && (
            <div className="alert alert-ok">
              <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>{walletMsg}</span>
            </div>
          )}
          {walletErr && (
            <div className="alert alert-fault">
              <XCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>{walletErr}</span>
            </div>
          )}

          <form
            onSubmit={handleQuickInspect}
            style={{
              paddingTop: '10px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-primary)' }}>
              {lang === 'zh' ? '免钱包直读任意处理器合约与电路编号' : 'Load Any Processor Contract & Circuit ID (Read-Only)'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 104px', gap: '8px' }}>
              <div className="field-group">
                <label className="field-label" htmlFor="modal-cpu-addr">
                  {lang === 'zh' ? '处理器合约地址 (0x...)' : 'Processor Address'}
                </label>
                <input
                  id="modal-cpu-addr"
                  className="text-input"
                  value={cpuAddr}
                  onChange={(e) => setCpuAddr(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="modal-cid">
                  Circuit ID
                </label>
                <input
                  id="modal-cid"
                  type="number"
                  min={1}
                  className="text-input"
                  value={circuitId}
                  onChange={(e) => setCircuitId(e.target.value)}
                />
              </div>
            </div>
            <button type="submit" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }}>
              <Cpu size={12} />
              {lang === 'zh' ? '载入晶圆门级总控台' : 'Load into Wafer & Logic Bench'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export type ManualJumpTarget = 'bench' | 'proof' | 'compiler' | 'directory';

interface QuickGuideModalProps {
  lang: Lang;
  onClose: () => void;
  onStartDemo: () => void;
  onNavigateModule?: (target: ManualJumpTarget) => void;
}

export const QuickGuideModal: React.FC<QuickGuideModalProps> = ({
  lang,
  onClose,
  onStartDemo,
  onNavigateModule,
}) => {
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
            desc: '左侧点选 4 块真实链上晶圆，右侧直接点输入引脚或真值表行看电流跳变；点蓝色 REF 模块可钻入内部子芯片。',
            cta: '去试拨引脚',
            target: 'bench',
          },
          {
            keyNum: '2',
            icon: <ShieldCheck size={14} />,
            title: '主网等价复算',
            desc: '在双节点锁定的同一区块上，并行比对本地 TAP-02 引擎与主网 eval()/step() 返回值，导出 JSON 证书。',
            cta: '去主网复算',
            target: 'proof',
          },
          {
            keyNum: '3',
            icon: <Code2 size={14} />,
            title: 'SiliconHDL 综合',
            desc: '选用全加器 / 计数器 / 多签模板或改写公式，实时综合门级蓝图与真值表，免 Gas 预检流片费并部署上链。',
            cta: '去编写造芯',
            target: 'compiler',
          },
          {
            keyNum: '4-5',
            icon: <Database size={14} />,
            title: 'DeWEB 校验与 478 CPU',
            desc: '在浏览器本地对 ERC-6551 芯片容器文件执行 SHA-256 校验，或检索主网全部 478 台已登记处理器合约。',
            cta: '查处理器索引',
            target: 'directory',
          },
        ]
      : [
          {
            keyNum: '1',
            icon: <Cpu size={14} />,
            title: 'Wafer & Logic Bench',
            desc: 'Pick any live X Layer die on the left, click schematic INPUT pins or Truth Table rows to drive signals, and click cyan REF blocks to drill in.',
            cta: 'Open Logic Bench',
            target: 'bench',
          },
          {
            keyNum: '2',
            icon: <ShieldCheck size={14} />,
            title: 'Mainnet Equivalence',
            desc: 'Cross-check local TAP-02 evaluation against live X Layer eval()/step() on a pinned dual-RPC block and export JSON proofs.',
            cta: 'Run Mainnet Proof',
            target: 'proof',
          },
          {
            keyNum: '3',
            icon: <Code2 size={14} />,
            title: 'SiliconHDL Studio',
            desc: 'Edit Boolean & latch formulas to synthesize gate schematics, symbolic NAND netlists, and gas-free eth_call TapeOut preflights.',
            cta: 'Synthesize Chip',
            target: 'compiler',
          },
          {
            keyNum: '4-5',
            icon: <Database size={14} />,
            title: 'DeWEB & 478 CPU Index',
            desc: 'Verify ERC-6551 chip container chunks via WebCrypto SHA-256 or browse all 478 deployed processor contracts on X Layer.',
            cta: 'Browse 478 CPUs',
            target: 'directory',
          },
        ];

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="SiliconScope Manual">
      <div className="modal-dialog" style={{ maxWidth: '640px' }}>
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={15} color="var(--accent)" />
            <h2 className="modal-title">
              {lang === 'zh' ? 'SiliconScope 快速上手指南' : 'SiliconScope Quick-Start Manual'}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: '12px' }}>
          {/* Concise 3-Stage Architecture Pipeline Banner */}
          <div className="manual-pipeline-bar">
            <div className="manual-pipe-step">
              <span className="manual-pipe-num">RPC</span>
              <span>{lang === 'zh' ? 'OKX + dRPC 同块取网表' : 'Dual-RPC Pinned Fetch'}</span>
            </div>
            <ArrowRight size={12} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            <div className="manual-pipe-step">
              <span className="manual-pipe-num">TAP-02</span>
              <span>{lang === 'zh' ? '纯客户端门级求值仿真' : 'Client Gate Simulation'}</span>
            </div>
            <ArrowRight size={12} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            <div className="manual-pipe-step">
              <span className="manual-pipe-num">PROOF</span>
              <span>{lang === 'zh' ? '主网合约逐比特核验' : 'Bit-Exact Chain Proof'}</span>
            </div>
          </div>

          {/* 2x2 Interactive Module Jump Cards */}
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

          {/* Shortcut Tip + Prominent Auto-Demo Footer */}
          <div className="manual-footer-row">
            <span className="manual-shortcut-hint">
              {lang === 'zh'
                ? '提示：按键盘数字键 1-6 可直接切换顶部模块；电路图支持拖拽漫游与 Ctrl+滚轮缩放。'
                : 'Tip: Press keys 1-6 to switch modules; drag schematic to pan and Ctrl+Scroll to zoom.'}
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
