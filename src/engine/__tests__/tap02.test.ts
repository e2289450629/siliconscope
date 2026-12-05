import { describe, expect, it } from 'vitest';
import {
  bytesToHex,
  CircuitDefinition,
  circuitKey,
  decodeAndValidateNetlist,
  encodeNetlist,
  evaluateOneBeat,
  packBitsLSB,
  unpackBitsLSB,
} from '../tap02';
import { compileSiliconHDL, SILICON_PRESETS } from '../compiler';
import {
  CURATED_XLAYER_CIRCUITS,
  fetchAndVerifyDewebFile,
  fetchNetworkSealReport,
  fetchOnchainCircuitBundle,
  fetchTapeoutFee,
  parseTapeTarget,
  parseTapeTargetDetailed,
  simulateTapeoutPreflight,
} from '../xlayerRpc';
import { runOnchainEquivalenceAudit, verifyCertificateIntegrity } from '../equivalence';

describe('TAP-02 Core Netlist Engine', () => {
  it('encodes, decodes, and evaluates a single NAND gate with LSB-first bit packing', () => {
    const netlist = encodeNetlist([{ op: 'NAND', a: 2, b: 3 }]);
    expect(netlist.length).toBe(7);

    const decoded = decodeAndValidateNetlist(netlist, 2, 1);
    expect(decoded.valid).toBe(true);
    expect(decoded.localNandCount).toBe(1);
    expect(decoded.totalSignals).toBe(5);

    const root: CircuitDefinition = { nIn: 2, nOut: 1, netlist };
    expect(evaluateOneBeat(root, [0, 0]).outputs).toEqual([1]);
    expect(evaluateOneBeat(root, [1, 0]).outputs).toEqual([1]);
    expect(evaluateOneBeat(root, [0, 1]).outputs).toEqual([1]);
    expect(evaluateOneBeat(root, [1, 1]).outputs).toEqual([0]);
  });

  it('rejects malformed netlists violating TAP-02 §3 rules', () => {
    // Unknown opcode 0x05
    expect(decodeAndValidateNetlist(new Uint8Array([0x05, 0, 0, 0, 0, 0, 0]), 2, 1).valid).toBe(false);
    // Forward/self NAND reference (outSignal=4, a=4)
    const badFwd = encodeNetlist([{ op: 'NAND', a: 4, b: 2 }]);
    expect(decodeAndValidateNetlist(badFwd, 2, 1).valid).toBe(false);
    // nOut = 0
    const okGate = encodeNetlist([{ op: 'NAND', a: 2, b: 3 }]);
    expect(decodeAndValidateNetlist(okGate, 2, 0).valid).toBe(false);
    // Not enough outputs produced
    expect(decodeAndValidateNetlist(okGate, 2, 2).valid).toBe(false);
  });

  it('handles LATCH backward feedback and nested REF subcircuits with state slicing', () => {
    // Toggle latch: nIn=1 (en at sig 2), LATCH at sig 3 (d = sig 7 = q XOR en)
    // XOR(2, 3): n1=NAND(2,3)[4], n2=NAND(2,4)[5], n3=NAND(3,4)[6], n4=NAND(5,6)[7]
    const toggleNet = encodeNetlist([
      { op: 'LATCH', d: 7 },
      { op: 'NAND', a: 2, b: 3 },
      { op: 'NAND', a: 2, b: 4 },
      { op: 'NAND', a: 3, b: 4 },
      { op: 'NAND', a: 5, b: 6 },
    ]);
    const subCpu = '0x00000000000000000000000000000000000000aa';
    const toggleDef: CircuitDefinition = { cpu: subCpu, id: 1n, nIn: 1, nOut: 1, netlist: toggleNet };

    // Parent circuit wraps toggle via REF (opcode 0x02) + 1 local LATCH
    // sig 2 = en, sig 3 = local latch (d=sig 4), sig 4 = REF(toggle)(en)
    const parentNet = encodeNetlist([
      { op: 'LATCH', d: 4 },
      { op: 'REF', cpu: subCpu, id: 1n, nIns: 1, nOuts: 1, ins: [2] },
    ]);
    const parentDef: CircuitDefinition = { nIn: 1, nOut: 1, netlist: parentNet };
    const refMap = new Map([[circuitKey(subCpu, 1n), toggleDef]]);

    let state = [0, 0];
    const outs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = evaluateOneBeat(parentDef, [1], state, refMap);
      outs.push(r.outputs[0]);
      state = r.newState;
    }
    // Toggle outputs 1, 0, 1, 0 when en=1 starting from state 0
    expect(outs).toEqual([1, 0, 1, 0]);
  });

  it('packs and unpacks LSB-first bit vectors accurately', () => {
    const bits = [1, 0, 1, 1, 0, 0, 0, 1, 1, 0]; // 0b10001101 = 0x8d, 0b01 = 0x01
    const packed = packBitsLSB(bits);
    expect(bytesToHex(packed)).toBe('0x8d01');
    expect(unpackBitsLSB(packed, 10)).toEqual(bits);
    // Lenient zero padding for short byte arrays
    expect(unpackBitsLSB(new Uint8Array(0), 4)).toEqual([0, 0, 0, 0]);
  });
});

