/**
 * SiliconHDL -> TAP-02 Hardware Compiler
 *
 * Compiles human-readable combinational & sequential logic descriptions directly into
 * valid, canonical TAP-02 netlist bytes (0x00 NAND + 0x01 LATCH) ready for X Layer tapeout().
 *
 * Syntax example:
 *   # 4-bit Ripple Counter with Enable
 *   input en
 *   latch q0, q1, q2, q3
 *   next q0 = q0 ^ en
 *   next q1 = q1 ^ (en & q0)
 *   next q2 = q2 ^ (en & q0 & q1)
 *   next q3 = q3 ^ (en & q0 & q1 & q2)
 *   output out0 = q0
 *   output out1 = q1
 *   output out2 = q2
 *   output out3 = q3
 */

import {
  bytesToHex,
  CircuitDefinition,
  CircuitKey,
  circuitKey,
  decodeAndValidateNetlist,
  DecodedNetlist,
  encodeNetlist,
} from './tap02';
import { buildCuratedBootstrapBundles } from './curatedSnapshots';

export interface RefCatalogEntry {
  canonicalName: string;
  cpu: string;
  id: bigint;
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  netlist: Uint8Array;
  refMap?: Map<CircuitKey, CircuitDefinition>;
}

export interface ImportedRefTarget {
  alias: string;
  canonicalName: string;
  cpu: string;
  id: bigint;
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  callCount: number;
}

export interface CompiledCircuit {
  name: string;
  nIn: number;
  nOut: number;
  nState: number;
  inputNames: string[];
  outputNames: string[];
  latchNames: string[];
  netlist: Uint8Array;
  netlistHex: string;
  decoded: DecodedNetlist;
  nandCount: number;
  latchCount: number;
  refCount: number;
  refGatesReused: number;
  refMap: Map<CircuitKey, CircuitDefinition>;
  refTargets: ImportedRefTarget[];
  transistorsRequired: number;
  prunedGates: number;
}

export interface SiliconPreset {
  id: string;
  title: string;
  subtitle: string;
  category: 'Combinational' | 'Sequential' | 'Arithmetic' | 'Composable REF';
  source: string;
}

export function getBuiltinRefCatalog(): Map<string, RefCatalogEntry> {
  const bundles = buildCuratedBootstrapBundles();
  const catalog = new Map<string, RefCatalogEntry>();

  for (const b of bundles.values()) {
    const entry: RefCatalogEntry = {
      canonicalName: b.canonicalTapeName,
      cpu: b.cpuAddress.toLowerCase(),
      id: b.circuitId,
      nIn: b.nIn,
      nOut: b.nOut,
      nState: b.nState,
      gateCount: b.gateCount,
      netlist: b.netlist,
      refMap: b.refMap,
    };
    catalog.set(b.canonicalTapeName.toLowerCase(), entry);
    catalog.set(`${b.cpuAddress.toLowerCase()}#${b.circuitId.toString()}`, entry);
    if (b.cpuIndex !== null) {
      catalog.set(`#${b.circuitId.toString()}@2.${b.cpuIndex}`, entry);
      catalog.set(`${b.circuitId.toString()}@2.${b.cpuIndex}`, entry);
    }
  }
  return catalog;
}

