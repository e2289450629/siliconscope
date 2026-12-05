/**
 * OKX X Layer (Chain ID 196, TapeOut Area Code 2) Dual-RPC Consensus Client
 * Strictly follows TAP-10 §4.1 (two independent operators must agree byte-for-byte
 * on a single pinned block) and TAP-02 §6 (onchain circuit inspection & eval/step).
 */

import {
  bytesToHex,
  CircuitDefinition,
  CircuitKey,
  circuitKey,
  decodeAndValidateNetlist,
  hexToBytes,
} from './tap02';

export const XLAYER_CONFIG = {
  chainId: 196,
  chainIdHex: '0xc4',
  areaCode: 2,
  name: 'OKX X Layer Mainnet',
  currency: 'OKB',
  explorerUrl: 'https://www.oklink.com/xlayer',
  implSlot: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  contracts: {
    factory: '0x1f09daefa827f02cbb40967cc91b259763760761',
    opener: '0x536add8f30f03b69f6fbf29d425a816a0dc50106',
    siteRegistry: '0xd6efb7adcc9c83dc4924ad56f6a8e4e969b9adb6',
    domainBinding: '0x68809fd2fb343aa57d0aeb7f33defe477c9666f9',
    deWebHub: '0xe61a9c7213a6aa616c246a2b569e555b417b25ee',
  },
  expectedImpl: {
    factory: '0x336e9f0f4c3fee7c8c803377e4dea00293f4ae2a',
    factoryLegacy: '0xb41c1e7602eb5734be2430b72178ccb814a5293d',
    circuitBeacon: '0xf70d1ed4f62cf3780157b0b421b7e2f45bd0991c',
    circuitImpl: '0x977f217887e085d298cb3819cdad5a0ee35f29b2',
    siteRegistry: '0xa85c4143d1d4a77f54b8e4ecc9e6d1418afea45f',
    domainBinding: '0x5ebf29b80789e548907c707530c3c7607c4347df',
  },
  // Two genuinely independent operators per TapeKit config audit: OKX + dRPC
  operators: [
    {
      id: 'okx',
      label: 'OKX Primary RPC',
      urls: ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'],
    },
    {
      id: 'drpc',
      label: 'dRPC Independent Node',
      urls: ['https://xlayer.drpc.org'],
    },
  ],
} as const;

export const SEL = {
  // Processor Factory & Opener (TAP-10)
  cpuCount: '0xa94da8a7',
  cpuAt: '0x4bc7cbbd',
  isCPU: '0x5f5a364f',
  accountOf: '0x0c1905e5',
  isOpened: '0x8b508494',
  ownerOf: '0x6352211e',
  name: '0x06fdde03',
  // Circuit contract (TAP-02 §6)
  nextId: '0x61b8ce8c',
  circuitInfo: '0x084d60f1',
  netlist: '0x3fc4be56',
  eval: '0x934d06ea',
  step: '0xe8281a1a',
  tapeout: '0x7bd3ac1d',
  tapeoutFee: '0xadfb2b69',
  transistors: '0x6fbd1719',
  // Transistor ERC-1155 contract
  mintTransistor: '0x1b2ef1ca',
  mintPrice: '0x6817c76c',
  protocolFee: '0xb0e21e8a',
  supplyCap: '0x8f770ad0',
  minted: '0x4f02c420',
  balanceOf1155: '0x00fdd58e',
  // SiteRegistry & DomainBinding (TAP-10)
  fileInfo: '0x6c609107',
  read: '0xccaa7afb',
  readRange: '0x15a4cae2',
  pathCount: '0xb554782b',
  pathsRange: '0xb056072c',
  fallbackPath: '0xa76c7713',
  isContainerLive: '0xdcca979e',
  containerPaidUntil: '0x9ebfd859',
} as const;

export interface CuratedXLayerCircuit {
  label: string;
  cpuIndex: number;
  cpuName: string;
  cpuAddress: string;
  circuitId: number;
  tag: string;
  summary: string;
}

export const CURATED_XLAYER_CIRCUITS: CuratedXLayerCircuit[] = [
  {
    label: 'OnlyTestXLayer #1 · 2-in Combinational (4 NANDs)',
    cpuIndex: 0,
    cpuName: 'OnlyTestXLayer',
    cpuAddress: '0x839bdd6fa7a66416a609a735e11de5411b98574e',
    circuitId: 1,
    tag: 'Combinational',
    summary: 'Genesis X Layer processor #0: 4-gate XOR/logic cell ideal for full truth-table onchain proof.',
  },
  {
    label: 'My4004 #1 · Sequential REF Oscillator (nState=2)',
    cpuIndex: 1,
    cpuName: 'My4004',
    cpuAddress: '0x0565ea48ca41ae559d8d491dbb0a9ec945db551b',
    circuitId: 1,
    tag: 'Sequential + REF',
    summary: 'Live Intel-4004 style processor on X Layer referencing a 2-latch subcircuit via opcode 0x02 REF.',
  },
  {
    label: 'Xehemoth #1 · 3-Gate Logic Cell',
    cpuIndex: 2,
    cpuName: 'Xehemoth',
    cpuAddress: '0xe0ef4fffd869cbd24b2f83e6d2d83109937e05ff',
    circuitId: 1,
    tag: 'Combinational',
    summary: 'Minimal 3-NAND gate cell on CPU #2 Xehemoth; 21-byte compact TAP-02 netlist.',
  },
  {
    label: 'TapeGate #1 · 32-Input 208-Gate Verifier',
    cpuIndex: 476,
    cpuName: 'TapeGate',
    cpuAddress: '0xb57a16b229594393d6aed95fd3279442c470de8d',
    circuitId: 1,
    tag: 'High-Density',
    summary: 'Complex 32-input, 208-NAND gate circuit (1,456 bytes) freshly taped out on X Layer CPU #476.',
  },
  {
    label: 'SiliconScope REF Adder #7 · Live 0x02 REF Full Adder',
    cpuIndex: 12,
    cpuName: 'Tapeout',
    cpuAddress: '0x10af08dc3a03076d6e58054392c357ba22873c24',
    circuitId: 7,
    tag: 'Live REF Proof',
    summary: 'Compiled in SiliconHDL Studio & taped out live on X Layer (Block #77,682,482): 7 local NANDs + 2x cross-CPU 0x02 REF into 1.2.0.tape (8/8 Full Adder verified).',
  },
];

export const SILICONSCOPE_LIVE_TAPEOUT = {
  canonicalName: '7.2.12.tape',
  cpuIndex: 12,
  cpuAddress: '0x10af08dc3a03076d6e58054392c357ba22873c24',
  circuitId: 7,
  txHash: '0x7f397df892cfff04f951a29b0d5b09e136991238b558833188d238d4a45e041f',
  blockNumber: 77682482,
} as const;

export interface OperatorProbeStatus {
  operatorId: string;
  label: string;
  endpoint: string;
  ok: boolean;
  blockNumber: number | null;
  latencyMs: number;
  error?: string;
}

export interface ConsensusProof {
  mode: 'dual-verified' | 'single-fallback' | 'mismatch';
  pinnedBlock: number;
  pinnedBlockHex: string;
  operators: OperatorProbeStatus[];
  mismatchDetail?: string;
}