describe('SiliconHDL Compiler', () => {
  it('compiles all built-in presets into valid TAP-02 netlists', () => {
    for (const preset of SILICON_PRESETS) {
      const compiled = compileSiliconHDL(preset.source, preset.title);
      expect(compiled.decoded.valid).toBe(true);
      expect(compiled.netlist.length).toBeGreaterThan(0);
    }
  });

  it('verifies Full Adder truth table across all 8 input combinations', () => {
    const fullAdder = SILICON_PRESETS.find((p) => p.id === 'full-adder')!;
    const compiled = compileSiliconHDL(fullAdder.source, fullAdder.title);
    const root: CircuitDefinition = {
      nIn: compiled.nIn,
      nOut: compiled.nOut,
      netlist: compiled.netlist,
    };

    for (let a = 0; a <= 1; a++) {
      for (let b = 0; b <= 1; b++) {
        for (let cin = 0; cin <= 1; cin++) {
          const sum = a + b + cin;
          const res = evaluateOneBeat(root, [a, b, cin]);
          expect(res.outputs).toEqual([sum & 1, (sum >> 1) & 1]);
        }
      }
    }
  });

  it('verifies 4-bit synchronous counter counts 0..15 with overflow', () => {
    const counter = SILICON_PRESETS.find((p) => p.id === 'counter-4bit')!;
    const compiled = compileSiliconHDL(counter.source, counter.title);
    const root: CircuitDefinition = {
      nIn: compiled.nIn,
      nOut: compiled.nOut,
      netlist: compiled.netlist,
    };

    let state = [0, 0, 0, 0];
    for (let beat = 0; beat < 16; beat++) {
      const res = evaluateOneBeat(root, [1, 0], state); // en=1, rst=0
      const val = res.outputs[0] + res.outputs[1] * 2 + res.outputs[2] * 4 + res.outputs[3] * 8;
      expect(val).toBe(beat);
      expect(res.outputs[4]).toBe(beat === 15 ? 1 : 0);
      state = res.newState;
    }
  });

  it('parses canonical X Layer tape:// names and rejects TAP-10 §2.2 violations', () => {
    expect(parseTapeTarget('tape://1.2.476.tape/index.html')).toEqual({ cpuIndex: 476, circuitId: 1n });
    expect(parseTapeTarget('#1@2.1')).toEqual({ cpuIndex: 1, circuitId: 1n });
    expect(parseTapeTarget('0x0565ea48ca41ae559d8d491dbb0a9ec945db551b#1')).toEqual({
      cpuAddress: '0x0565ea48ca41ae559d8d491dbb0a9ec945db551b',
      circuitId: 1n,
    });
    // Reject circuit #0, leading zeros, and missing area code 2
    expect(parseTapeTargetDetailed('0.2.0.tape').ok).toBe(false);
    expect(parseTapeTargetDetailed('01.2.0.tape').ok).toBe(false);
    expect(parseTapeTargetDetailed('4246.0.tape').ok).toBe(false);
  });

  it('prunes unreachable dead gates and rejects duplicate next/output or reserved identifiers', () => {
    const srcWithDeadWires = `
      input a, b
      wire dead1 = a ^ b
      wire dead2 = (a & b) | dead1
      output y = a & b
    `;
    const compiled = compileSiliconHDL(srcWithDeadWires, 'DeadPruneTest');
    expect(compiled.prunedGates).toBeGreaterThan(0);
    const root: CircuitDefinition = { nIn: compiled.nIn, nOut: compiled.nOut, netlist: compiled.netlist };
    expect(evaluateOneBeat(root, [1, 1]).outputs).toEqual([1]);
    expect(evaluateOneBeat(root, [1, 0]).outputs).toEqual([0]);

    // Reject duplicate next assignment
    expect(() =>
      compileSiliconHDL('input a\nlatch q\nnext q = a\nnext q = ~a\noutput y = q')
    ).toThrow(/Duplicate 'next q'/);

    // Reject duplicate output name
    expect(() =>
      compileSiliconHDL('input a\noutput y = a\noutput y = ~a')
    ).toThrow(/Duplicate output name/);

    // Reject reserved operator identifier
    expect(() => compileSiliconHDL('input MUX\noutput y = MUX')).toThrow(/reserved/);
  });

  it('compiles composable 0x02 REF SiliconHDL reusing live X Layer XOR silicon bit-for-bit', () => {
    const refAdder = SILICON_PRESETS.find((p) => p.id === 'ref-full-adder')!;
    const compiled = compileSiliconHDL(refAdder.source, refAdder.title);
    expect(compiled.decoded.valid).toBe(true);
    expect(compiled.refCount).toBe(2);
    expect(compiled.refGatesReused).toBe(8);
    expect(compiled.refMap.size).toBe(1);
    expect(compiled.transistorsRequired).toBeLessThan(8);

    const root: CircuitDefinition = {
      nIn: compiled.nIn,
      nOut: compiled.nOut,
      netlist: compiled.netlist,
    };
    for (let a = 0; a <= 1; a++) {
      for (let b = 0; b <= 1; b++) {
        for (let cin = 0; cin <= 1; cin++) {
          const sum = a + b + cin;
          const res = evaluateOneBeat(root, [a, b, cin], [], compiled.refMap);
          expect(res.outputs).toEqual([sum & 1, (sum >> 1) & 1]);
        }
      }
    }

    // Dead REF pruning + arity guard
    const deadRefSrc = `
      use x = ref 1.2.0.tape
      input a, b
      wire unused = x(a, b)
      output y = a & b
    `;
    const pruned = compileSiliconHDL(deadRefSrc, 'PruneRefTest');
    expect(pruned.refCount).toBe(0);
    expect(pruned.prunedGates).toBeGreaterThan(0);

    expect(() =>
      compileSiliconHDL('use x = ref 1.2.0.tape\ninput a\noutput y = x(a)')
    ).toThrow(/expects 2 input/);
  });
});