export function normalizeRefLookupKey(raw: string): string {
  return raw
    .trim()
    .replace(/^web\+tape:\/\//i, '')
    .replace(/^tape:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
}

function stripHdlComment(line: string): string {
  const withoutSlash = line.replace(/\/\/.*$/, '');
  const trimmedStart = withoutSlash.trimStart();
  if (!trimmedStart || trimmedStart.startsWith('#')) return '';
  // Preserve # inside documented `use <alias> = ref #1@2.0` and `use <alias> = ref 0x...#1` syntax
  if (/^use\s+/i.test(trimmedStart)) {
    return trimmedStart.replace(/\s+#(?!\d+@2\.\d+).*$/, '').trim();
  }
  return trimmedStart.replace(/#.*$/, '').trim();
}

export function extractUseRefTargets(source: string): string[] {
  const targets = new Set<string>();
  const lines = source.split(/\r?\n/);
  for (const line of lines) {
    const cleaned = stripHdlComment(line);
    if (!cleaned || !/^use\s+/i.test(cleaned)) continue;
    const m = cleaned.match(/^use\s+[A-Za-z_][A-Za-z0-9_]*\s*=\s*ref\s+(\S+)/i);
    if (m) targets.add(m[1].trim());
  }
  return Array.from(targets);
}

export const SILICON_PRESETS: SiliconPreset[] = [
  {
    id: 'ref-full-adder',
    title: 'Composable Full Adder (REF)',
    subtitle: 'Reuses live X Layer OnlyTestXLayer #1 (1.2.0.tape) XOR silicon twice via 0x02 REF',
    category: 'Composable REF',
    source: `# Composable 1-Bit Full Adder via TAP-02 0x02 REF
# Imports live X Layer XOR silicon (1.2.0.tape · 4 NANDs)
use xor_die = ref 1.2.0.tape
input a, b, cin

wire axorb = xor_die(a, b)
wire sum = xor_die(axorb, cin)
wire cout = (a & b) | (cin & axorb)

output S = sum
output Cout = cout`,
  },
  {
    id: 'full-adder',
    title: '1-Bit Full Adder',
    subtitle: 'Classic 3-input, 2-output binary adder synthesized purely from NAND gates',
    category: 'Arithmetic',
    source: `# 1-Bit Full Adder (Pure NAND synthesis)
input a, b, cin
wire axorb = a ^ b
wire sum = axorb ^ cin
wire cout = (a & b) | (cin & axorb)
output S = sum
output Cout = cout`,
  },
  {
    id: 'counter-4bit',
    title: '4-Bit Synchronous Counter',
    subtitle: 'Sequential 4-latch counter with enable & synchronous reset',
    category: 'Sequential',
    source: `# 4-Bit Synchronous Counter with Enable & Reset
input en, rst
latch q0, q1, q2, q3

wire c0 = en
wire c1 = c0 & q0
wire c2 = c1 & q1
wire c3 = c2 & q2

next q0 = (~rst) & (q0 ^ c0)
next q1 = (~rst) & (q1 ^ c1)
next q2 = (~rst) & (q2 ^ c2)
next q3 = (~rst) & (q3 ^ c3)

output bit0 = q0
output bit1 = q1
output bit2 = q2
output bit3 = q3
output overflow = c3 & q3`,
  },
  {
    id: 'mux-alu-2bit',
    title: '2-Bit Programmable ALU',
    subtitle: 'Op0=0: XOR / AND | Op0=1: 2-bit Adder with Carry',
    category: 'Arithmetic',
    source: `# 2-Bit Mini ALU (op=0 -> a^b, op=1 -> a+b)
input a0, a1, b0, b1, op

wire add0 = a0 ^ b0
wire carry0 = a0 & b0
wire add1 = (a1 ^ b1) ^ carry0
wire carry1 = (a1 & b1) | (carry0 & (a1 ^ b1))

wire xor0 = a0 ^ b0
wire xor1 = a1 ^ b1

output y0 = MUX(op, xor0, add0)
output y1 = MUX(op, xor1, add1)
output cout = op & carry1`,
  },
  {
    id: 'lfsr-4bit',
    title: '4-Bit PRNG (LFSR)',
    subtitle: 'Autonomous linear-feedback shift register seeded with start pulse',
    category: 'Sequential',
    source: `# 4-Bit Maximal-Length LFSR (x^4 + x^3 + 1)
input seed_pulse
latch r0, r1, r2, r3

wire fb = (r3 ^ r2) | seed_pulse
next r0 = fb
next r1 = r0
next r2 = r1
next r3 = r2

output rnd0 = r0
output rnd1 = r1
output rnd2 = r2
output rnd3 = r3`,
  },
  {
    id: 'threshold-gate',
    title: '2-of-3 Multisig Majority Gate',
    subtitle: 'Onchain hardware quorum verifier (outputs 1 iff >= 2 signers approve)',
    category: 'Combinational',
    source: `# Hardware 2-of-3 Quorum Verifier
input sigA, sigB, sigC
wire ab = sigA & sigB
wire bc = sigB & sigC
wire ac = sigA & sigC
output approved = ab | bc | ac
output unanimous = sigA & sigB & sigC`,
  },
];

type RawElem =
  | { op: 'NAND'; a: number; b: number }
  | { op: 'LATCH'; d: number }
  | {
      op: 'REF';
      cpu: string;
      id: bigint;
      nIns: number;
      nOuts: number;
      ins: number[];
      subStateBits: number;
      subGateCount: number;
    };

class SynthBuilder {
  elements: RawElem[] = [];
  nextSignal: number;
  // Memoize identical NAND(min(a,b), max(a,b)) for clean minimal gate counts
  private nandCache = new Map<string, number>();
  // Track single-input inverters NOT(x) -> x so NOT(NOT(x)) collapses with 0 extra gates
  private invertedOf = new Map<number, number>();
  // Memoize purely combinational REF calls with identical inputs
  private refCache = new Map<string, number[]>();

  constructor(nIn: number) {
    this.nextSignal = 2 + nIn;
  }

  addLatchPlaceholder(): { signal: number; elementIndex: number } {
    const signal = this.nextSignal++;
    const elementIndex = this.elements.length;
    this.elements.push({ op: 'LATCH', d: 0 });
    return { signal, elementIndex };
  }

  patchLatch(elementIndex: number, dSignal: number): void {
    const el = this.elements[elementIndex];
    if (!el || el.op !== 'LATCH') throw new Error('Internal compiler error: bad latch patch');
    el.d = dSignal;
  }

  emitRef(entry: RefCatalogEntry, ins: number[]): number[] {
    if (entry.nState === 0) {
      const key = `${entry.cpu}:${entry.id.toString()}:${ins.join(',')}`;
      const hit = this.refCache.get(key);
      if (hit) return hit;
    }
    const firstSig = this.nextSignal;
    this.nextSignal += entry.nOut;
    this.elements.push({
      op: 'REF',
      cpu: entry.cpu.toLowerCase(),
      id: entry.id,
      nIns: entry.nIn,
      nOuts: entry.nOut,
      ins: [...ins],
      subStateBits: entry.nState,
      subGateCount: entry.gateCount,
    });
    const outSigs = Array.from({ length: entry.nOut }, (_, k) => firstSig + k);
    if (entry.nState === 0) {
      const key = `${entry.cpu}:${entry.id.toString()}:${ins.join(',')}`;
      this.refCache.set(key, outSigs);
    }
    return outSigs;
  }

  nand(a: number, b: number, forceEmit = false): number {
    if (!forceEmit) {
      if (a === 0 || b === 0) return 1;
      if (a === 1 && b === 1) return 0;
    }
    const lo = a <= b ? a : b;
    const hi = a <= b ? b : a;
    const key = `${lo}:${hi}`;
    if (!forceEmit) {
      const hit = this.nandCache.get(key);
      if (hit !== undefined) return hit;
    }
    const sig = this.nextSignal++;
    this.elements.push({ op: 'NAND', a: lo, b: hi });
    if (!forceEmit) this.nandCache.set(key, sig);
    return sig;
  }

  not(a: number): number {
    if (a === 0) return 1;
    if (a === 1) return 0;
    const orig = this.invertedOf.get(a);
    if (orig !== undefined) return orig;
    const sig = this.nand(a, a);
    this.invertedOf.set(sig, a);
    return sig;
  }

  and(a: number, b: number): number {
    if (a === 0 || b === 0) return 0;
    if (a === 1) return b;
    if (b === 1) return a;
    if (a === b) return a;
    return this.not(this.nand(a, b));
  }

  or(a: number, b: number): number {
    if (a === 1 || b === 1) return 1;
    if (a === 0) return b;
    if (b === 0) return a;
    if (a === b) return a;
    return this.nand(this.not(a), this.not(b));
  }

  nor(a: number, b: number): number {
    return this.not(this.or(a, b));
  }

  xor(a: number, b: number): number {
    if (a === 0) return b;
    if (b === 0) return a;
    if (a === 1) return this.not(b);
    if (b === 1) return this.not(a);
    if (a === b) return 0;
    const n1 = this.nand(a, b);
    const n2 = this.nand(a, n1);
    const n3 = this.nand(b, n1);
    return this.nand(n2, n3);
  }

  xnor(a: number, b: number): number {
    return this.not(this.xor(a, b));
  }

  mux(sel: number, when0: number, when1: number): number {
    // sel ? when1 : when0
    const nSel = this.not(sel);
    const p0 = this.nand(nSel, when0);
    const p1 = this.nand(sel, when1);
    return this.nand(p0, p1);
  }

  /**
   * Buffer a signal as a guaranteed freshly-emitted element signal at the tail of the netlist
   * so that TAP-02 §4 (outputs = last nOut signals) always holds cleanly.
   */
  emitOutputBuffer(sig: number): number {
    // Double-NAND buffer: NOT(NAND(sig, 1)) = sig, or direct NAND(NOT(sig), 1)
    // Always emits a fresh tail signal!
    const inv = this.not(sig);
    return this.nand(inv, 1, true);
  }
}

type Token =
  | { type: 'IDENT'; value: string }
  | { type: 'NUM'; value: string }
  | { type: 'OP'; value: string }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' }
  | { type: 'LBRACKET' }
  | { type: 'RBRACKET' }
  | { type: 'COMMA' };

function tokenizeExpr(expr: string, lineNum: number): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i++;
    } else if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i++;
    } else if (ch === '[') {
      tokens.push({ type: 'LBRACKET' });
      i++;
    } else if (ch === ']') {
      tokens.push({ type: 'RBRACKET' });
      i++;
    } else if (ch === ',') {
      tokens.push({ type: 'COMMA' });
      i++;
    } else if ('~!&|^'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
    } else if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[0-9]/.test(expr[j])) j++;
      if (j < expr.length && /[A-Za-z_]/.test(expr[j])) {
        throw new Error(`Line ${lineNum}: Invalid literal starting with '${ch}'`);
      }
      tokens.push({ type: 'NUM', value: expr.slice(i, j) });
      i = j;
    } else if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[A-Za-z0-9_]/.test(expr[j])) j++;
      tokens.push({ type: 'IDENT', value: expr.slice(i, j) });
      i = j;
    } else {
      throw new Error(`Line ${lineNum}: Unexpected character '${ch}' in expression`);
    }
  }
  return tokens;
}

