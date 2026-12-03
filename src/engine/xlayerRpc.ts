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
  // SiteRegistry & DomainBinding (TAP-10)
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
];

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

// --- Minimal Zero-Dependency ABI Encoders & Decoders ---

function padU256(val: bigint | number): string {
  const b = BigInt(val);
  if (b < 0n) throw new Error('Negative uint256');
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

function decodeAbiAddress(rawHex: string, wordIndex = 0): string {
  const clean = rawHex.replace(/^0x/, '');
  const word = clean.slice(wordIndex * 64, (wordIndex + 1) * 64);
  if (word.length < 64) return '0x0000000000000000000000000000000000000000';
  return '0x' + word.slice(24).toLowerCase();
}

function decodeAbiUint(rawHex: string, wordIndex = 0): bigint {
  const clean = rawHex.replace(/^0x/, '');
  const word = clean.slice(wordIndex * 64, (wordIndex + 1) * 64);
  if (!word) return 0n;
  return BigInt('0x' + word);
}

function decodeAbiBytesAtOffset(rawHex: string, byteOffset: number): Uint8Array {
  const clean = rawHex.replace(/^0x/, '');
  const charOff = byteOffset * 2;
  if (clean.length < charOff + 64) return new Uint8Array(0);
  const len = Number(BigInt('0x' + clean.slice(charOff, charOff + 64)));
  const dataHex = clean.slice(charOff + 64, charOff + 64 + len * 2);
  return hexToBytes(dataHex);
}

function decodeAbiSingleBytes(rawHex: string): Uint8Array {
  const offset = Number(decodeAbiUint(rawHex, 0));
  return decodeAbiBytesAtOffset(rawHex, offset);
}

function decodeAbiString(rawHex: string): string {
  try {
    const bytes = decodeAbiSingleBytes(rawHex);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function decodeAbiStringArray(rawHex: string): string[] {
  const clean = rawHex.replace(/^0x/, '');
  if (clean.length < 128) return [];
  const arrOffset = Number(decodeAbiUint(rawHex, 0));
  const arrChar = arrOffset * 2;
  const count = Number(BigInt('0x' + clean.slice(arrChar, arrChar + 64)));
  const out: string[] = [];
  const elemBase = arrChar + 64;
  for (let i = 0; i < Math.min(count, 64); i++) {
    const relOff = Number(BigInt('0x' + clean.slice(elemBase + i * 64, elemBase + (i + 1) * 64)));
    const strBytes = decodeAbiBytesAtOffset('0x' + clean.slice(elemBase), relOff);
    out.push(new TextDecoder().decode(strBytes));
  }
  return out;
}

// --- Low-Level JSON-RPC with Dual-Operator Consensus ---

async function jsonRpcSingle(
  url: string,
  method: string,
  params: unknown[],
  timeoutMs = 9000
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

async function callOperator(
  op: (typeof XLAYER_CONFIG.operators)[number],
  method: string,
  params: unknown[]
): Promise<{ endpoint: string; result: string; latencyMs: number }> {
  let lastErr: unknown = null;
  for (const url of op.urls) {
    try {
      const r = await jsonRpcSingle(url, method, params);
      return { endpoint: url, ...r };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/**
 * Pin a recent common block across OKX and dRPC independent operators (TAP-10 §4.2).
 */
export async function probeDualOperators(customRpcUrl?: string): Promise<ConsensusProof> {
  const ops = customRpcUrl
    ? [
        ...XLAYER_CONFIG.operators,
        { id: 'custom', label: 'Custom User RPC', urls: [customRpcUrl] },
      ]
    : [...XLAYER_CONFIG.operators];

  const results: OperatorProbeStatus[] = await Promise.all(
    ops.map(async (op) => {
      try {
        const res = await callOperator(op as (typeof XLAYER_CONFIG.operators)[number], 'eth_blockNumber', []);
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

  consensus = cpuCountRes.consensus;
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
  existingConsensus?: ConsensusProof
): Promise<CpuSummary[]> {
  const consensus = existingConsensus ?? (await probeDualOperators());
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
        ethCall(address, SEL.nextId, consensus).catch(() => ({ value: '0x0' })),
      ]);
      const nextId = Number(decodeAbiUint(nextIdRes.value));
      return {
        index,
        address,
        name: decodeAbiString(nameRes.value) || `CPU #${index}`,
        circuitCount: Math.max(0, nextId - 1),
      };
    })
  );
  return out;
}

/**
 * Parse user input like "1.2.1.tape", "#1@2.1", "cpu=1 id=1", or "0x...#1".
 */
export function parseTapeTarget(
  input: string
): { cpuIndex?: number; cpuAddress?: string; circuitId: bigint } | null {
  const trimmed = input.trim().replace(/^web\+tape:\/\//i, '').replace(/^tape:\/\//i, '').replace(/\/.*$/, '');
  // Canonical X Layer format: <#ID>.2.<cpuIndex>.tape
  const mTape = trimmed.match(/^(\d+)\.2\.(\d+)(?:\.tape)?$/i);
  if (mTape) {
    return { circuitId: BigInt(mTape[1]), cpuIndex: Number(mTape[2]) };
  }
  // Shorthand #ID@2.cpuIndex
  const mShort = trimmed.match(/^#?(\d+)@2\.(\d+)$/);
  if (mShort) {
    return { circuitId: BigInt(mShort[1]), cpuIndex: Number(mShort[2]) };
  }
  // Direct contract#id
  const mAddr = trimmed.match(/^(0x[a-fA-F0-9]{40})[#:\s]+(\d+)$/);
  if (mAddr) {
    return { cpuAddress: mAddr[1].toLowerCase(), circuitId: BigInt(mAddr[2]) };
  }
  return null;
}

/**
 * Recursively resolve a live circuit on OKX X Layer including all REF subcircuits
 * and its ERC-6551 DeWEB container metadata, strictly pinned to one block.
 */
export async function fetchOnchainCircuitBundle(
  target: { cpuIndex?: number; cpuAddress?: string; circuitId: bigint | number },
  customRpcUrl?: string
): Promise<OnchainCircuitBundle> {
  let consensus = await probeDualOperators(customRpcUrl);
  const circuitId = BigInt(target.circuitId);

  let cpuAddress = target.cpuAddress?.toLowerCase();
  let cpuIndex: number | null = target.cpuIndex ?? null;

  if (!cpuAddress) {
    if (cpuIndex === null) throw new Error('Provide either cpuIndex or cpuAddress');
    const addrRes = await ethCall(
      XLAYER_CONFIG.contracts.factory,
      SEL.cpuAt + padU256(cpuIndex),
      consensus
    );
    cpuAddress = decodeAbiAddress(addrRes.value);
    consensus = addrRes.consensus;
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
    const [infoRes, nlRes] = await Promise.all([
      ethCall(addr, SEL.circuitInfo + padU256(id), consensus),
      ethCall(addr, SEL.netlist + padU256(id), consensus),
    ]);
    consensus = infoRes.consensus;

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

  const [rootData, nameRes, ownerRes, containerRes, openedRes] = await Promise.all([
    loadCircuitAndRefs(cpuAddress, circuitId, 0),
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
    ).catch(() => ({ value: '0x0' })),
  ]);

  const cpuName = decodeAbiString(nameRes.value) || `CPU ${cpuAddress.slice(0, 8)}`;
  const owner = ownerRes.value.length >= 66 ? decodeAbiAddress(ownerRes.value) : null;
  const containerAddress = containerRes.value.length >= 66 ? decodeAbiAddress(containerRes.value) : null;
  const isContainerOpened = decodeAbiUint(openedRes.value) !== 0n;

  let isContainerLive = false;
  let dewebPathCount = 0;
  let dewebPaths: string[] = [];

  if (containerAddress) {
    const [liveRes, countRes] = await Promise.all([
      ethCall(
        XLAYER_CONFIG.contracts.domainBinding,
        SEL.isContainerLive + padAddress(containerAddress),
        consensus
      ).catch(() => ({ value: '0x0' })),
      ethCall(
        XLAYER_CONFIG.contracts.siteRegistry,
        SEL.pathCount + padAddress(containerAddress),
        consensus
      ).catch(() => ({ value: '0x0' })),
    ]);
    isContainerLive = decodeAbiUint(liveRes.value) !== 0n;
    dewebPathCount = Number(decodeAbiUint(countRes.value));

    if (dewebPathCount > 0) {
      const pathsRes = await ethCall(
        XLAYER_CONFIG.contracts.siteRegistry,
        SEL.pathsRange + padAddress(containerAddress) + padU256(0) + padU256(Math.min(dewebPathCount, 20)),
        consensus
      ).catch(() => ({ value: '0x' }));
      dewebPaths = decodeAbiStringArray(pathsRes.value);
    }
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
