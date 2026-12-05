/**
 * TAP-02: Circuit Netlist Format and Evaluation Semantics
 * Strict TypeScript implementation aligned byte-for-byte with TapeOut Protocol TAP-02.
 *
 * Opcodes (big-endian multi-byte ints, LSB-first bit vectors):
 *   0x00 NAND  : a:u24 b:u24 (7 bytes) -> 1 signal: NOT(a AND b)
 *   0x01 LATCH : d:u24 (4 bytes) -> 1 signal: previous state bit; newState bit = s[d]
 *   0x02 REF   : cpu:20B, id:u64, nIns:u8, nOuts:u8, ins:u24[nIns] (31 + 3*nIns bytes) -> nOuts signals
 */

export const OP_NAND = 0x00;
export const OP_LATCH = 0x01;
export const OP_REF = 0x02;

export const MAX_IO = 65_536;
export const MAX_SIGNALS = 1 << 24;
export const MAX_STATE_BITS = 1 << 24;
export const MAX_GATES = 0xffffffff;
export const DEFAULT_MAX_REF_DEPTH = 16;
export const DEFAULT_MAX_EVAL_GATES = 250_000;

export type NandElement = {
  op: 'NAND';
  index: number;
  offset: number;
  a: number;
  b: number;
  outSignal: number;
};

export type LatchElement = {
  op: 'LATCH';
  index: number;
  offset: number;
  d: number;
  outSignal: number;
  stateBitIndex: number;
};

export type RefElement = {
  op: 'REF';
  index: number;
  offset: number;
  cpu: string; // lowercase 0x...40 hex
  id: bigint;
  nIns: number;
  nOuts: number;
  ins: number[];
  firstOutSignal: number;
};

export type NetlistElement = NandElement | LatchElement | RefElement;

export type CircuitKey = string; // `${cpu.toLowerCase()}:${id.toString()}`

export interface CircuitDefinition {
  cpu?: string;
  id?: bigint;
  nIn: number;
  nOut: number;
  netlist: Uint8Array;
  elements?: NetlistElement[];
}

export interface ValidationIssue {
  rule: string;
  severity: 'error' | 'warning';
  elementIndex?: number;
  offset?: number;
  message: string;
}

export interface DecodedNetlist {
  nIn: number;
  nOut: number;
  elements: NetlistElement[];
  totalSignals: number;
  localNandCount: number;
  localLatchCount: number;
  localRefCount: number;
  byteLength: number;
  refDeps: Array<{ cpu: string; id: bigint; nIns: number; nOuts: number }>;
  issues: ValidationIssue[];
  valid: boolean;
}

export interface ResolvedCircuitStats {
  totalGates: number;
  totalStateBits: number;
  maxDepth: number;
  refKeys: CircuitKey[];
}

export interface EvalBeatResult {
  outputs: number[]; // length nOut, each 0 or 1
  newState: number[]; // length nState, each 0 or 1
  signals: number[]; // all local signals for top-level visualization
  outputsBytes: Uint8Array;
  newStateBytes: Uint8Array;
}

export function circuitKey(cpu: string, id: bigint | number | string): CircuitKey {
  return `${cpu.toLowerCase()}:${BigInt(id).toString()}`;
}

const MAX_HEX_BYTES = 8 * 1024 * 1024; // 8 MB DoS guard against malicious RPC payloads

