export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isMetaMask?: boolean;
  isBinance?: boolean;
  isRabby?: boolean;
  providers?: Eip1193Provider[];
}

export interface DetectedWallet {
  id: string;
  name: string;
  rdns: string;
  isOkx: boolean;
  isBinance: boolean;
  provider: Eip1193Provider;
}

interface Eip6963AnnounceEvent extends Event {
  detail?: {
    info?: {
      uuid?: string;
      name?: string;
      icon?: string;
      rdns?: string;
    };
    provider?: Eip1193Provider;
  };
}

declare global {
  interface Window {
    okxwallet?: Eip1193Provider;
    ethereum?: Eip1193Provider;
  }
}

const announcedMap = new Map<string, DetectedWallet>();
let listenerInitialized = false;

function classifyWallet(name: string, rdns: string, provider: Eip1193Provider) {
  const lowerName = name.toLowerCase();
  const lowerRdns = rdns.toLowerCase();
  const isOkx =
    Boolean(provider.isOkxWallet || provider.isOKExWallet) ||
    lowerRdns.includes('okex') ||
    lowerRdns.includes('okx') ||
    lowerName.includes('okx');
  const isBinance =
    Boolean(provider.isBinance) ||
    lowerRdns.includes('binance') ||
    lowerName.includes('binance');
  return { isOkx, isBinance };
}

export function initWalletDiscovery(): void {
  if (typeof window === 'undefined') return;
  if (!listenerInitialized) {
    listenerInitialized = true;
    window.addEventListener('eip6963:announceProvider', (ev: Event) => {
      const detail = (ev as Eip6963AnnounceEvent).detail;
      if (!detail?.provider || !detail.info) return;
      const rdns = detail.info.rdns ?? detail.info.uuid ?? 'injected';
      const name = detail.info.name ?? 'Browser Wallet';
      const { isOkx, isBinance } = classifyWallet(name, rdns, detail.provider);
      announcedMap.set(rdns, {
        id: rdns,
        name,
        rdns,
        isOkx,
        isBinance,
        provider: detail.provider,
      });
    });
  }
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

export function getAvailableWallets(): DetectedWallet[] {
  initWalletDiscovery();
  const result: DetectedWallet[] = Array.from(announcedMap.values());
  const seenProviders = new Set<Eip1193Provider>(result.map((w) => w.provider));

  // Always check dedicated window.okxwallet injection (OKX Web3 extension native object)
  if (typeof window !== 'undefined' && window.okxwallet && !seenProviders.has(window.okxwallet)) {
    seenProviders.add(window.okxwallet);
    result.push({
      id: 'com.okex.wallet.direct',
      name: 'OKX Wallet',
      rdns: 'com.okex.wallet',
      isOkx: true,
      isBinance: false,
      provider: window.okxwallet,
    });
  }

  // Inspect multi-provider array or fallback window.ethereum without blindly trusting hijacked globals
  const eth = typeof window !== 'undefined' ? (window.ethereum as Eip1193Provider | undefined) : undefined;
  if (eth) {
    const candidates = Array.isArray(eth.providers) && eth.providers.length > 0 ? eth.providers : [eth];
    for (const p of candidates) {
      if (seenProviders.has(p)) continue;
      seenProviders.add(p);
      const isOkx = Boolean(p.isOkxWallet || p.isOKExWallet);
      const isBinance = Boolean(p.isBinance);
      const isRabby = Boolean(p.isRabby);
      const isMetaMask = Boolean(p.isMetaMask) && !isOkx && !isBinance;
      const name = isOkx
        ? 'OKX Wallet'
        : isRabby
        ? 'Rabby Wallet'
        : isMetaMask
        ? 'MetaMask'
        : isBinance
        ? 'Binance Wallet'
        : 'Injected Wallet';
      const rdns = isOkx
        ? 'com.okex.wallet.legacy'
        : isMetaMask
        ? 'io.metamask.legacy'
        : isBinance
        ? 'com.binance.wallet.legacy'
        : `injected.${result.length}`;
      result.push({
        id: rdns,
        name,
        rdns,
        isOkx,
        isBinance,
        provider: p,
      });
    }
  }

  // Sort strictly: OKX Wallet #1 -> MetaMask / Rabby #2 -> other non-Binance -> Binance last
  result.sort((a, b) => {
    const score = (w: DetectedWallet) => {
      if (w.isOkx) return 0;
      if (w.isBinance) return 99;
      if (w.rdns.includes('metamask') || w.name.toLowerCase().includes('metamask')) return 1;
      return 2;
    };
    return score(a) - score(b);
  });

  // Deduplicate by display name (prefer EIP-6963 entry over legacy duplicate)
  const deduped: DetectedWallet[] = [];
  const seenNames = new Set<string>();
  for (const w of result) {
    const key = w.name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    deduped.push(w);
  }
  return deduped;
}

export function getPreferredWallet(): DetectedWallet | null {
  const wallets = getAvailableWallets();
  if (wallets.length === 0) return null;
  // Prefer non-Binance wallet whenever another wallet (OKX / MetaMask / etc.) exists
  return wallets.find((w) => !w.isBinance) ?? wallets[0];
}

export async function requestWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 22000,
  timeoutMsg = 'Wallet extension did not respond in time. Check if a wallet popup is minimized or blocked.'
): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(timeoutMsg)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}