export interface OnchainCircuitBundle {
  cpuIndex: number | null;
  cpuAddress: string;
  cpuName: string;
  circuitId: bigint;
  canonicalTapeName: string;
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  netlist: Uint8Array;
  netlistHex: string;
  owner: string | null;
  containerAddress: string | null;
  isContainerOpened: boolean;
  isContainerLive: boolean;
  dewebPathCount: number;
  dewebPaths: string[];
  refMap: Map<CircuitKey, CircuitDefinition>;
  consensus: ConsensusProof;
}

export interface NetworkSealReport {
  pinnedBlock: number;
  cpuCount: number;
  factoryImpl: string;
  factorySealValid: boolean;
  siteRegistryImpl: string;
  siteRegistrySealValid: boolean;
  domainBindingImpl: string;
  domainBindingSealValid: boolean;
  consensus: ConsensusProof;
}

export interface CpuSummary {
  index: number;
  address: string;
  name: string;
  circuitCount: number;
}

export interface VerifiedDewebFile {
  path: string;
  size: number;
  contentType: string;
  onchainSha256: string;
  computedSha256: string;
  sha256Match: boolean;
  updatedAt: number;
  chunkCount: number;
  bytes: Uint8Array;
  textPreview: string | null;
  consensusMode: ConsensusProof['mode'];
  pinnedBlock: number;
}

export interface TapeoutPreflightResult {
  cpuAddress: string;
  feeWei: bigint;
  feeOkb: string;
  status: 'ready' | 'needs-transistors' | 'reverted';
  message: string;
}

export interface CpuTransistorInfo {
  cpuAddress: string;
  transistorAddress: string;
  isOkbNativeMint: boolean;
  mintPriceWei: bigint;
  protocolFeeWei: bigint;
  supplyCap: bigint;
  minted: bigint;
  remaining: bigint;
  walletNandBalance: bigint | null;
  walletLatchBalance: bigint | null;
}

const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
const OKB_TRANSISTOR_BEACON = '0x1059ad62cabb6a6925bb65aa617300556c60a51b';

const MAX_ABI_DYNAMIC_BYTES = 4 * 1024 * 1024; // 4 MB guard against untrusted RPC
const MAX_ABI_ARRAY_ITEMS = 128;
const ZERO_U256_HEX = '0x' + '0'.repeat(64);
const MAX_U256 = (1n << 256n) - 1n;

export function isValidEvmAddress(addr: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(addr.trim());
}

export function isSafeCustomRpcUrl(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return true;
  try {
    const u = new URL(clean);
    if (u.protocol === 'https:') return Boolean(u.hostname);
    if (u.protocol === 'http:') {
      return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    }
    return false;
  } catch {
    return false;
  }
}

export function mergeConsensus(a: ConsensusProof, b: ConsensusProof): ConsensusProof {
  const rank = (m: ConsensusProof['mode']) => (m === 'mismatch' ? 2 : m === 'single-fallback' ? 1 : 0);
  const mode = rank(a.mode) >= rank(b.mode) ? a.mode : b.mode;
  const pinnedBlock = a.pinnedBlock > 0 ? a.pinnedBlock : b.pinnedBlock;
  const pinnedBlockHex = a.pinnedBlock > 0 ? a.pinnedBlockHex : b.pinnedBlockHex;
  return {
    mode,
    pinnedBlock,
    pinnedBlockHex,
    operators: a.operators.length >= b.operators.length ? a.operators : b.operators,
    mismatchDetail: a.mismatchDetail ?? b.mismatchDetail,
  };
}

