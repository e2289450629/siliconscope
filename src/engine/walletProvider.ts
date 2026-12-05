export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isMetaMask?: boolean;
  isBinance?: boolean;
  isRabby?: boolean;
  isBybit?: boolean;
  providers?: Eip1193Provider[];
}

export function isUserRejectedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 4001 || code === 'ACTION_REJECTED') return true;
  const msg = err instanceof Error ? err.message : String((err as { message?: unknown }).message ?? '');
  return /user rejected|user denied|rejected the request/i.test(msg);
}

export interface DetectedWallet {
  id: string;
  name: string;
  rdns: string;
  icon?: string;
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

// Crisp built-in brand SVG icons when legacy injection is used without EIP-6963 icon data URI
export const FALLBACK_ICONS = {
  okx:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#111318"/><rect x="6" y="6" width="6" height="6" fill="#fff"/><rect x="20" y="6" width="6" height="6" fill="#fff"/><rect x="13" y="13" width="6" height="6" fill="#fff"/><rect x="6" y="20" width="6" height="6" fill="#fff"/><rect x="20" y="20" width="6" height="6" fill="#fff"/></svg>`
    ),
  metamask:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#fff3e6"/><polygon points="7,7 14,13 12,18 7,15" fill="#e2761b"/><polygon points="25,7 18,13 20,18 25,15" fill="#e2761b"/><polygon points="12,18 20,18 22,24 16,26 10,24" fill="#f6851b"/><polygon points="14,13 18,13 20,18 12,18" fill="#cd6116"/></svg>`
    ),
  bybit:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#17181e"/><rect x="8" y="9" width="4" height="14" rx="1.5" fill="#f7a600"/><rect x="14" y="13" width="4" height="10" rx="1.5" fill="#fff"/><rect x="20" y="9" width="4" height="14" rx="1.5" fill="#f7a600"/></svg>`
    ),
  rabby:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#7084ff"/><ellipse cx="13" cy="11.5" rx="2.4" ry="5.5" transform="rotate(-14 13 11.5)" fill="#fff"/><ellipse cx="19" cy="11.5" rx="2.4" ry="5.5" transform="rotate(14 19 11.5)" fill="#fff"/><circle cx="16" cy="19.5" r="6" fill="#fff"/><circle cx="14.2" cy="18.8" r="1.1" fill="#3141a8"/><circle cx="17.8" cy="18.8" r="1.1" fill="#3141a8"/></svg>`
    ),
  generic:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1d3b58"/><rect x="7" y="10" width="18" height="12" rx="3" fill="none" stroke="#fff" stroke-width="2"/><circle cx="20.5" cy="16" r="1.6" fill="#f59e0b"/></svg>`
    ),
};

function resolveFallbackIcon(name: string, rdns: string, isOkx: boolean): string {
  if (isOkx) return FALLBACK_ICONS.okx;
  const key = `${name} ${rdns}`.toLowerCase();
  if (key.includes('metamask')) return FALLBACK_ICONS.metamask;
  if (key.includes('rabby')) return FALLBACK_ICONS.rabby;
  if (key.includes('bybit')) return FALLBACK_ICONS.bybit;
  return FALLBACK_ICONS.generic;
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
      const rawIcon = detail.info.icon;
      const safeIcon =
        rawIcon &&
        (/^data:image\/(svg\+xml|png|webp|jpeg|gif)[;,]/i.test(rawIcon) || rawIcon.startsWith('https://'))
          ? rawIcon
          : resolveFallbackIcon(name, rdns, isOkx);
      announcedMap.set(rdns, {
        id: rdns,
        name,
        rdns,
        icon: safeIcon,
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

  if (typeof window !== 'undefined' && window.okxwallet && !seenProviders.has(window.okxwallet)) {
    seenProviders.add(window.okxwallet);
    result.push({
      id: 'com.okex.wallet.direct',
      name: 'OKX Wallet',
      rdns: 'com.okex.wallet',
      icon: FALLBACK_ICONS.okx,
      isOkx: true,
      isBinance: false,
      provider: window.okxwallet,
    });
  }

  const eth = typeof window !== 'undefined' ? window.ethereum : undefined;
  if (eth) {
    const candidates = Array.isArray(eth.providers) && eth.providers.length > 0 ? eth.providers : [eth];
    for (const p of candidates) {
      if (seenProviders.has(p)) continue;
      seenProviders.add(p);
      const isOkx = Boolean(p.isOkxWallet || p.isOKExWallet);
      const isBinance = Boolean(p.isBinance);
      const isBybit = Boolean(p.isBybit);
      const isRabby = Boolean(p.isRabby);
      const isMetaMask = Boolean(p.isMetaMask) && !isOkx && !isBinance && !isBybit;
      const name = isOkx
        ? 'OKX Wallet'
        : isBybit
        ? 'Bybit Wallet'
        : isRabby
        ? 'Rabby Wallet'
        : isMetaMask
        ? 'MetaMask'
        : isBinance
        ? 'Binance Wallet'
        : 'Browser Wallet';
      const rdns = isOkx
        ? 'com.okex.wallet.legacy'
        : isMetaMask
        ? 'io.metamask.legacy'
        : isBybit
        ? 'com.bybit.wallet.legacy'
        : isBinance
        ? 'com.binance.wallet.legacy'
        : `injected.${result.length}`;
      result.push({
        id: rdns,
        name,
        rdns,
        icon: resolveFallbackIcon(name, rdns, isOkx),
        isOkx,
        isBinance,
        provider: p,
      });
    }
  }

  result.sort((a, b) => {
    const score = (w: DetectedWallet) => {
      if (w.isOkx) return 0;
      if (w.isBinance) return 99;
      if (w.rdns.includes('metamask') || w.name.toLowerCase().includes('metamask')) return 1;
      if (w.name.toLowerCase().includes('bybit')) return 2;
      return 3;
    };
    return score(a) - score(b);
  });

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
  return wallets.find((w) => !w.isBinance) ?? wallets[0];
}

export async function requestWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 20000,
  timeoutMsg = 'Wallet extension did not respond in time. Please check your browser extension popup.'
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