const MAX_EXPR_DEPTH = 128;

class ExprParser {
  private pos = 0;
  private depth = 0;

  constructor(
    private tokens: Token[],
    private env: Map<string, number>,
    private refEnv: Map<string, { entry: RefCatalogEntry; callCount: number }>,
    private synth: SynthBuilder,
    private lineNum: number
  ) {}

  private enterDepth(): void {
    this.depth += 1;
    if (this.depth > MAX_EXPR_DEPTH) {
      throw new Error(`Line ${this.lineNum}: Expression nesting depth exceeds ${MAX_EXPR_DEPTH}`);
    }
  }

  private leaveDepth(): void {
    this.depth -= 1;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const t = this.tokens[this.pos++];
    if (!t) throw new Error(`Line ${this.lineNum}: Unexpected end of expression`);
    return t;
  }

  parse(): number {
    const val = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw new Error(`Line ${this.lineNum}: Unexpected trailing token in expression`);
    }
    return val;
  }

  private parseOr(): number {
    let left = this.parseXor();
    while (this.peek()?.type === 'OP' && (this.peek() as { value: string }).value === '|') {
      this.consume();
      left = this.synth.or(left, this.parseXor());
    }
    return left;
  }

  private parseXor(): number {
    let left = this.parseAnd();
    while (this.peek()?.type === 'OP' && (this.peek() as { value: string }).value === '^') {
      this.consume();
      left = this.synth.xor(left, this.parseAnd());
    }
    return left;
  }

  private parseAnd(): number {
    let left = this.parseUnary();
    while (this.peek()?.type === 'OP' && (this.peek() as { value: string }).value === '&') {
      this.consume();
      left = this.synth.and(left, this.parseUnary());
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.type === 'OP' && (tok.value === '~' || tok.value === '!')) {
      this.consume();
      this.enterDepth();
      try {
        return this.synth.not(this.parseUnary());
      } finally {
        this.leaveDepth();
      }
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.consume();
    if (tok.type === 'NUM') {
      if (tok.value !== '0' && tok.value !== '1') {
        throw new Error(`Line ${this.lineNum}: Signal literal must be 0 or 1, got '${tok.value}'`);
      }
      return tok.value === '0' ? 0 : 1;
    }
    if (tok.type === 'LPAREN') {
      this.enterDepth();
      try {
        const inner = this.parseOr();
        const close = this.consume();
        if (close.type !== 'RPAREN') {
          throw new Error(`Line ${this.lineNum}: Missing closing ')'`);
        }
        return inner;
      } finally {
        this.leaveDepth();
      }
    }
    if (tok.type === 'IDENT') {
      const upper = tok.value.toUpperCase();
      if (this.peek()?.type === 'LPAREN') {
        this.consume(); // '('
        this.enterDepth();
        let args: number[];
        try {
          args = [];
          if (this.peek()?.type !== 'RPAREN') {
            args.push(this.parseOr());
            while (this.peek()?.type === 'COMMA') {
              this.consume();
              args.push(this.parseOr());
            }
          }
          const close = this.consume();
          if (close.type !== 'RPAREN') {
            throw new Error(`Line ${this.lineNum}: Missing closing ')' for ${tok.value}(...)`);
          }
        } finally {
          this.leaveDepth();
        }

        // Check imported onchain REF circuits first
        const refRef = this.refEnv.get(tok.value);
        if (refRef) {
          if (args.length !== refRef.entry.nIn) {
            throw new Error(
              `Line ${this.lineNum}: Onchain REF '${tok.value}' (${refRef.entry.canonicalName}) expects ${refRef.entry.nIn} input(s), got ${args.length}`
            );
          }
          const outSigs = this.synth.emitRef(refRef.entry, args);
          refRef.callCount += 1;

          // Optional output selector for multi-output REF: mod(a, b)[idx]
          if (this.peek()?.type === 'LBRACKET') {
            this.consume(); // '['
            const idxTok = this.consume();
            if (idxTok.type !== 'NUM') {
              throw new Error(`Line ${this.lineNum}: Expected numeric output index inside '[...]'`);
            }
            const closeBracket = this.consume();
            if (closeBracket.type !== 'RBRACKET') {
              throw new Error(`Line ${this.lineNum}: Missing closing ']'`);
            }
            const outIdx = Number.parseInt(idxTok.value, 10);
            if (!Number.isInteger(outIdx) || outIdx < 0 || outIdx >= outSigs.length) {
              throw new Error(
                `Line ${this.lineNum}: Output index [${outIdx}] out of range for '${tok.value}' (0..${outSigs.length - 1})`
              );
            }
            return outSigs[outIdx];
          }
          return outSigs[0];
        }

        if (upper === 'NOT' && args.length === 1) return this.synth.not(args[0]);
        if (upper === 'NAND' && args.length === 2) return this.synth.nand(args[0], args[1]);
        if (upper === 'AND' && args.length === 2) return this.synth.and(args[0], args[1]);
        if (upper === 'OR' && args.length === 2) return this.synth.or(args[0], args[1]);
        if (upper === 'NOR' && args.length === 2) return this.synth.nor(args[0], args[1]);
        if (upper === 'XOR' && args.length === 2) return this.synth.xor(args[0], args[1]);
        if (upper === 'XNOR' && args.length === 2) return this.synth.xnor(args[0], args[1]);
        if (upper === 'MUX' && args.length === 3) return this.synth.mux(args[0], args[1], args[2]);
        throw new Error(`Line ${this.lineNum}: Unknown function or wrong arity: ${tok.value}(${args.length} args)`);
      }

      const sig = this.env.get(tok.value);
      if (sig === undefined) {
        throw new Error(`Line ${this.lineNum}: Undefined signal '${tok.value}'`);
      }
      return sig;
    }
    throw new Error(`Line ${this.lineNum}: Unexpected token in expression`);
  }
}