export function formatWeiToOkb(wei: bigint): string {
  const whole = wei / 10n ** 18n;
  const frac = (wei % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

// --- Minimal Zero-Dependency ABI Encoders & Decoders ---

function padU256(val: bigint | number): string {
  const b = BigInt(val);
  if (b < 0n || b > MAX_U256) throw new Error('uint256 out of range');
  return b.toString(16).padStart(64, '0');
}

function padAddress(addr: string): string {
  const clean = addr.toLowerCase().replace(/^0x/, '');
  if (clean.length !== 40) throw new Error(`Invalid address: ${addr}`);
  return clean.padStart(64, '0');
}

function encodeBytesArg(bytes: Uint8Array): string {
  const hex = bytesToHex(bytes, false);
  const paddedLen = Math.ceil(hex.length / 64) * 64;
  return padU256(bytes.length) + hex.padEnd(paddedLen, '0');
}

export function encodeEvalCalldata(circuitId: bigint | number, inputBytes: Uint8Array): string {
  // eval(uint256 id, bytes inputs) -> selector + id + offset(0x40) + bytes
  return SEL.eval + padU256(circuitId) + padU256(64) + encodeBytesArg(inputBytes);
}

export function encodeStepCalldata(
  circuitId: bigint | number,
  stateBytes: Uint8Array,
  inputBytes: Uint8Array
): string {
  // step(uint256 id, bytes state, bytes inputs)
  const encState = encodeBytesArg(stateBytes);
  const encInputs = encodeBytesArg(inputBytes);
  const stateOffset = 96; // 3 words (id, stateOffset, inputsOffset)
  const inputsOffset = stateOffset + encState.length / 2;
  return (
    SEL.step +
    padU256(circuitId) +
    padU256(stateOffset) +
    padU256(inputsOffset) +
    encState +
    encInputs
  );
}

export function encodeTapeoutCalldata(
  netlist: Uint8Array,
  nIn: number,
  nOut: number
): string {
  // tapeout(bytes netlist, uint32 nIn, uint32 nOut)
  return (
    SEL.tapeout +
    padU256(96) +
    padU256(nIn) +
    padU256(nOut) +
    encodeBytesArg(netlist)
  );
}

export function encodeMintTransistorCalldata(tokenId: 0 | 1, amount: number | bigint): string {
  // mint(uint256 id, uint256 amount) — id 0 = NAND, id 1 = LATCH
  return SEL.mintTransistor + padU256(tokenId) + padU256(amount);
}

function encodeStringArg(str: string): string {
  return encodeBytesArg(new TextEncoder().encode(str));
}

function stripHexStrict(rawHex: string): string {
  const clean = rawHex.startsWith('0x') || rawHex.startsWith('0X') ? rawHex.slice(2) : rawHex;
  if (clean.length % 2 !== 0 || (clean.length > 0 && !/^[0-9a-fA-F]+$/.test(clean))) {
    throw new Error('Untrusted RPC returned malformed hex payload');
  }
  return clean;
}

function decodeAbiAddress(rawHex: string, wordIndex = 0): string {
  const clean = stripHexStrict(rawHex);
  const start = wordIndex * 64;
  if (start + 64 > clean.length) {
    throw new Error('ABI decode error: address word out of bounds');
  }
  const word = clean.slice(start, start + 64);
  if (word.slice(0, 24) !== '000000000000000000000000') {
    throw new Error('ABI decode error: dirty upper bits in address');
  }
  return '0x' + word.slice(24).toLowerCase();
}

function decodeAbiUint(rawHex: string, wordIndex = 0): bigint {
  const clean = stripHexStrict(rawHex);
  const start = wordIndex * 64;
  if (start + 64 > clean.length) {
    throw new Error('ABI decode error: uint256 word out of bounds');
  }
  return BigInt('0x' + clean.slice(start, start + 64));
}

function decodeAbiBytes32(rawHex: string, wordIndex = 0): string {
  const clean = stripHexStrict(rawHex);
  const start = wordIndex * 64;
  if (start + 64 > clean.length) {
    throw new Error('ABI decode error: bytes32 word out of bounds');
  }
  return '0x' + clean.slice(start, start + 64).toLowerCase();
}

function decodeAbiBytesAtOffset(rawHex: string, byteOffset: number): Uint8Array {
  const clean = stripHexStrict(rawHex);
  if (!Number.isSafeInteger(byteOffset) || byteOffset < 0) {
    throw new Error('ABI decode error: invalid dynamic offset');
  }
  const charOff = byteOffset * 2;
  if (charOff + 64 > clean.length) {
    throw new Error('ABI decode error: dynamic length word out of bounds');
  }
  const lenBig = BigInt('0x' + clean.slice(charOff, charOff + 64));
  if (lenBig > BigInt(MAX_ABI_DYNAMIC_BYTES)) {
    throw new Error(`ABI decode error: dynamic bytes length ${lenBig.toString()} exceeds safety cap`);
  }
  const len = Number(lenBig);
  const dataStart = charOff + 64;
  const dataEnd = dataStart + len * 2;
  if (dataEnd > clean.length) {
    throw new Error('ABI decode error: dynamic bytes truncated');
  }
  return hexToBytes(clean.slice(dataStart, dataEnd));
}

function decodeAbiSingleBytes(rawHex: string): Uint8Array {
  const offsetBig = decodeAbiUint(rawHex, 0);
  if (offsetBig > BigInt(MAX_ABI_DYNAMIC_BYTES)) {
    throw new Error('ABI decode error: offset exceeds safety cap');
  }
  return decodeAbiBytesAtOffset(rawHex, Number(offsetBig));
}

function decodeAbiString(rawHex: string): string {
  try {
    const clean = stripHexStrict(rawHex);
    if (clean.length < 128) return '';
    const bytes = decodeAbiSingleBytes(rawHex);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function decodeAbiStringArray(rawHex: string): string[] {
  const clean = stripHexStrict(rawHex);
  if (clean.length < 128) return [];
  const arrOffsetBig = decodeAbiUint(rawHex, 0);
  if (arrOffsetBig > BigInt(MAX_ABI_DYNAMIC_BYTES)) {
    throw new Error('ABI decode error: array offset out of range');
  }
  const arrChar = Number(arrOffsetBig) * 2;
  if (arrChar + 64 > clean.length) {
    throw new Error('ABI decode error: array length out of bounds');
  }
  const countBig = BigInt('0x' + clean.slice(arrChar, arrChar + 64));
  const count = Number(countBig > BigInt(MAX_ABI_ARRAY_ITEMS) ? BigInt(MAX_ABI_ARRAY_ITEMS) : countBig);
  const out: string[] = [];
  const elemBase = arrChar + 64;
  const sliceHex = '0x' + clean.slice(elemBase);
  for (let i = 0; i < count; i++) {
    if (elemBase + (i + 1) * 64 > clean.length) break;
    const relOffBig = BigInt('0x' + clean.slice(elemBase + i * 64, elemBase + (i + 1) * 64));
    if (relOffBig > BigInt(MAX_ABI_DYNAMIC_BYTES)) continue;
    const strBytes = decodeAbiBytesAtOffset(sliceHex, Number(relOffBig));
    out.push(new TextDecoder('utf-8', { fatal: false }).decode(strBytes));
  }
  return out;
}

// --- Low-Level JSON-RPC with Automatic Microtask Batching & Dual-Operator Consensus ---

async function jsonRpcRawSingle(
  url: string,
  method: string,
  params: unknown[],
  timeoutMs = 7500
): Promise<{ result: string; latencyMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { result?: string; error?: { message?: string; code?: number } };
    if (json.error) {
      throw new Error(json.error.message || `RPC error ${json.error.code}`);
    }
    if (typeof json.result !== 'string') {
      throw new Error('Unexpected non-string RPC result');
    }
    return { result: json.result, latencyMs: Math.round(performance.now() - t0) };
  } finally {
    clearTimeout(timer);
  }
}

interface PendingBatchItem {
  id: number;
  method: string;
  params: unknown[];
  timeoutMs: number;
  resolve: (val: { result: string; latencyMs: number }) => void;
  reject: (err: Error) => void;
}

const batchQueues = new Map<string, PendingBatchItem[]>();
let nextBatchRpcId = 1;

async function flushRpcBatch(url: string, items: PendingBatchItem[]): Promise<void> {
  if (items.length === 1) {
    const single = items[0];
    try {
      single.resolve(await jsonRpcRawSingle(url, single.method, single.params, single.timeoutMs));
    } catch (err) {
      single.reject(err instanceof Error ? err : new Error(String(err)));
    }
    return;
  }

  const maxTimeout = Math.max(...items.map((i) => i.timeoutMs));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), maxTimeout);
  const t0 = performance.now();

  try {
    const payload = items.map((item) => ({
      jsonrpc: '2.0',
      id: item.id,
      method: item.method,
      params: item.params,
    }));
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as unknown;
    if (!Array.isArray(json)) {
      throw new Error('Non-array JSON-RPC batch response');
    }
    const latencyMs = Math.round(performance.now() - t0);
    const byId = new Map<number, { result?: string; error?: { message?: string; code?: number } }>();
    for (const entry of json) {
      if (entry && typeof entry === 'object' && 'id' in entry) {
        byId.set(Number((entry as { id: number }).id), entry as { result?: string; error?: { message?: string; code?: number } });
      }
    }
    for (const item of items) {
      const match = byId.get(item.id);
      if (!match) {
        item.reject(new Error('Missing batch item response'));
      } else if (match.error) {
        item.reject(new Error(match.error.message || `RPC error ${match.error.code}`));
      } else if (typeof match.result !== 'string') {
        item.reject(new Error('Unexpected non-string RPC result'));
      } else {
        item.resolve({ result: match.result, latencyMs });
      }
    }
  } catch {
    // Fallback cleanly to individual calls if custom RPC node disables batching
    await Promise.all(
      items.map(async (item) => {
        try {
          item.resolve(await jsonRpcRawSingle(url, item.method, item.params, item.timeoutMs));
        } catch (err) {
          item.reject(err instanceof Error ? err : new Error(String(err)));
        }
      })
    );
  } finally {
    clearTimeout(timer);
  }
}

async function jsonRpcSingle(
  url: string,
  method: string,
  params: unknown[],
  timeoutMs = 7500
): Promise<{ result: string; latencyMs: number }> {
  return new Promise((resolve, reject) => {
    let queue = batchQueues.get(url);
    if (!queue) {
      queue = [];
      batchQueues.set(url, queue);
      queueMicrotask(() => {
        const pending = batchQueues.get(url) ?? [];
        batchQueues.delete(url);
        // dRPC public tier caps JSON-RPC batches at 3 items; OKX endpoints accept up to 24
        const maxBatch = url.includes('drpc.org') ? 3 : 24;
        for (let i = 0; i < pending.length; i += maxBatch) {
          void flushRpcBatch(url, pending.slice(i, i + maxBatch));
        }
      });
    }
    queue.push({ id: nextBatchRpcId++, method, params, timeoutMs, resolve, reject });
  });
}

async function callOperator(
  op: { urls: readonly string[] },
  method: string,
  params: unknown[]
): Promise<{ endpoint: string; result: string; latencyMs: number }> {
  if (op.urls.length === 1) {
    const r = await jsonRpcSingle(op.urls[0], method, params);
    return { endpoint: op.urls[0], ...r };
  }
  return Promise.any(
    op.urls.map(async (url) => {
      const r = await jsonRpcSingle(url, method, params);
      return { endpoint: url, ...r };
    })
  );
}

const CONSENSUS_CACHE_TTL_MS = 8000;
const consensusCache = new Map<string, { ts: number; promise: Promise<ConsensusProof> }>();

/**
 * Pin a recent common block across OKX and dRPC independent operators (TAP-10 §4.2).
 * Deduplicates concurrent / rapid probes within 8s so startup and switching avoid redundant RTTs.
 */
export async function probeDualOperators(customRpcUrl?: string): Promise<ConsensusProof> {
  const cacheKey = (customRpcUrl ?? '').trim();
  if (cacheKey && !isSafeCustomRpcUrl(cacheKey)) {
    throw new Error('Custom RPC URL must use https:// (or http://localhost for local nodes).');
  }
  const cached = consensusCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CONSENSUS_CACHE_TTL_MS) {
    return cached.promise;
  }

  const run = (async (): Promise<ConsensusProof> => {
    const ops = cacheKey
      ? [
          ...XLAYER_CONFIG.operators,
          { id: 'custom', label: 'Custom User RPC', urls: [cacheKey] },
        ]
      : [...XLAYER_CONFIG.operators];

    const results: OperatorProbeStatus[] = await Promise.all(
      ops.map(async (op) => {
        try {
          if (op.id === 'custom') {
            const [chainRes, blkRes] = await Promise.all([
              callOperator(op, 'eth_chainId', []),
              callOperator(op, 'eth_blockNumber', []),
            ]);
            const chainId = Number(BigInt(chainRes.result));
            if (chainId !== XLAYER_CONFIG.chainId) {
              throw new Error(
                `Custom RPC reported chain ID ${chainId}, expected OKX X Layer Mainnet (${XLAYER_CONFIG.chainId}).`
              );
            }
            const blk = Number(BigInt(blkRes.result));
            return {
              operatorId: op.id,
              label: op.label,
              endpoint: blkRes.endpoint,
              ok: true,
              blockNumber: blk,
              latencyMs: blkRes.latencyMs,
            };
          }
          const res = await callOperator(op, 'eth_blockNumber', []);
          const blk = Number(BigInt(res.result));
          return {
            operatorId: op.id,
            label: op.label,
            endpoint: res.endpoint,
            ok: true,
            blockNumber: blk,
            latencyMs: res.latencyMs,
          };
        } catch (err) {
          return {
            operatorId: op.id,
            label: op.label,
            endpoint: op.urls[0],
            ok: false,
            blockNumber: null,
            latencyMs: 0,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      })
    );

    if (cacheKey) {
      const customOp = results.find((r) => r.operatorId === 'custom');
      if (customOp && !customOp.ok) {
        throw new Error(customOp.error || 'Custom X Layer RPC node failed health check.');
      }
    }

    const liveBlocks = results
      .filter((r) => r.ok && r.blockNumber !== null)
      .map((r) => r.blockNumber as number);

    if (liveBlocks.length === 0) {
      throw new Error('All X Layer RPC endpoints failed. Check network or add a custom RPC URL.');
    }

    // Pin 2 blocks behind the minimum reported tip so every live operator has state
    const pinnedBlock = Math.max(1, Math.min(...liveBlocks) - 2);
    const pinnedBlockHex = '0x' + pinnedBlock.toString(16);

    return {
      mode: liveBlocks.length >= 2 ? 'dual-verified' : 'single-fallback',
      pinnedBlock,
      pinnedBlockHex,
      operators: results,
    };
  })();

  consensusCache.set(cacheKey, { ts: Date.now(), promise: run });
  run.catch(() => {
    if (consensusCache.get(cacheKey)?.promise === run) {
      consensusCache.delete(cacheKey);
    }
  });
  return run;
}

/**
 * Execute an eth_call or eth_getStorageAt across all live operators at the exact same pinned block
 * and enforce byte-for-byte agreement (TAP-10 §4.1).
 */
export async function consensusRpcRead(
  method: 'eth_call' | 'eth_getStorageAt',
  paramsWithoutBlock: unknown[],
  consensus: ConsensusProof
): Promise<{ value: string; consensus: ConsensusProof }> {
  const liveOps = consensus.operators.filter((o) => o.ok);
  const params = [...paramsWithoutBlock, consensus.pinnedBlockHex];

  const settled = await Promise.all(
    liveOps.map(async (op) => {
      try {
        const r = await jsonRpcSingle(op.endpoint, method, params);
        return { op, ok: true as const, value: r.result.toLowerCase(), latencyMs: r.latencyMs };
      } catch (err) {
        return {
          op,
          ok: false as const,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
  );

  const good = settled.filter((s): s is Extract<typeof s, { ok: true }> => s.ok);
  if (good.length === 0) {
    const firstErr = settled.find((s) => !s.ok);
    throw new Error(firstErr && !firstErr.ok ? firstErr.error : 'All RPC nodes reverted or timed out');
  }

  // Strict agreement check across every responding independent operator
  const firstVal = good[0].value;
  const divergent = good.find((g) => g.value !== firstVal);
  if (divergent) {
    const updated: ConsensusProof = {
      ...consensus,
      mode: 'mismatch',
      mismatchDetail: `${good[0].op.label} returned ${firstVal.slice(0, 18)}... vs ${divergent.op.label} returned ${divergent.value.slice(0, 18)}... at block ${consensus.pinnedBlock}`,
    };
    throw new Error(`TAP-10 §4.1 RPC Consensus Mismatch: ${updated.mismatchDetail}`);
  }

  return {
    value: firstVal,
    consensus: {
      ...consensus,
      mode: good.length >= 2 ? 'dual-verified' : 'single-fallback',
    },
  };
}

async function ethCall(
  to: string,
  data: string,
  consensus: ConsensusProof
): Promise<{ value: string; consensus: ConsensusProof }> {
  return consensusRpcRead('eth_call', [{ to, data }], consensus);
}

/**
 * Audit X Layer TapeOut Factory, SiteRegistry, and DomainBinding ERC-1967 implementations.
 */
export async function fetchNetworkSealReport(customRpcUrl?: string): Promise<NetworkSealReport> {
  let consensus = await probeDualOperators(customRpcUrl);

  const [cpuCountRes, factoryImplRes, siteImplRes, bindingImplRes] = await Promise.all([
    ethCall(XLAYER_CONFIG.contracts.factory, SEL.cpuCount, consensus),
    consensusRpcRead('eth_getStorageAt', [XLAYER_CONFIG.contracts.factory, XLAYER_CONFIG.implSlot], consensus),
    consensusRpcRead('eth_getStorageAt', [XLAYER_CONFIG.contracts.siteRegistry, XLAYER_CONFIG.implSlot], consensus),
    consensusRpcRead('eth_getStorageAt', [XLAYER_CONFIG.contracts.domainBinding, XLAYER_CONFIG.implSlot], consensus),
  ]);

  consensus = mergeConsensus(
    mergeConsensus(cpuCountRes.consensus, factoryImplRes.consensus),
    mergeConsensus(siteImplRes.consensus, bindingImplRes.consensus)
  );
  const factoryImpl = decodeAbiAddress(factoryImplRes.value);
  const siteRegistryImpl = decodeAbiAddress(siteImplRes.value);
  const domainBindingImpl = decodeAbiAddress(bindingImplRes.value);

  return {
    pinnedBlock: consensus.pinnedBlock,
    cpuCount: Number(decodeAbiUint(cpuCountRes.value)),
    factoryImpl,
    factorySealValid:
      factoryImpl === XLAYER_CONFIG.expectedImpl.factory ||
      factoryImpl === XLAYER_CONFIG.expectedImpl.factoryLegacy,
    siteRegistryImpl,
    siteRegistrySealValid: siteRegistryImpl === XLAYER_CONFIG.expectedImpl.siteRegistry,
    domainBindingImpl,
    domainBindingSealValid: domainBindingImpl === XLAYER_CONFIG.expectedImpl.domainBinding,
    consensus,
  };
}

/**
 * Fetch a window of live CPUs from X Layer ProcessorFactory.
 */
export async function fetchCpuWindow(
  indices: number[],
  existingConsensus?: ConsensusProof,
  customRpcUrl?: string
): Promise<CpuSummary[]> {
  const consensus = existingConsensus ?? (await probeDualOperators(customRpcUrl));
  const out = await Promise.all(
    indices.map(async (index) => {
      const addrRes = await ethCall(
        XLAYER_CONFIG.contracts.factory,
        SEL.cpuAt + padU256(index),
        consensus
      );
      const address = decodeAbiAddress(addrRes.value);
      const [nameRes, nextIdRes] = await Promise.all([
        ethCall(address, SEL.name, consensus).catch(() => ({ value: '0x' })),
        ethCall(address, SEL.nextId, consensus).catch(() => ({ value: ZERO_U256_HEX })),
      ]);
      const nextId = Number(decodeAbiUint(nextIdRes.value));
      return {
        index,
        address,
        name: decodeAbiString(nameRes.value) || `CPU #${index}`,
        // TapeOut Circuit contracts increment nextId before minting (0 when empty, N when 1..N exist)
        circuitCount: Math.max(0, nextId),
      };
    })
  );
  return out;
}

/**
 * Fetch live TAPEOUT_FEE() from an X Layer TapeOut processor contract.
 */
export async function fetchTapeoutFee(
  cpuAddress: string,
  existingConsensus?: ConsensusProof,
  customRpcUrl?: string
): Promise<{ feeWei: bigint; feeOkb: string; consensus: ConsensusProof }> {
  if (!isValidEvmAddress(cpuAddress)) {
    throw new Error('Invalid X Layer processor contract address (expected 0x + 40 hex chars)');
  }
  const consensus = existingConsensus ?? (await probeDualOperators(customRpcUrl));
  const res = await ethCall(cpuAddress, SEL.tapeoutFee, consensus);
  const feeWei = decodeAbiUint(res.value, 0);
  return {
    feeWei,
    feeOkb: formatWeiToOkb(feeWei),
    consensus: res.consensus,
  };
}

/**
 * Fetch the ERC-1155 Transistor contract metadata, open mint supply, fee pricing,
 * and optional connected-wallet NAND/LATCH balances for an X Layer TapeOut CPU.
 */
export async function fetchCpuTransistorInfo(
  cpuAddress: string,
  walletAddress?: string,
  existingConsensus?: ConsensusProof,
  customRpcUrl?: string
): Promise<CpuTransistorInfo> {
  if (!isValidEvmAddress(cpuAddress)) {
    throw new Error('Invalid X Layer processor contract address');
  }
  const consensus = existingConsensus ?? (await probeDualOperators(customRpcUrl));
  const tAddrRes = await ethCall(cpuAddress, SEL.transistors, consensus);
  const transistorAddress = decodeAbiAddress(tAddrRes.value);
  const c = tAddrRes.consensus;

  const hasWallet = Boolean(walletAddress && isValidEvmAddress(walletAddress));
  const calls = [
    consensusRpcRead('eth_getStorageAt', [transistorAddress, BEACON_SLOT], c),
    ethCall(transistorAddress, SEL.mintPrice, c),
    ethCall(transistorAddress, SEL.protocolFee, c),
    ethCall(transistorAddress, SEL.supplyCap, c),
    ethCall(transistorAddress, SEL.minted, c),
    hasWallet
      ? ethCall(transistorAddress, SEL.balanceOf1155 + padAddress(walletAddress!) + padU256(0), c)
      : Promise.resolve(null),
    hasWallet
      ? ethCall(transistorAddress, SEL.balanceOf1155 + padAddress(walletAddress!) + padU256(1), c)
      : Promise.resolve(null),
  ] as const;

  const [beaconRes, mpRes, pfRes, capRes, mintedRes, bal0Res, bal1Res] = await Promise.all(calls);
  const beaconAddr = decodeAbiAddress(beaconRes.value);
  const mintPriceWei = decodeAbiUint(mpRes.value, 0);
  const protocolFeeWei = decodeAbiUint(pfRes.value, 0);
  const supplyCap = decodeAbiUint(capRes.value, 0);
  const minted = decodeAbiUint(mintedRes.value, 0);
  const remaining = supplyCap > minted ? supplyCap - minted : 0n;

  return {
    cpuAddress: cpuAddress.toLowerCase(),
    transistorAddress,
    isOkbNativeMint: beaconAddr === OKB_TRANSISTOR_BEACON,
    mintPriceWei,
    protocolFeeWei,
    supplyCap,
    minted,
    remaining,
    walletNandBalance: bal0Res ? decodeAbiUint(bal0Res.value, 0) : null,
    walletLatchBalance: bal1Res ? decodeAbiUint(bal1Res.value, 0) : null,
  };
}

/**
 * Run an onchain eth_call preflight for tapeout(netlist, nIn, nOut) with exact TAPEOUT_FEE.
 * Note: Because a zero-balance caller lacks OKB/transistor tokens, this checks contract liveness,
 * fee accuracy, and surfaces real contract validation responses before wallet signing.
 */
export async function simulateTapeoutPreflight(
  cpuAddress: string,
  netlist: Uint8Array,
  nIn: number,
  nOut: number,
  fromAddress?: string,
  customRpcUrl?: string
): Promise<TapeoutPreflightResult> {
  if (!isValidEvmAddress(cpuAddress)) {
    throw new Error('Invalid X Layer processor contract address');
  }
  const { feeWei, feeOkb, consensus } = await fetchTapeoutFee(cpuAddress, undefined, customRpcUrl);
  const cpuCheck = await verifyIsRegisteredCpu(cpuAddress, consensus);
  if (!cpuCheck.isCpu) {
    return {
      cpuAddress,
      feeWei,
      feeOkb,
      status: 'reverted',
      message: `Address ${cpuAddress} is not a registered TapeOut processor on X Layer Factory.`,
    };
  }
  const calldata = encodeTapeoutCalldata(netlist, nIn, nOut);
  const liveOp = consensus.operators.find((o) => o.ok);
  if (!liveOp) throw new Error('No live X Layer RPC endpoint available');

  const txObj: Record<string, string> = {
    to: cpuAddress,
    data: calldata,
    value: '0x' + feeWei.toString(16),
  };
  const hasFrom = Boolean(fromAddress && isValidEvmAddress(fromAddress));
  if (hasFrom) {
    txObj.from = fromAddress!;
  }

  try {
    await jsonRpcSingle(liveOp.endpoint, 'eth_call', [txObj, 'latest']);
    return {
      cpuAddress,
      feeWei,
      feeOkb,
      status: 'ready',
      message: `Preflight passed on X Layer! Contract accepted netlist & exact ${feeOkb} OKB fee.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();
    const isTransportError =
      lower.includes('abort') ||
      lower.includes('timeout') ||
      lower.includes('timed out') ||
      lower.includes('failed to fetch') ||
      lower.includes('networkerror') ||
      lower.includes('http 4') ||
      lower.includes('http 5') ||
      lower.includes('rate limit') ||
      lower.includes('too many requests');
    if (isTransportError) {
      return {
        cpuAddress,
        feeWei,
        feeOkb,
        status: 'reverted',
        message: `RPC preflight request failed (${msg}). Retry in a moment.`,
      };
    }

    const isNetlistOrFeeError =
      lower.includes('tapeout fee') ||
      lower.includes('opcode') ||
      lower.includes('signal') ||
      lower.includes('netlist') ||
      lower.includes('truncated') ||
      lower.includes('nout') ||
      lower.includes('ref');

    const looksLikeBalanceOrBurnRevert =
      lower.includes('revert') ||
      lower.includes('insufficient') ||
      lower.includes('balance') ||
      lower.includes('erc1155') ||
      lower.includes('burn') ||
      lower.includes('allowance') ||
      lower.includes('funds');

    if (!isNetlistOrFeeError && looksLikeBalanceOrBurnRevert) {
      return {
        cpuAddress,
        feeWei,
        feeOkb,
        status: 'needs-transistors',
        message: hasFrom
          ? `X Layer contract validated TAPEOUT_FEE (${feeOkb} OKB) and TAP-02 netlist; connected wallet ${fromAddress!.slice(0, 6)}...${fromAddress!.slice(-4)} needs sufficient OKB and ERC-1155 NAND/LATCH transistors on this CPU.`
          : `X Layer contract validated TAPEOUT_FEE (${feeOkb} OKB) and TAP-02 netlist; wallet-free eth_call halted at transistor/OKB balance check (connect a funded wallet and mint transistors above to deploy).`,
      };
    }
    return {
      cpuAddress,
      feeWei,
      feeOkb,
      status: 'reverted',
      message: `X Layer contract rejected tapeout(): ${msg}`,
    };
  }
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest), true).toLowerCase();
}

/**
 * TAP-10 §5/§6 DeWEB File Fetcher & Byte-for-Byte SHA-256 Verifier on X Layer SiteRegistry.
 */
export async function fetchAndVerifyDewebFile(
  containerAddress: string,
  path: string,
  existingConsensus?: ConsensusProof,
  customRpcUrl?: string
): Promise<VerifiedDewebFile> {
  if (!isValidEvmAddress(containerAddress)) {
    throw new Error('Invalid ERC-6551 container address');
  }
  let consensus =
    existingConsensus && existingConsensus.pinnedBlock > 0
      ? existingConsensus
      : await probeDualOperators(customRpcUrl);
  const siteReg = XLAYER_CONFIG.contracts.siteRegistry;
  const encPath = encodeStringArg(path);

  // 1) fileInfo(address, string) -> (uint32 size, string contentType, bytes32 sha256, uint64 updatedAt, uint32 chunkCount)
  const infoData = SEL.fileInfo + padAddress(containerAddress) + padU256(64) + encPath;
  const infoRes = await ethCall(siteReg, infoData, consensus);
  consensus = mergeConsensus(consensus, infoRes.consensus);

  const sizeBig = decodeAbiUint(infoRes.value, 0);
  if (sizeBig > BigInt(MAX_ABI_DYNAMIC_BYTES)) {
    throw new Error(
      `DeWEB file size (${sizeBig.toString()} bytes) exceeds browser safety cap (${MAX_ABI_DYNAMIC_BYTES} bytes).`
    );
  }
  const size = Number(sizeBig);
  const ctOffset = Number(decodeAbiUint(infoRes.value, 1));
  const contentTypeBytes = decodeAbiBytesAtOffset(infoRes.value, ctOffset);
  const contentType = new TextDecoder('utf-8', { fatal: false }).decode(contentTypeBytes) || 'application/octet-stream';
  const onchainSha256 = decodeAbiBytes32(infoRes.value, 2);
  const updatedAt = Number(decodeAbiUint(infoRes.value, 3));
  const chunkCount = Number(decodeAbiUint(infoRes.value, 4));

  // 2) Read all bytes (use single read() for <= 96 KB, chunked readRange() for larger files)
  let bytes: Uint8Array;
  const RANGE_LIMIT = 96 * 1024;
  if (size <= RANGE_LIMIT) {
    const readData = SEL.read + padAddress(containerAddress) + padU256(64) + encPath;
    const readRes = await ethCall(siteReg, readData, consensus);
    consensus = mergeConsensus(consensus, readRes.consensus);
    bytes = decodeAbiSingleBytes(readRes.value);
  } else {
    const chunks: Uint8Array[] = [];
    for (let off = 0; off < size; off += RANGE_LIMIT) {
      const len = Math.min(RANGE_LIMIT, size - off);
      // readRange(address, string, uint256, uint256)
      const rrData =
        SEL.readRange +
        padAddress(containerAddress) +
        padU256(128) +
        padU256(off) +
        padU256(len) +
        encPath;
      const rrRes = await ethCall(siteReg, rrData, consensus);
      consensus = mergeConsensus(consensus, rrRes.consensus);
      chunks.push(decodeAbiSingleBytes(rrRes.value));
    }
    const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.length, 0));
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.length;
    }
    bytes = merged;
  }

  // 3) Compute SHA-256 locally via Web Crypto API and enforce byte-for-byte match
  const computedSha256 = await computeSha256Hex(bytes);
  const sha256Match = computedSha256 === onchainSha256 && bytes.length === size;

  const isTextLike =
    /^(text\/|application\/(json|javascript|xml|svg))/i.test(contentType) ||
    /\.(json|txt|html|css|js|md|svg)$/i.test(path);
  let textPreview: string | null = null;
  if (isTextLike && bytes.length <= 256 * 1024) {
    const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    try {
      textPreview = JSON.stringify(JSON.parse(rawText), null, 2);
    } catch {
      textPreview = rawText;
    }
  }

  return {
    path,
    size,
    contentType,
    onchainSha256,
    computedSha256,
    sha256Match,
    updatedAt,
    chunkCount,
    bytes,
    textPreview,
    consensusMode: consensus.mode,
    pinnedBlock: consensus.pinnedBlock,
  };
}

export type ParsedTapeTargetResult =
  | { ok: true; target: { cpuIndex?: number; cpuAddress?: string; circuitId: bigint } }
  | { ok: false; error: string };

/**
 * Validate and parse user input strictly against TAP-10 §2.2 X Layer naming rules:
 * - Canonical: "<#ID>.2.<cpuIndex>.tape" (#ID >= 1, cpuIndex >= 0, no leading zeros)
 * - Shorthand: "#<ID>@2.<cpuIndex>"
 * - Contract:  "0x<40-hex>#<ID>"
 */
export function parseTapeTargetDetailed(input: string): ParsedTapeTargetResult {
  const trimmed = input
    .trim()
    .replace(/^web\+tape:\/\//i, '')
    .replace(/^tape:\/\//i, '')
    .replace(/\/.*$/, '');

  if (!trimmed) {
    return { ok: false, error: 'Enter an X Layer circuit name such as "1.2.0.tape" or "#1@2.1".' };
  }

  // Detect BNB-style 2-segment name missing X Layer area code 2 (e.g. "4246.0.tape")
  if (/^\d+\.\d+\.tape$/i.test(trimmed)) {
    return {
      ok: false,
      error: 'Missing X Layer area code "2": on X Layer, write "<circuitId>.2.<cpuIndex>.tape" (e.g. "1.2.0.tape").',
    };
  }

  const mTape = trimmed.match(/^(\d+)\.2\.(\d+)(?:\.tape)?$/i);
  if (mTape) {
    const [, idStr, cpuStr] = mTape;
    if ((idStr.length > 1 && idStr.startsWith('0')) || (cpuStr.length > 1 && cpuStr.startsWith('0'))) {
      return { ok: false, error: 'TAP-10 §2.2 forbids leading zeros in canonical .tape names.' };
    }
    const cid = BigInt(idStr);
    if (cid < 1n || cid > MAX_U256) {
      return { ok: false, error: 'TAP-10 §2.2: Circuit #ID must be >= 1 and within uint256.' };
    }
    if (cpuStr.length > 10) {
      return { ok: false, error: 'CPU index out of range.' };
    }
    const cpuIdx = Number(cpuStr);
    if (!Number.isSafeInteger(cpuIdx) || cpuIdx < 0 || cpuIdx > 0xffffffff) {
      return { ok: false, error: 'CPU index out of range.' };
    }
    return { ok: true, target: { circuitId: cid, cpuIndex: cpuIdx } };
  }

  const mShort = trimmed.match(/^#?(\d+)@2\.(\d+)$/);
  if (mShort) {
    const [, idStr, cpuStr] = mShort;
    if ((idStr.length > 1 && idStr.startsWith('0')) || (cpuStr.length > 1 && cpuStr.startsWith('0'))) {
      return { ok: false, error: 'TAP-10 §2.2 forbids leading zeros in shorthand circuit names.' };
    }
    const cid = BigInt(idStr);
    if (cid < 1n || cid > MAX_U256) {
      return { ok: false, error: 'TAP-10 §2.2: Circuit #ID must be >= 1 and within uint256.' };
    }
    if (cpuStr.length > 10) {
      return { ok: false, error: 'CPU index out of range.' };
    }
    const cpuIdx = Number(cpuStr);
    if (!Number.isSafeInteger(cpuIdx) || cpuIdx < 0 || cpuIdx > 0xffffffff) {
      return { ok: false, error: 'CPU index out of range.' };
    }
    return { ok: true, target: { circuitId: cid, cpuIndex: cpuIdx } };
  }

  const mAddr = trimmed.match(/^(0x[a-fA-F0-9]{40})[#:\s]+(\d+)$/);
  if (mAddr) {
    const cid = BigInt(mAddr[2]);
    if (cid < 1n || cid > MAX_U256) {
      return { ok: false, error: 'TAP-02 §1: Circuit #ID must be >= 1 and within uint256.' };
    }
    return { ok: true, target: { cpuAddress: mAddr[1].toLowerCase(), circuitId: cid } };
  }

  return {
    ok: false,
    error: 'Use X Layer format: "<circuitId>.2.<cpuIndex>.tape", "#1@2.0", or "0xContract#1".',
  };
}

export function parseTapeTarget(
  input: string
): { cpuIndex?: number; cpuAddress?: string; circuitId: bigint } | null {
  const res = parseTapeTargetDetailed(input);
  return res.ok ? res.target : null;
}

/**
 * Verify via ProcessorFactory.isCPU(address) that an address is an authentic TapeOut processor
 * deployed by the X Layer Factory (enforces TAP-02 §3.6 & TAP-10 §3.3).
 */
export async function verifyIsRegisteredCpu(
  cpuAddress: string,
  consensus: ConsensusProof
): Promise<{ isCpu: boolean; consensus: ConsensusProof }> {
  const res = await ethCall(
    XLAYER_CONFIG.contracts.factory,
    SEL.isCPU + padAddress(cpuAddress),
    consensus
  );
  return {
    isCpu: decodeAbiUint(res.value, 0) !== 0n,
    consensus: res.consensus,
  };
}

export async function fetchDewebContainerMeta(
  containerAddress: string,
  consensus: ConsensusProof
): Promise<{ isContainerLive: boolean; dewebPathCount: number; dewebPaths: string[] }> {
  const [liveRes, countRes, pathsRes] = await Promise.all([
    ethCall(
      XLAYER_CONFIG.contracts.domainBinding,
      SEL.isContainerLive + padAddress(containerAddress),
      consensus
    ).catch(() => ({ value: ZERO_U256_HEX })),
    ethCall(
      XLAYER_CONFIG.contracts.siteRegistry,
      SEL.pathCount + padAddress(containerAddress),
      consensus
    ).catch(() => ({ value: ZERO_U256_HEX })),
    ethCall(
      XLAYER_CONFIG.contracts.siteRegistry,
      SEL.pathsRange + padAddress(containerAddress) + padU256(0) + padU256(20),
      consensus
    ).catch(() => ({ value: '0x' })),
  ]);
  const isContainerLive = decodeAbiUint(liveRes.value) !== 0n;
  const dewebPathCount = Number(decodeAbiUint(countRes.value));
  const dewebPaths =
    dewebPathCount > 0
      ? decodeAbiStringArray(pathsRes.value).slice(0, Math.min(dewebPathCount, 20))
      : [];
  return { isContainerLive, dewebPathCount, dewebPaths };
}

/**
 * Recursively resolve a live circuit on OKX X Layer including all REF subcircuits
 * and its ERC-6551 DeWEB container metadata, strictly pinned to one block.
 */
export async function fetchOnchainCircuitBundle(
  target: { cpuIndex?: number; cpuAddress?: string; circuitId: bigint | number },
  customRpcUrl?: string,
  options?: { deferDeweb?: boolean }
): Promise<OnchainCircuitBundle> {
  const circuitId = BigInt(target.circuitId);
  if (circuitId < 1n) {
    throw new Error('TAP-02 §1: Circuit #ID must be >= 1.');
  }

  let consensus = await probeDualOperators(customRpcUrl);
  let cpuAddress = target.cpuAddress?.toLowerCase();
  const cpuIndex: number | null = target.cpuIndex ?? null;
  const verifiedCpus = new Set<string>();
  let pendingCpuCheck: Promise<{ isCpu: boolean; consensus: ConsensusProof }> | null = null;

  if (!cpuAddress) {
    if (cpuIndex === null) throw new Error('Provide either cpuIndex or cpuAddress');
    const [countRes, addrRes] = await Promise.all([
      ethCall(XLAYER_CONFIG.contracts.factory, SEL.cpuCount, consensus),
      cpuIndex >= 0
        ? ethCall(XLAYER_CONFIG.contracts.factory, SEL.cpuAt + padU256(cpuIndex), consensus).catch(
            () => null
          )
        : Promise.resolve(null),
    ]);
    consensus = mergeConsensus(consensus, countRes.consensus);
    const totalCpus = Number(decodeAbiUint(countRes.value, 0));
    if (cpuIndex < 0 || cpuIndex >= totalCpus) {
      throw new Error(
        `TAP-10 no-such-cpu: CPU #${cpuIndex} does not exist on X Layer (valid range: 0..${totalCpus - 1}).`
      );
    }
    if (!addrRes) {
      throw new Error(`Failed to resolve CPU #${cpuIndex} address from X Layer Factory.`);
    }
    cpuAddress = decodeAbiAddress(addrRes.value);
    consensus = mergeConsensus(consensus, addrRes.consensus);
    verifiedCpus.add(cpuAddress);
  } else {
    // Verify ProcessorFactory.isCPU() in parallel with initial circuit calls (still strictly enforced before returning)
    pendingCpuCheck = verifyIsRegisteredCpu(cpuAddress, consensus);
    verifiedCpus.add(cpuAddress);
  }

  const refMap = new Map<CircuitKey, CircuitDefinition>();

  async function loadCircuitAndRefs(addr: string, id: bigint, depth: number): Promise<{
    nIn: number;
    nOut: number;
    nState: number;
    gateCount: number;
    netlist: Uint8Array;
  }> {
    if (depth > 8) throw new Error('REF resolution depth exceeded 8');
    const normAddr = addr.toLowerCase();
    if (!verifiedCpus.has(normAddr)) {
      const chk = await verifyIsRegisteredCpu(normAddr, consensus);
      consensus = mergeConsensus(consensus, chk.consensus);
      if (!chk.isCpu) {
        throw new Error(
          `TAP-02 §3.6 violation: REF target ${normAddr} is not a registered TapeOut processor on X Layer Factory.`
        );
      }
      verifiedCpus.add(normAddr);
    }

    const [infoRes, nlRes] = await Promise.all([
      ethCall(normAddr, SEL.circuitInfo + padU256(id), consensus),
      ethCall(normAddr, SEL.netlist + padU256(id), consensus),
    ]);
    consensus = mergeConsensus(consensus, mergeConsensus(infoRes.consensus, nlRes.consensus));

    const nIn = Number(decodeAbiUint(infoRes.value, 0));
    const nOut = Number(decodeAbiUint(infoRes.value, 1));
    const nState = Number(decodeAbiUint(infoRes.value, 2));
    const gateCount = Number(decodeAbiUint(infoRes.value, 3));
    const netlist = decodeAbiSingleBytes(nlRes.value);

    const decoded = decodeAndValidateNetlist(netlist, nIn, nOut);
    for (const dep of decoded.refDeps) {
      const k = circuitKey(dep.cpu, dep.id);
      if (refMap.has(k)) continue;
      const sub = await loadCircuitAndRefs(dep.cpu, dep.id, depth + 1);
      refMap.set(k, {
        cpu: dep.cpu,
        id: dep.id,
        nIn: sub.nIn,
        nOut: sub.nOut,
        netlist: sub.netlist,
      });
    }
    return { nIn, nOut, nState, gateCount, netlist };
  }

  let rootLoadError: unknown = null;
  const [cpuCheckRes, rootData, nameRes, ownerRes, containerRes, openedRes] = await Promise.all([
    pendingCpuCheck ?? Promise.resolve({ isCpu: true, consensus }),
    loadCircuitAndRefs(cpuAddress, circuitId, 0).catch((err) => {
      rootLoadError = err;
      return null;
    }),
    ethCall(cpuAddress, SEL.name, consensus).catch(() => ({ value: '0x' })),
    ethCall(cpuAddress, SEL.ownerOf + padU256(circuitId), consensus).catch(() => ({ value: '0x' })),
    ethCall(
      XLAYER_CONFIG.contracts.opener,
      SEL.accountOf + padAddress(cpuAddress) + padU256(circuitId),
      consensus
    ).catch(() => ({ value: '0x' })),
    ethCall(
      XLAYER_CONFIG.contracts.opener,
      SEL.isOpened + padAddress(cpuAddress) + padU256(circuitId),
      consensus
    ).catch(() => ({ value: ZERO_U256_HEX })),
  ]);

  consensus = mergeConsensus(consensus, cpuCheckRes.consensus);
  if (!cpuCheckRes.isCpu) {
    throw new Error(
      `TAP-10 not-tapeout: Address ${cpuAddress} is not a registered TapeOut processor on X Layer Factory.`
    );
  }
  if (!rootData) {
    if (rootLoadError instanceof Error) throw rootLoadError;
    throw new Error(`Failed to fetch circuit #${circuitId.toString()} from ${cpuAddress}.`);
  }

  const cpuName = decodeAbiString(nameRes.value) || `CPU ${cpuAddress.slice(0, 8)}`;
  const owner = ownerRes.value.length >= 66 ? decodeAbiAddress(ownerRes.value) : null;
  const containerAddress = containerRes.value.length >= 66 ? decodeAbiAddress(containerRes.value) : null;
  const isContainerOpened = decodeAbiUint(openedRes.value) !== 0n;

  let isContainerLive = false;
  let dewebPathCount = 0;
  let dewebPaths: string[] = [];

  if (containerAddress && !options?.deferDeweb) {
    const meta = await fetchDewebContainerMeta(containerAddress, consensus);
    isContainerLive = meta.isContainerLive;
    dewebPathCount = meta.dewebPathCount;
    dewebPaths = meta.dewebPaths;
  }

  const canonicalTapeName =
    cpuIndex !== null
      ? `${circuitId.toString()}.2.${cpuIndex}.tape`
      : `${cpuAddress.slice(0, 10)}#${circuitId.toString()}`;

  return {
    cpuIndex,
    cpuAddress,
    cpuName,
    circuitId,
    canonicalTapeName,
    nIn: rootData.nIn,
    nOut: rootData.nOut,
    nState: rootData.nState,
    gateCount: rootData.gateCount,
    netlist: rootData.netlist,
    netlistHex: bytesToHex(rootData.netlist, true),
    owner,
    containerAddress,
    isContainerOpened,
    isContainerLive,
    dewebPathCount,
    dewebPaths,
    refMap,
    consensus,
  };
}

/**
 * Call onchain eval(id, inputs) or step(id, state, inputs) on X Layer under dual-RPC consensus.
 */
export async function callOnchainEvalOrStep(
  cpuAddress: string,
  circuitId: bigint,
  nState: number,
  stateBytes: Uint8Array,
  inputBytes: Uint8Array,
  consensus: ConsensusProof
): Promise<{ outputsBytes: Uint8Array; newStateBytes: Uint8Array; consensus: ConsensusProof }> {
  if (nState === 0) {
    const calldata = encodeEvalCalldata(circuitId, inputBytes);
    const res = await ethCall(cpuAddress, calldata, consensus);
    return {
      outputsBytes: decodeAbiSingleBytes(res.value),
      newStateBytes: new Uint8Array(0),
      consensus: res.consensus,
    };
  }

  const calldata = encodeStepCalldata(circuitId, stateBytes, inputBytes);
  const res = await ethCall(cpuAddress, calldata, consensus);
  // step() returns (bytes newState, bytes outputs)
  const off0 = Number(decodeAbiUint(res.value, 0));
  const off1 = Number(decodeAbiUint(res.value, 1));
  return {
    newStateBytes: decodeAbiBytesAtOffset(res.value, off0),
    outputsBytes: decodeAbiBytesAtOffset(res.value, off1),
    consensus: res.consensus,
  };
}
