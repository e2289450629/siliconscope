import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  Layers,
  Loader2,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { isValidEvmAddress, XLAYER_CONFIG } from '../engine/xlayerRpc';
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
  const [account, setAccount] = useState<string | null>(null);
  const [chainHex, setChainHex] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletMsg, setWalletMsg] = useState<string | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);

  const [cpuAddr, setCpuAddr] = useState('0x839bdd6fa7a66416a609a735e11de5411b98574e');
  const [circuitId, setCircuitId] = useState('1');

  const handleConnect = async () => {
    setWalletErr(null);
    setWalletMsg(null);
    if (!window.ethereum) {
      setWalletErr(
        lang === 'zh'
          ? '未检测到钱包插件（仅广播部署时需要钱包；只读透视与主网验真完全免钱包、零 Gas）。'
          : 'No browser wallet detected (read-only inspection and mainnet proofs require zero wallet or gas).'
      );
      return;
    }
    setConnecting(true);
    try {
      const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as string[];
      const chain = (await window.ethereum.request({ method: 'eth_chainId' })) as string;
      setAccount(accounts[0] ?? null);
      setChainHex(chain);
      setWalletMsg(
        chain?.toLowerCase() === XLAYER_CONFIG.chainIdHex
          ? lang === 'zh'
            ? '已连接 OKX X Layer 主网（Chain ID 196）。'
            : 'Connected to OKX X Layer Mainnet (Chain ID 196).'
          : lang === 'zh'
          ? `钱包已连接（当前网络 ${chain}），点击右侧按钮可一键切至 X Layer (196)。`
          : `Wallet connected on ${chain}. Click Switch to X Layer (196).`
      );
    } catch (err) {
      setWalletErr(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleSwitchXLayer = async () => {
    if (!window.ethereum) return;
    setWalletErr(null);
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: XLAYER_CONFIG.chainIdHex }],
      });
      setChainHex(XLAYER_CONFIG.chainIdHex);
      setWalletMsg(
        lang === 'zh'
          ? '已成功切换至 OKX X Layer 主网（Chain ID 196）。'
          : 'Switched to OKX X Layer Mainnet (Chain ID 196).'
      );
    } catch {
      try {
        await window.ethereum.request({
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
          ? '请输入有效的 0x 处理器合约地址与正整数 Circuit ID。'
          : 'Enter a valid 0x processor address and positive integer Circuit ID.'
      );
      return;
    }
    onInspectAddress(cleanAddr, idNum);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="X Layer TapeOut Workbench">
      <div className="modal-dialog">
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={16} color="var(--accent)" />
            <h2 className="modal-title">
              {lang === 'zh' ? 'X Layer / TapeOut 主网直连台' : 'X Layer / TapeOut Mainnet Console'}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span className="badge badge-ok">X Layer · Chain ID 196</span>
            <span className="badge badge-cobalt">OKX + dRPC Dual Consensus</span>
            {pinnedBlock && (
              <span className="badge badge-neutral">Block #{pinnedBlock.toLocaleString()}</span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleConnect()} disabled={connecting}>
              {connecting ? <Loader2 size={13} className="spin" /> : <Wallet size={13} />}
              {account
                ? `${account.slice(0, 6)}...${account.slice(-4)}`
                : lang === 'zh'
                ? '连接 OKX / MetaMask 钱包'
                : 'Connect Wallet'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!account || chainHex?.toLowerCase() === XLAYER_CONFIG.chainIdHex}
              onClick={() => void handleSwitchXLayer()}
            >
              {lang === 'zh' ? '切换网络到 X Layer (196)' : 'Switch to X Layer (196)'}
            </button>
          </div>

          <div className="alert alert-cobalt">
            <ShieldCheck size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>
              {lang === 'zh'
                ? '只读透视、真值表计算、主网 eval()/step() 复算与 DeWEB SHA-256 验真均完全免钱包、零 Gas；仅在「HDL 造芯工坊」广播流片交易时才需签名。'
                : 'Read-only inspection, truth tables, mainnet eval()/step() proofs, and DeWEB SHA-256 checks require zero wallet or gas. Signing is only needed when broadcasting tapeout().'}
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
              gap: '9px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-primary)' }}>
              {lang === 'zh' ? '直接指定任意处理器合约与 Circuit ID 透视复算' : 'Load Any Processor Contract & Circuit ID'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: '8px' }}>
              <div className="field-group">
                <label className="field-label" htmlFor="modal-cpu-addr">
                  {lang === 'zh' ? '处理器电路合约地址' : 'Processor Address'}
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
              <Cpu size={13} />
              {lang === 'zh' ? '读取并进入电路透视室' : 'Load into Circuit Scope'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

interface QuickGuideModalProps {
  lang: Lang;
  onClose: () => void;
  onStartDemo: () => void;
}

export const QuickGuideModal: React.FC<QuickGuideModalProps> = ({ lang, onClose, onStartDemo }) => {
  const guideSteps =
    lang === 'zh'
      ? [
          {
            n: '01',
            t: '发现真实链上芯片',
            d: '在「硅片能力目录」浏览 4 块代表性 OKX X Layer 主网真实芯片，或在顶部搜索栏输入任意 tape:// 地址。',
          },
          {
            n: '02',
            t: '透视电路、拨开关与查真值表',
            d: '进入「电路透视室」，可直接点击电路图中的输入引脚、右侧物理拨码开关或下方完备真值表任意一行，实时看铜金电流流动；含蓝色 REF 节点可点击钻入内部子芯片。',
          },
          {
            n: '03',
            t: '向 X Layer 主网逐比特验真',
            d: '在「主网逐比特验真」或透视室点击「向主网验真」，系统自动在同一锁定区块上核对本地引擎与链上合约返回结果，并导出可公开审计的 JSON 证书。',
          },
          {
            n: '04',
            t: '零门槛编写 SiliconHDL 并实时综合',
            d: '在「HDL 造芯工坊」选用加法器 / 4 位计数器 / 2-of-3 多签模板或改写逻辑公式，右侧实时生成可视化电路、可读 NAND 网表、完备真值表与实时 OKB 流片费。',
          },
          {
            n: '05',
            t: '免费预检与流片上链 / DeWEB 校验',
            d: '先执行零 Gas 的 eth_call 预检确认合规，再连接 OKX Wallet 广播 tapeout() 上链；也可在「DeWEB 链上容器」逐字节验证芯片容器文件的 SHA-256。',
          },
        ]
      : [
          {
            n: '01',
            t: 'Discover Live Onchain Silicon',
            d: 'Browse curated real OKX X Layer processors in Silicon Catalog or enter any canonical tape:// address.',
          },
          {
            n: '02',
            t: 'Inspect Live Schematics & Truth Tables',
            d: 'In Circuit Scope Lab, click input pins on the schematic, flip tactile DIP switches, or click any Truth Table row to drive live copper signals. Click cyan REF chips to drill inside.',
          },
          {
            n: '03',
            t: 'Prove Bit-Exact Against X Layer Mainnet',
            d: 'Run mainnet eval()/step() equivalence verification on a pinned dual-RPC block and export a verifiable JSON audit certificate.',
          },
          {
            n: '04',
            t: 'Synthesize Custom Silicon with SiliconHDL',
            d: 'Edit concise Boolean & latch formulas in HDL Foundry to see live synthesized schematics, readable NAND netlists, CSV truth tables, and live OKB TapeOut fees.',
          },
          {
            n: '05',
            t: 'Preflight, Deploy & Verify DeWEB Containers',
            d: 'Simulate tapeout() gas-free via eth_call before broadcasting with OKX Wallet, and audit ERC-6551 DeWEB files with browser-native SHA-256.',
          },
        ];

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="SiliconScope User Guide">
      <div className="modal-dialog">
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={16} color="var(--accent)" />
            <h2 className="modal-title">
              {lang === 'zh' ? 'SiliconScope 使用指南（5 步完整闭环）' : 'SiliconScope User Guide (5-Step Flow)'}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div className="tier-stack">
            {guideSteps.map((s) => (
              <div key={s.n} className="guide-card">
                <span className="badge badge-cobalt" style={{ marginTop: '2px' }}>
                  {s.n}
                </span>
                <div>
                  <div className="guide-card-title">{s.t}</div>
                  <div className="guide-card-desc">{s.d}</div>
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              {lang === 'zh' ? '关闭' : 'Close'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                onClose();
                onStartDemo();
              }}
            >
              {lang === 'zh' ? '运行 8 秒全流程演示' : 'Run 8s Live Auto Demo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