export function hexToBytes(hex: string): Uint8Array {
  if (typeof hex !== 'string') {
    throw new Error('Expected hex string');
  }
  const clean = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex;
  if (clean.length === 0) return new Uint8Array(0);
  if (clean.length % 2 !== 0) {
    throw new Error(`Odd-length hex string (${clean.length} chars)`);
  }
  if (!/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Hex string contains non-hexadecimal characters');
  }
  const byteLen = clean.length / 2;
  if (byteLen > MAX_HEX_BYTES) {
    throw new Error(`Hex payload (${byteLen} bytes) exceeds safety cap (${MAX_HEX_BYTES})`);
  }
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array, prefix = true): string {
  let s = prefix ? '0x' : '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

function readU24BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function readU64BE(bytes: Uint8Array, offset: number): bigint {
  let val = 0n;
  for (let i = 0; i < 8; i++) {
    val = (val << 8n) | BigInt(bytes[offset + i]);
  }
  return val;
}

function writeU24BE(out: number[], value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffff) {
    throw new Error(`u24 out of range: ${value}`);
  }
  out.push((value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff);
}

function writeU64BE(out: number[], value: bigint): void {
  if (value < 0n || value > 0xffffffffffffffffn) {
    throw new Error(`u64 out of range: ${value.toString()}`);
  }
  for (let shift = 56n; shift >= 0n; shift -= 8n) {
    out.push(Number((value >> shift) & 0xffn));
  }
}

/**
 * TAP-02 §5 LSB-first bit packing: bit i is bit (i % 8) of byte floor(i / 8).
 */
export function packBitsLSB(bits: readonly number[]): Uint8Array {
  const byteLen = Math.ceil(bits.length / 8);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] & 1) {
      out[i >> 3] |= 1 << (i & 7);
    }
  }
  return out;
}

/**
 * TAP-02 §5 lenient unpacking: out-of-range bits read as 0, trailing high bits ignored.
 */
export function unpackBitsLSB(bytes: Uint8Array, count: number): number[] {
  const bits = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const byteIdx = i >> 3;
    bits[i] = byteIdx < bytes.length ? (bytes[byteIdx] >> (i & 7)) & 1 : 0;
  }
  return bits;
}

/**
 * Encode structured elements back into TAP-02 wire bytes.
 */
export function encodeNetlist(
  elements: Array<
    | { op: 'NAND'; a: number; b: number }
    | { op: 'LATCH'; d: number }
    | { op: 'REF'; cpu: string; id: bigint; nIns: number; nOuts: number; ins: number[] }
  >
): Uint8Array {
  const out: number[] = [];
  for (const el of elements) {
    if (el.op === 'NAND') {
      out.push(OP_NAND);
      writeU24BE(out, el.a);
      writeU24BE(out, el.b);
    } else if (el.op === 'LATCH') {
      out.push(OP_LATCH);
      writeU24BE(out, el.d);
    } else {
      out.push(OP_REF);
      const addrBytes = hexToBytes(el.cpu);
      if (addrBytes.length !== 20) {
        throw new Error(`REF cpu address must be 20 bytes: ${el.cpu}`);
      }
      for (let i = 0; i < 20; i++) out.push(addrBytes[i]);
      writeU64BE(out, el.id);
      if (!Number.isInteger(el.nIns) || el.nIns < 0 || el.nIns > 255) {
        throw new Error(`REF nIns out of u8 range (0..255): ${el.nIns}`);
      }
      if (!Number.isInteger(el.nOuts) || el.nOuts < 1 || el.nOuts > 255) {
        throw new Error(`REF nOuts out of u8 range (1..255): ${el.nOuts}`);
      }
      out.push(el.nIns, el.nOuts);
      if (el.ins.length !== el.nIns) {
        throw new Error(`REF ins length (${el.ins.length}) != nIns (${el.nIns})`);
      }
      for (const s of el.ins) writeU24BE(out, s);
    }
  }
  return new Uint8Array(out);
}

/**
 * Decode and statically audit a TAP-02 netlist against §2 and §3 Rules 1-5 and 8.
 * (Rules 6-7 involving REF targets are checked when external circuits are resolved.)
 */