describe('Live OKX X Layer Mainnet Integration (Chain ID 196)', () => {
  it('verifies factory seal & matches local TAP-02 evaluation bit-for-bit against X Layer eval/step', async () => {
    const seal = await fetchNetworkSealReport();
    expect(seal.cpuCount).toBeGreaterThan(400);
    expect(seal.factorySealValid).toBe(true);
    expect(seal.siteRegistrySealValid).toBe(true);
    expect(seal.domainBindingSealValid).toBe(true);

    // 1) Combinational: CPU #0 OnlyTestXLayer #1 + SHA-256 certificate tamper detection
    const c0 = CURATED_XLAYER_CIRCUITS[0];
    const b0 = await fetchOnchainCircuitBundle({ cpuIndex: c0.cpuIndex, circuitId: c0.circuitId });
    const audit0 = await runOnchainEquivalenceAudit(b0, 4);
    expect(audit0.allMatched).toBe(true);
    expect(audit0.commitmentSha256).toMatch(/^0x[0-9a-f]{64}$/);
    const okCheck = await verifyCertificateIntegrity(audit0);
    expect(okCheck.valid).toBe(true);
    const tampered = {
      ...audit0,
      vectors: audit0.vectors.map((v, i) => (i === 0 ? { ...v, onchainOutputHex: '0xff' } : v)),
    };
    const tamperCheck = await verifyCertificateIntegrity(tampered);
    expect(tamperCheck.valid).toBe(false);
    const forgedAttest = await verifyCertificateIntegrity({
      ...audit0,
      attestation: {
        scheme: 'EIP-191-personal_sign',
        auditor: '0x000000000000000000000000000000000000dead',
        walletName: 'Fake',
        signedAtUtc: new Date().toISOString(),
        message: 'forged message without commitment',
        signature: '0x1234',
      },
    });
    expect(forgedAttest.valid).toBe(false);

    // 2) Sequential + REF: CPU #1 My4004 #1 (tests opcode 0x02 REF + LATCH on real X Layer!)
    const c1 = CURATED_XLAYER_CIRCUITS[1];
    const b1 = await fetchOnchainCircuitBundle({ cpuIndex: c1.cpuIndex, circuitId: c1.circuitId });
    expect(b1.refMap.size).toBeGreaterThan(0);
    const audit1 = await runOnchainEquivalenceAudit(b1, 4);
    expect(audit1.allMatched).toBe(true);

    // 3) High-density 208-gate: CPU #476 TapeGate #1
    const c3 = CURATED_XLAYER_CIRCUITS[3];
    const b3 = await fetchOnchainCircuitBundle({ cpuIndex: c3.cpuIndex, circuitId: c3.circuitId });
    const audit3 = await runOnchainEquivalenceAudit(b3, 4);
    expect(audit3.allMatched).toBe(true);

    // 3b) SiliconScope's own live-taped-out composable 0x02 REF Full Adder (7.2.12.tape):
    // Verify all 8 truth-table combinations match X Layer mainnet eval() bit-for-bit!
    const bLiveRef = await fetchOnchainCircuitBundle({ cpuIndex: 12, circuitId: 7 });
    expect(bLiveRef.refMap.size).toBeGreaterThan(0);
    const auditLiveRef = await runOnchainEquivalenceAudit(bLiveRef, 8);
    expect(auditLiveRef.vectorsChecked).toBe(8);
    expect(auditLiveRef.allMatched).toBe(true);

    // 4) Dynamic TAPEOUT_FEE() + Preflight check on CPU #0
    const fee = await fetchTapeoutFee(c0.cpuAddress, b0.consensus);
    expect(fee.feeWei).toBeGreaterThan(0n);
    const fullAdder = compileSiliconHDL(SILICON_PRESETS[0].source, 'FullAdder');
    const preflight = await simulateTapeoutPreflight(
      c0.cpuAddress,
      fullAdder.netlist,
      fullAdder.nIn,
      fullAdder.nOut
    );
    expect(preflight.feeWei).toBe(fee.feeWei);

    // 5) Live TAP-10 DeWEB SiteRegistry SHA-256 verification on OnlyTestXLayer #1 container
    expect(b0.containerAddress).toBeTruthy();
    expect(b0.dewebPaths.length).toBeGreaterThan(0);
    const verifiedFile = await fetchAndVerifyDewebFile(
      b0.containerAddress!,
      b0.dewebPaths[0],
      b0.consensus
    );
    expect(verifiedFile.sha256Match).toBe(true);
    expect(verifiedFile.size).toBeGreaterThan(0);

    // 6) Enforce ProcessorFactory.isCPU() rejection on non-TapeOut address (TAP-10 not-tapeout)
    await expect(
      fetchOnchainCircuitBundle({
        cpuAddress: '0x000000000000000000000000000000000000dead',
        circuitId: 1,
      })
    ).rejects.toThrow(/not-tapeout/);
  }, 60_000);
});