const RESERVED_KEYWORDS = new Set([
  'USE',
  'REF',
  'INPUT',
  'LATCH',
  'WIRE',
  'NEXT',
  'OUTPUT',
  'NOT',
  'NAND',
  'AND',
  'OR',
  'NOR',
  'XOR',
  'XNOR',
  'MUX',
]);

function assertValidSignalIdentifier(ident: string, lineNum: number, kind: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ident)) {
    throw new Error(`Line ${lineNum}: Invalid ${kind} identifier '${ident}'`);
  }
  if (RESERVED_KEYWORDS.has(ident.toUpperCase())) {
    throw new Error(`Line ${lineNum}: '${ident}' is a reserved SiliconHDL keyword/operator`);
  }
}

/**
 * Backward reachability dead-gate elimination pass (supports NAND, LATCH & multi-output REF):
 * Removes any synthesized elements not reachable from tail outputs or stateful elements,
 * saving real transistor token burn on X Layer while preserving exact I/O and LATCH layout.
 */
function pruneUnreachableGates(
  elements: RawElem[],
  nIn: number,
  nOut: number
): { kept: RawElem[]; prunedCount: number } {
  const baseSig = 2 + nIn;
  const totalElems = elements.length;
  if (totalElems <= nOut) {
    return { kept: elements, prunedCount: 0 };
  }

  const elemFirstSig = new Int32Array(totalElems);
  const elemOutCount = new Int32Array(totalElems);
  let totalSignals = baseSig;
  for (let idx = 0; idx < totalElems; idx++) {
    elemFirstSig[idx] = totalSignals;
    const el = elements[idx];
    const outs = el.op === 'REF' ? el.nOuts : 1;
    elemOutCount[idx] = outs;
    totalSignals += outs;
  }

  const sigToElem = new Int32Array(totalSignals).fill(-1);
  for (let idx = 0; idx < totalElems; idx++) {
    const start = elemFirstSig[idx];
    const count = elemOutCount[idx];
    for (let k = 0; k < count; k++) {
      sigToElem[start + k] = idx;
    }
  }

  const visited = new Uint8Array(totalElems);
  const stack: number[] = [];

  const markSignal = (s: number) => {
    if (s >= baseSig && s < totalSignals) {
      const owner = sigToElem[s];
      if (owner >= 0 && !visited[owner]) {
        visited[owner] = 1;
        stack.push(owner);
      }
    }
  };

  // Roots: final nOut output signals + all stateful LATCH / sequential REF elements
  for (let s = totalSignals - nOut; s < totalSignals; s++) {
    markSignal(s);
  }
  for (let idx = 0; idx < totalElems; idx++) {
    const el = elements[idx];
    if ((el.op === 'LATCH' || (el.op === 'REF' && el.subStateBits > 0)) && !visited[idx]) {
      visited[idx] = 1;
      stack.push(idx);
    }
  }

  while (stack.length > 0) {
    const idx = stack.pop()!;
    const el = elements[idx];
    if (el.op === 'NAND') {
      markSignal(el.a);
      markSignal(el.b);
    } else if (el.op === 'LATCH') {
      markSignal(el.d);
    } else {
      for (const s of el.ins) markSignal(s);
    }
  }

  // Pass 1: assign compacted signal numbers in original topological order
  const remap = new Int32Array(totalSignals);
  for (let s = 0; s < baseSig; s++) remap[s] = s;

  let nextSig = baseSig;
  for (let idx = 0; idx < totalElems; idx++) {
    if (!visited[idx]) continue;
    const start = elemFirstSig[idx];
    const count = elemOutCount[idx];
    for (let k = 0; k < count; k++) {
      remap[start + k] = nextSig++;
    }
  }

  // Pass 2: rewrite operand references using complete remap table (supports backward LATCH d!)
  const kept: RawElem[] = [];
  for (let idx = 0; idx < totalElems; idx++) {
    if (!visited[idx]) continue;
    const el = elements[idx];
    if (el.op === 'NAND') {
      kept.push({ op: 'NAND', a: remap[el.a], b: remap[el.b] });
    } else if (el.op === 'LATCH') {
      kept.push({ op: 'LATCH', d: remap[el.d] });
    } else {
      kept.push({
        op: 'REF',
        cpu: el.cpu,
        id: el.id,
        nIns: el.nIns,
        nOuts: el.nOuts,
        ins: el.ins.map((s) => remap[s]),
        subStateBits: el.subStateBits,
        subGateCount: el.subGateCount,
      });
    }
  }

  return { kept, prunedCount: totalElems - kept.length };
}