export function decodeAndValidateNetlist(
  netlist: Uint8Array,
  nIn: number,
  nOut: number
): DecodedNetlist {
  const issues: ValidationIssue[] = [];
  const elements: NetlistElement[] = [];
  const refDeps: Array<{ cpu: string; id: bigint; nIns: number; nOuts: number }> = [];

  // Rule 2: nIn <= 65536 and 1 <= nOut <= 65536
  if (!Number.isInteger(nIn) || nIn < 0 || nIn > MAX_IO) {
    issues.push({
      rule: 'TAP-02 §3.2',
      severity: 'error',
      message: `Invalid nIn=${nIn}; must satisfy 0 <= nIn <= ${MAX_IO}.`,
    });
  }
  if (!Number.isInteger(nOut) || nOut < 1 || nOut > MAX_IO) {
    issues.push({
      rule: 'TAP-02 §3.2',
      severity: 'error',
      message: `Invalid nOut=${nOut}; must satisfy 1 <= nOut <= ${MAX_IO}.`,
    });
  }

  let offset = 0;
  let nextSignal = 2 + Math.max(0, nIn);
  let localNandCount = 0;
  let localLatchCount = 0;
  let localRefCount = 0;
  let idx = 0;

  while (offset < netlist.length) {
    const op = netlist[offset];
    if (op === OP_NAND) {
      if (offset + 7 > netlist.length) {
        issues.push({
          rule: 'TAP-02 §3.1',
          severity: 'error',
          elementIndex: idx,
          offset,
          message: `Truncated NAND record at byte ${offset} (need 7 bytes, have ${netlist.length - offset}).`,
        });
        break;
      }
      const a = readU24BE(netlist, offset + 1);
      const b = readU24BE(netlist, offset + 4);
      const outSignal = nextSignal;
      if (a >= outSignal || b >= outSignal) {
        issues.push({
          rule: 'TAP-02 §3.4',
          severity: 'error',
          elementIndex: idx,
          offset,
          message: `NAND #${idx} references future/self signal (a=${a}, b=${b}, out=${outSignal}).`,
        });
      }
      elements.push({ op: 'NAND', index: idx, offset, a, b, outSignal });
      localNandCount++;
      nextSignal += 1;
      offset += 7;
    } else if (op === OP_LATCH) {
      if (offset + 4 > netlist.length) {
        issues.push({
          rule: 'TAP-02 §3.1',
          severity: 'error',
          elementIndex: idx,
          offset,
          message: `Truncated LATCH record at byte ${offset} (need 4 bytes, have ${netlist.length - offset}).`,
        });
        break;
      }
      const d = readU24BE(netlist, offset + 1);
      const outSignal = nextSignal;
      elements.push({
        op: 'LATCH',
        index: idx,
        offset,
        d,
        outSignal,
        stateBitIndex: localLatchCount,
      });
      localLatchCount++;
      nextSignal += 1;
      offset += 4;
    } else if (op === OP_REF) {
      // Header before ins is 1 + 20 + 8 + 1 + 1 = 31 bytes
      if (offset + 31 > netlist.length) {
        issues.push({
          rule: 'TAP-02 §3.1',
          severity: 'error',
          elementIndex: idx,
          offset,
          message: `Truncated REF header at byte ${offset} (need 31 bytes, have ${netlist.length - offset}).`,
        });
        break;
      }
      const cpuBytes = netlist.subarray(offset + 1, offset + 21);
      const cpu = bytesToHex(cpuBytes, true).toLowerCase();
      const id = readU64BE(netlist, offset + 21);
      const nIns = netlist[offset + 29];
      const nOuts = netlist[offset + 30];
      const recLen = 31 + 3 * nIns;
      if (offset + recLen > netlist.length) {
        issues.push({
          rule: 'TAP-02 §3.1',
          severity: 'error',
          elementIndex: idx,
          offset,
          message: `Truncated REF inputs at byte ${offset} (need ${recLen} bytes, have ${netlist.length - offset}).`,
        });
        break;
      }
      if (nOuts === 0) {
        issues.push({
          rule: 'TAP-02 §3.6',
          severity: 'error',
          elementIndex: idx,
          offset,
          message: `REF #${idx} declares nOuts=0, which violates TAP-02 §3.2/§3.6.`,
        });
      }
      const ins: number[] = new Array(nIns);
      const firstOutSignal = nextSignal;
      for (let i = 0; i < nIns; i++) {
        const s = readU24BE(netlist, offset + 31 + i * 3);
        ins[i] = s;
        if (s >= firstOutSignal) {
          issues.push({
            rule: 'TAP-02 §3.4',
            severity: 'error',
            elementIndex: idx,
            offset,
            message: `REF #${idx} input[${i}] references future/self signal (${s} >= ${firstOutSignal}).`,
          });
        }
      }
      elements.push({
        op: 'REF',
        index: idx,
        offset,
        cpu,
        id,
        nIns,
        nOuts,
        ins,
        firstOutSignal,
      });
      refDeps.push({ cpu, id, nIns, nOuts });
      localRefCount++;
      nextSignal += nOuts;
      offset += recLen;
    } else {
      issues.push({
        rule: 'TAP-02 §3.1',
        severity: 'error',
        elementIndex: idx,
        offset,
        message: `Unknown opcode 0x${op.toString(16).padStart(2, '0')} at byte ${offset}.`,
      });
      break;
    }

    if (nextSignal > MAX_SIGNALS) {
      issues.push({
        rule: 'TAP-02 §3.8',
        severity: 'error',
        elementIndex: idx,
        offset,
        message: `Total signal count exceeds 2^24 (${MAX_SIGNALS}).`,
      });
      break;
    }
    idx++;
  }

  const totalSignals = nextSignal;

  // Rule 3: outputs must come from elements (2 + nIn + nOut <= S)
  if (2 + nIn + nOut > totalSignals) {
    issues.push({
      rule: 'TAP-02 §3.3',
      severity: 'error',
      message: `Not enough element signals for nOut=${nOut}: produced ${totalSignals - (2 + nIn)} signals.`,
    });
  }

  // Rule 5: LATCH d < S (can reference backward or forward within totalSignals)
  for (const el of elements) {
    if (el.op === 'LATCH' && el.d >= totalSignals) {
      issues.push({
        rule: 'TAP-02 §3.5',
        severity: 'error',
        elementIndex: el.index,
        offset: el.offset,
        message: `LATCH #${el.index} feedback signal d=${el.d} >= totalSignals (${totalSignals}).`,
      });
    }
  }

  return {
    nIn,
    nOut,
    elements,
    totalSignals,
    localNandCount,
    localLatchCount,
    localRefCount,
    byteLength: netlist.length,
    refDeps,
    issues,
    valid: issues.every((i) => i.severity !== 'error'),
  };
}

