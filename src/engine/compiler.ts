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
  decodeAndValidateNetlist,
  DecodedNetlist,
  encodeNetlist,
} from './tap02';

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
  transistorsRequired: number;
  prunedGates: number;
}

export interface SiliconPreset {
  id: string;
  title: string;
  subtitle: string;
  category: 'Combinational' | 'Sequential' | 'Arithmetic';
  source: string;
}

export const SILICON_PRESETS: SiliconPreset[] = [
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
  | { op: 'LATCH'; d: number };

class SynthBuilder {
  elements: RawElem[] = [];
  nextSignal: number;
  // Memoize identical NAND(min(a,b), max(a,b)) for clean minimal gate counts
  private nandCache = new Map<string, number>();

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
    return this.nand(a, a);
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
  | { type: 'NUM'; value: '0' | '1' }
  | { type: 'OP'; value: string }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' }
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
    } else if (ch === ',') {
      tokens.push({ type: 'COMMA' });
      i++;
    } else if ('~!&|^'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
    } else if (ch === '0' || ch === '1') {
      if (i + 1 < expr.length && /[A-Za-z0-9_]/.test(expr[i + 1])) {
        throw new Error(`Line ${lineNum}: Invalid literal starting with '${ch}'`);
      }
      tokens.push({ type: 'NUM', value: ch });
      i++;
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

class ExprParser {
  private pos = 0;

  constructor(
    private tokens: Token[],
    private env: Map<string, number>,
    private synth: SynthBuilder,
    private lineNum: number
  ) {}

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
      return this.synth.not(this.parseUnary());
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.consume();
    if (tok.type === 'NUM') {
      return tok.value === '0' ? 0 : 1;
    }
    if (tok.type === 'LPAREN') {
      const inner = this.parseOr();
      const close = this.consume();
      if (close.type !== 'RPAREN') {
        throw new Error(`Line ${this.lineNum}: Missing closing ')'`);
      }
      return inner;
    }
    if (tok.type === 'IDENT') {
      const upper = tok.value.toUpperCase();
      if (this.peek()?.type === 'LPAREN') {
        this.consume(); // '('
        const args: number[] = [];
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
 * Backward reachability dead-gate elimination pass:
 * Removes any synthesized NAND gates not reachable from tail outputs or LATCH feedback inputs,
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

  const visited = new Uint8Array(totalElems);
  const stack: number[] = [];

  // Roots: final nOut output buffer gates + all declared LATCH elements
  for (let idx = totalElems - nOut; idx < totalElems; idx++) {
    visited[idx] = 1;
    stack.push(idx);
  }
  for (let idx = 0; idx < totalElems; idx++) {
    if (elements[idx].op === 'LATCH' && !visited[idx]) {
      visited[idx] = 1;
      stack.push(idx);
    }
  }

  while (stack.length > 0) {
    const idx = stack.pop()!;
    const el = elements[idx];
    if (el.op === 'NAND') {
      if (el.a >= baseSig) {
        const dep = el.a - baseSig;
        if (dep >= 0 && dep < totalElems && !visited[dep]) {
          visited[dep] = 1;
          stack.push(dep);
        }
      }
      if (el.b >= baseSig) {
        const dep = el.b - baseSig;
        if (dep >= 0 && dep < totalElems && !visited[dep]) {
          visited[dep] = 1;
          stack.push(dep);
        }
      }
    } else {
      if (el.d >= baseSig) {
        const dep = el.d - baseSig;
        if (dep >= 0 && dep < totalElems && !visited[dep]) {
          visited[dep] = 1;
          stack.push(dep);
        }
      }
    }
  }

  // Pass 1: assign compacted signal numbers in original topological order
  const remap = new Int32Array(baseSig + totalElems);
  for (let s = 0; s < baseSig; s++) remap[s] = s;

  let nextSig = baseSig;
  for (let idx = 0; idx < totalElems; idx++) {
    if (visited[idx]) {
      remap[baseSig + idx] = nextSig++;
    }
  }

  // Pass 2: rewrite operand references using complete remap table (supports backward LATCH d!)
  const kept: RawElem[] = [];
  for (let idx = 0; idx < totalElems; idx++) {
    if (!visited[idx]) continue;
    const el = elements[idx];
    if (el.op === 'NAND') {
      kept.push({ op: 'NAND', a: remap[el.a], b: remap[el.b] });
    } else {
      kept.push({ op: 'LATCH', d: remap[el.d] });
    }
  }

  return { kept, prunedCount: totalElems - kept.length };
}

export function compileSiliconHDL(source: string, name = 'CustomCircuit'): CompiledCircuit {
  const lines = source.split(/\r?\n/);

  const inputNames: string[] = [];
  const latchNames: string[] = [];
  const wireStmts: Array<{ lineNum: number; target: string; expr: string }> = [];
  const nextStmts: Array<{ lineNum: number; target: string; expr: string }> = [];
  const outputStmts: Array<{ lineNum: number; target: string; expr: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    // Strip # or // comments
    const cleaned = lines[i].replace(/(#|\/\/).*$/, '').trim();
    if (!cleaned) continue;

    if (cleaned.startsWith('input ')) {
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
        `Line ${lineNum}: Expected statement starting with input / latch / wire / next / output`
      );
    }
  }

  if (outputStmts.length === 0) {
    throw new Error('Circuit must declare at least one `output name = expr` (TAP-02 §3.2 requires nOut >= 1).');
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
    if (env.has(w.target)) throw new Error(`Line ${w.lineNum}: Signal '${w.target}' already defined`);
    const toks = tokenizeExpr(w.expr, w.lineNum);
    const sig = new ExprParser(toks, env, synth, w.lineNum).parse();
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
    const dSig = new ExprParser(toks, env, synth, n.lineNum).parse();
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
    const sig = new ExprParser(toks, env, synth, o.lineNum).parse();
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

  return {
    name,
    nIn: inputNames.length,
    nOut: outputNames.length,
    nState: latchNames.length,
    inputNames,
    outputNames,
    latchNames,
    netlist,
    netlistHex: bytesToHex(netlist, true),
    decoded,
    nandCount: decoded.localNandCount,
    latchCount: decoded.localLatchCount,
    transistorsRequired: decoded.localNandCount + decoded.localLatchCount,
    prunedGates: prunedCount,
  };
}