export function compileSiliconHDL(
  source: string,
  name = 'CustomCircuit',
  extraRefCatalog?: Map<string, RefCatalogEntry>
): CompiledCircuit {
  const lines = source.split(/\r?\n/);

  const refCatalog = getBuiltinRefCatalog();
  if (extraRefCatalog) {
    for (const [k, v] of extraRefCatalog.entries()) {
      refCatalog.set(k.toLowerCase(), v);
    }
  }

  const useStmts: Array<{ lineNum: number; alias: string; targetRaw: string }> = [];
  const inputNames: string[] = [];
  const latchNames: string[] = [];
  const wireStmts: Array<{ lineNum: number; target: string; expr: string }> = [];
  const nextStmts: Array<{ lineNum: number; target: string; expr: string }> = [];
  const outputStmts: Array<{ lineNum: number; target: string; expr: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    // Strip # or // comments while preserving # inside `use alias = ref #1@2.0` / `0x...#1`
    const cleaned = stripHdlComment(lines[i]);
    if (!cleaned) continue;

    if (/^use\s+/i.test(cleaned)) {
      const m = cleaned.match(/^use\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*ref\s+(\S+)$/i);
      if (!m) {
        throw new Error(
          `Line ${lineNum}: Expected 'use <alias> = ref <1.2.0.tape | #1@2.0 | 0xContract#1>'`
        );
      }
      useStmts.push({ lineNum, alias: m[1].trim(), targetRaw: m[2].trim() });
    } else if (cleaned.startsWith('input ')) {
      const names = cleaned
        .slice(6)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const n of names) {
        assertValidSignalIdentifier(n, lineNum, 'input');
        if (inputNames.includes(n) || latchNames.includes(n)) {
          throw new Error(`Line ${lineNum}: Duplicate signal '${n}'`);
        }
        inputNames.push(n);
      }
    } else if (cleaned.startsWith('latch ')) {
      const names = cleaned
        .slice(6)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const n of names) {
        assertValidSignalIdentifier(n, lineNum, 'latch');
        if (latchNames.includes(n) || inputNames.includes(n)) {
          throw new Error(`Line ${lineNum}: Duplicate signal '${n}'`);
        }
        latchNames.push(n);
      }
    } else if (cleaned.startsWith('wire ')) {
      const rest = cleaned.slice(5);
      const eq = rest.indexOf('=');
      if (eq < 0) throw new Error(`Line ${lineNum}: Expected '=' in wire declaration`);
      const target = rest.slice(0, eq).trim();
      const expr = rest.slice(eq + 1).trim();
      wireStmts.push({ lineNum, target, expr });
    } else if (cleaned.startsWith('next ')) {
      const rest = cleaned.slice(5);
      const eq = rest.indexOf('=');
      if (eq < 0) throw new Error(`Line ${lineNum}: Expected '=' in next latch assignment`);
      const target = rest.slice(0, eq).trim();
      const expr = rest.slice(eq + 1).trim();
      nextStmts.push({ lineNum, target, expr });
    } else if (cleaned.startsWith('output ')) {
      const rest = cleaned.slice(7);
      const eq = rest.indexOf('=');
      if (eq < 0) throw new Error(`Line ${lineNum}: Expected '=' in output declaration`);
      const target = rest.slice(0, eq).trim();
      const expr = rest.slice(eq + 1).trim();
      outputStmts.push({ lineNum, target, expr });
    } else {
      throw new Error(
        `Line ${lineNum}: Expected statement starting with use / input / latch / wire / next / output`
      );
    }
  }

  if (outputStmts.length === 0) {
    throw new Error('Circuit must declare at least one `output name = expr` (TAP-02 §3.2 requires nOut >= 1).');
  }

  const refEnv = new Map<string, { entry: RefCatalogEntry; callCount: number }>();
  for (const u of useStmts) {
    assertValidSignalIdentifier(u.alias, u.lineNum, 'ref alias');
    if (refEnv.has(u.alias) || inputNames.includes(u.alias) || latchNames.includes(u.alias)) {
      throw new Error(`Line ${u.lineNum}: Duplicate identifier '${u.alias}'`);
    }
    const key = normalizeRefLookupKey(u.targetRaw);
    const entry = refCatalog.get(key);
    if (!entry) {
      throw new Error(
        `Line ${u.lineNum}: Resolving onchain REF '${u.targetRaw}' from OKX X Layer... (use 1.2.0.tape, 1.2.2.tape, or any verified X Layer address)`
      );
    }
    if (entry.nIn > 255 || entry.nOut > 255 || entry.nOut < 1) {
      throw new Error(
        `Line ${u.lineNum}: TAP-02 §3.6 forbids REF targets with nIn > 255 or nOut not in 1..255 (${entry.canonicalName})`
      );
    }
    refEnv.set(u.alias, { entry, callCount: 0 });
  }

  const synth = new SynthBuilder(inputNames.length);
  const env = new Map<string, number>();

  for (let i = 0; i < inputNames.length; i++) {
    env.set(inputNames[i], 2 + i);
  }

  // Emit LATCH elements first so they are available to all wires and feedback expressions
  const latchInfo = new Map<string, { signal: number; elementIndex: number; assigned: boolean }>();
  for (const lname of latchNames) {
    const info = synth.addLatchPlaceholder();
    env.set(lname, info.signal);
    latchInfo.set(lname, { ...info, assigned: false });
  }

  // Evaluate wires in order
  for (const w of wireStmts) {
    assertValidSignalIdentifier(w.target, w.lineNum, 'wire');
    if (env.has(w.target) || refEnv.has(w.target)) {
      throw new Error(`Line ${w.lineNum}: Signal '${w.target}' already defined`);
    }
    const toks = tokenizeExpr(w.expr, w.lineNum);
    const sig = new ExprParser(toks, env, refEnv, synth, w.lineNum).parse();
    env.set(w.target, sig);
  }

  // Evaluate next-state feedback for latches (reject duplicate assignments)
  for (const n of nextStmts) {
    const l = latchInfo.get(n.target);
    if (!l) throw new Error(`Line ${n.lineNum}: 'next ${n.target}' refers to undeclared latch`);
    if (l.assigned) {
      throw new Error(`Line ${n.lineNum}: Duplicate 'next ${n.target}' assignment`);
    }
    const toks = tokenizeExpr(n.expr, n.lineNum);
    const dSig = new ExprParser(toks, env, refEnv, synth, n.lineNum).parse();
    synth.patchLatch(l.elementIndex, dSig);
    l.assigned = true;
  }

  for (const [lname, l] of latchInfo.entries()) {
    if (!l.assigned) {
      throw new Error(`Latch '${lname}' declared without a corresponding 'next ${lname} = ...' rule`);
    }
  }

  // Evaluate all output expressions first, then emit dedicated ordered tail signals
  // so outputs strictly occupy the final nOut slots per TAP-02 §4!
  const outRawSigs: number[] = [];
  const outputNames: string[] = [];
  const seenOutputs = new Set<string>();
  for (const o of outputStmts) {
    assertValidSignalIdentifier(o.target, o.lineNum, 'output');
    if (seenOutputs.has(o.target)) {
      throw new Error(`Line ${o.lineNum}: Duplicate output name '${o.target}'`);
    }
    seenOutputs.add(o.target);
    const toks = tokenizeExpr(o.expr, o.lineNum);
    const sig = new ExprParser(toks, env, refEnv, synth, o.lineNum).parse();
    outRawSigs.push(sig);
    outputNames.push(o.target);
  }
  // First materialize all inverted intermediates so nothing interleaves with the tail output slots
  const invertedOutputs = outRawSigs.map((rawSig) => synth.not(rawSig));
  // Then emit strictly contiguous tail buffer gates so outputs occupy the final nOut signals (TAP-02 §4)
  for (const invSig of invertedOutputs) {
    synth.nand(invSig, 1, true);
  }

  const { kept, prunedCount } = pruneUnreachableGates(
    synth.elements,
    inputNames.length,
    outputNames.length
  );

  const netlist = encodeNetlist(kept);
  const decoded = decodeAndValidateNetlist(netlist, inputNames.length, outputNames.length);
  if (!decoded.valid) {
    const first = decoded.issues.find((x) => x.severity === 'error');
    throw new Error(`Synthesized netlist failed TAP-02 self-check: ${first?.message ?? 'unknown'}`);
  }

  // Build transitive refMap and aggregate REF reuse & state metrics from kept elements
  const refMap = new Map<CircuitKey, CircuitDefinition>();
  let refGatesReused = 0;
  let refStateBits = 0;
  const keptCallsByKey = new Map<CircuitKey, number>();

  for (const el of kept) {
    if (el.op === 'REF') {
      refGatesReused += el.subGateCount;
      refStateBits += el.subStateBits;
      const k = circuitKey(el.cpu, el.id);
      keptCallsByKey.set(k, (keptCallsByKey.get(k) ?? 0) + 1);
    }
  }

  const refTargets: ImportedRefTarget[] = [];
  for (const [alias, info] of refEnv.entries()) {
    const k = circuitKey(info.entry.cpu, info.entry.id);
    const keptCalls = keptCallsByKey.get(k) ?? 0;
    if (keptCalls > 0 && info.callCount > 0) {
      refMap.set(k, {
        cpu: info.entry.cpu,
        id: info.entry.id,
        nIn: info.entry.nIn,
        nOut: info.entry.nOut,
        netlist: info.entry.netlist,
      });
      if (info.entry.refMap) {
        for (const [subK, subDef] of info.entry.refMap.entries()) {
          refMap.set(subK, subDef);
        }
      }
      refTargets.push({
        alias,
        canonicalName: info.entry.canonicalName,
        cpu: info.entry.cpu,
        id: info.entry.id,
        nIn: info.entry.nIn,
        nOut: info.entry.nOut,
        nState: info.entry.nState,
        gateCount: info.entry.gateCount,
        callCount: keptCalls,
      });
    }
  }

  return {
    name,
    nIn: inputNames.length,
    nOut: outputNames.length,
    nState: latchNames.length + refStateBits,
    inputNames,
    outputNames,
    latchNames,
    netlist,
    netlistHex: bytesToHex(netlist, true),
    decoded,
    nandCount: decoded.localNandCount,
    latchCount: decoded.localLatchCount,
    refCount: decoded.localRefCount,
    refGatesReused,
    refMap,
    refTargets,
    transistorsRequired: decoded.localNandCount + decoded.localLatchCount,
    prunedGates: prunedCount,
  };
}