/**
 * Compute recursive gate count, state bit count, and validate REF contracts/arities.
 */
export function analyzeCircuitTree(
  root: CircuitDefinition,
  refMap: Map<CircuitKey, CircuitDefinition>,
  limits: { maxDepth?: number; maxGates?: number } = {}
): { decoded: DecodedNetlist; stats: ResolvedCircuitStats; issues: ValidationIssue[] } {
  const maxDepth = limits.maxDepth ?? DEFAULT_MAX_REF_DEPTH;
  const maxGates = limits.maxGates ?? DEFAULT_MAX_EVAL_GATES;

  const decodedRoot = decodeAndValidateNetlist(root.netlist, root.nIn, root.nOut);
  const allIssues: ValidationIssue[] = [...decodedRoot.issues];
  const seenRefs = new Set<CircuitKey>();
  const subDecodedCache = new Map<CircuitKey, DecodedNetlist>();

  function walk(
    _def: CircuitDefinition,
    dec: DecodedNetlist,
    depth: number,
    stack: Set<CircuitKey>
  ): { gates: number; stateBits: number; maxD: number } {
    if (depth > maxDepth) {
      allIssues.push({
        rule: 'TAP-02 §7.1',
        severity: 'error',
        message: `REF nesting depth exceeded safety bound (${maxDepth}).`,
      });
      return { gates: 0, stateBits: 0, maxD: depth };
    }

    let gates = dec.localNandCount + dec.localLatchCount;
    let stateBits = dec.localLatchCount;
    let maxD = depth;

    for (const el of dec.elements) {
      if (el.op !== 'REF') continue;
      const key = circuitKey(el.cpu, el.id);
      seenRefs.add(key);

      if (stack.has(key)) {
        allIssues.push({
          rule: 'TAP-02 §3.6',
          severity: 'error',
          elementIndex: el.index,
          message: `Circular REF dependency detected on ${key}.`,
        });
        continue;
      }

      const sub = refMap.get(key);
      if (!sub) {
        allIssues.push({
          rule: 'TAP-02 §3.6',
          severity: 'error',
          elementIndex: el.index,
          message: `Missing REF target circuit ${key} in resolved dependency map.`,
        });
        continue;
      }

      if (sub.nIn !== el.nIns || sub.nOut !== el.nOuts) {
        allIssues.push({
          rule: 'TAP-02 §3.6',
          severity: 'error',
          elementIndex: el.index,
          message: `REF arity mismatch for ${key}: record expects (${el.nIns} in, ${el.nOuts} out), target has (${sub.nIn}, ${sub.nOut}).`,
        });
        continue;
      }

      let subDec = subDecodedCache.get(key);
      if (!subDec) {
        subDec = decodeAndValidateNetlist(sub.netlist, sub.nIn, sub.nOut);
        subDecodedCache.set(key, subDec);
      }
      if (!subDec.valid) {
        allIssues.push({
          rule: 'TAP-02 §3.6',
          severity: 'error',
          elementIndex: el.index,
          message: `Referenced subcircuit ${key} failed TAP-02 validation.`,
        });
      }

      const nextStack = new Set(stack);
      nextStack.add(key);
      const subRes = walk(sub, subDec, depth + 1, nextStack);
      gates += subRes.gates;
      stateBits += subRes.stateBits;
      if (subRes.maxD > maxD) maxD = subRes.maxD;

      if (gates > maxGates) {
        allIssues.push({
          rule: 'TAP-02 §7.1',
          severity: 'error',
          message: `Expanded gate count (${gates}) exceeded evaluator safety cap (${maxGates}).`,
        });
        break;
      }
      if (stateBits > MAX_STATE_BITS) {
        allIssues.push({
          rule: 'TAP-02 §3.7',
          severity: 'error',
          message: `Expanded state bits (${stateBits}) exceeded 2^24 limit.`,
        });
        break;
      }
    }

    return { gates, stateBits, maxD };
  }

  const rootStack = new Set<CircuitKey>();
  if (root.cpu && root.id !== undefined) {
    rootStack.add(circuitKey(root.cpu, root.id));
  }
  const treeRes = walk(root, decodedRoot, 0, rootStack);

  return {
    decoded: {
      ...decodedRoot,
      issues: allIssues,
      valid: allIssues.every((i) => i.severity !== 'error'),
    },
    stats: {
      totalGates: treeRes.gates,
      totalStateBits: treeRes.stateBits,
      maxDepth: treeRes.maxD,
      refKeys: Array.from(seenRefs),
    },
    issues: allIssues,
  };
}

/**
 * Evaluate one beat strictly following TAP-02 §4.
 */
export function evaluateOneBeat(
  root: CircuitDefinition,
  inputsBits: readonly number[],
  stateBits: readonly number[] = [],
  refMap: Map<CircuitKey, CircuitDefinition> = new Map(),
  limits: { maxDepth?: number; maxGates?: number } = {}
): EvalBeatResult {
  const analysis = analyzeCircuitTree(root, refMap, limits);
  if (!analysis.decoded.valid) {
    const firstErr = analysis.issues.find((i) => i.severity === 'error');
    throw new Error(firstErr ? `${firstErr.rule}: ${firstErr.message}` : 'Invalid TAP-02 netlist');
  }

  // Cache decoded subcircuits and their state widths
  const decCache = new Map<CircuitKey, DecodedNetlist>();
  const stateWidthCache = new Map<CircuitKey, number>();

  function getDecoded(def: CircuitDefinition): DecodedNetlist {
    if (def.cpu && def.id !== undefined) {
      const k = circuitKey(def.cpu, def.id);
      const hit = decCache.get(k);
      if (hit) return hit;
      const d = decodeAndValidateNetlist(def.netlist, def.nIn, def.nOut);
      decCache.set(k, d);
      return d;
    }
    return decodeAndValidateNetlist(def.netlist, def.nIn, def.nOut);
  }

  function getStateWidth(def: CircuitDefinition): number {
    const k = def.cpu && def.id !== undefined ? circuitKey(def.cpu, def.id) : null;
    if (k && stateWidthCache.has(k)) return stateWidthCache.get(k)!;
    const dec = getDecoded(def);
    let w = 0;
    for (const el of dec.elements) {
      if (el.op === 'LATCH') w += 1;
      else if (el.op === 'REF') {
        const sub = refMap.get(circuitKey(el.cpu, el.id))!;
        w += getStateWidth(sub);
      }
    }
    if (k) stateWidthCache.set(k, w);
    return w;
  }

  function evalNode(
    def: CircuitDefinition,
    inBits: readonly number[],
    stBits: readonly number[]
  ): { outputs: number[]; newState: number[]; signals: number[] } {
    const dec = getDecoded(def);
    const s = new Array<number>(dec.totalSignals).fill(0);
    s[0] = 0;
    s[1] = 1;
    for (let i = 0; i < def.nIn; i++) {
      s[2 + i] = i < inBits.length ? inBits[i] & 1 : 0;
    }

    const totalState = getStateWidth(def);
    const newState = new Array<number>(totalState).fill(0);
    const latchPatches: Array<{ statePos: number; dSignal: number }> = [];

    let stateCursor = 0;

    for (const el of dec.elements) {
      if (el.op === 'NAND') {
        s[el.outSignal] = 1 - (s[el.a] & s[el.b]);
      } else if (el.op === 'LATCH') {
        // Output is previous beat's state bit
        s[el.outSignal] = stateCursor < stBits.length ? stBits[stateCursor] & 1 : 0;
        latchPatches.push({ statePos: stateCursor, dSignal: el.d });
        stateCursor += 1;
      } else {
        const sub = refMap.get(circuitKey(el.cpu, el.id))!;
        const subStateLen = getStateWidth(sub);
        const subIn = el.ins.map((sigIdx) => s[sigIdx]);
        const subStateSlice = new Array<number>(subStateLen);
        for (let j = 0; j < subStateLen; j++) {
          const pos = stateCursor + j;
          subStateSlice[j] = pos < stBits.length ? stBits[pos] & 1 : 0;
        }
        const subOut = evalNode(sub, subIn, subStateSlice);
        for (let j = 0; j < el.nOuts; j++) {
          s[el.firstOutSignal + j] = subOut.outputs[j];
        }
        for (let j = 0; j < subStateLen; j++) {
          newState[stateCursor + j] = subOut.newState[j];
        }
        stateCursor += subStateLen;
      }
    }

    // Step 3: Commit LATCH d signals after all elements are evaluated (enables backward feedback!)
    for (const p of latchPatches) {
      newState[p.statePos] = s[p.dSignal] & 1;
    }

    const outputs = s.slice(dec.totalSignals - def.nOut, dec.totalSignals);
    return { outputs, newState, signals: s };
  }

  const res = evalNode(root, inputsBits, stateBits);
  return {
    outputs: res.outputs,
    newState: res.newState,
    signals: res.signals,
    outputsBytes: packBitsLSB(res.outputs),
    newStateBytes: packBitsLSB(res.newState),
  };
}

/**
 * Convenience wrapper operating directly on packed LSB-first bytes (mirrors contract eval/step).
 */
export function stepBytes(
  root: CircuitDefinition,
  stateBytes: Uint8Array,
  inputBytes: Uint8Array,
  refMap: Map<CircuitKey, CircuitDefinition> = new Map()
): EvalBeatResult {
  const analysis = analyzeCircuitTree(root, refMap);
  const inBits = unpackBitsLSB(inputBytes, root.nIn);
  const stBits = unpackBitsLSB(stateBytes, analysis.stats.totalStateBits);
  return evaluateOneBeat(root, inBits, stBits, refMap);
}
