import { describe, expect, it } from 'vitest';
import rawVectors from './fixtures/tap02_vectors.json';
import {
  bytesToHex,
  CircuitDefinition,
  circuitKey,
  decodeAndValidateNetlist,
  evaluateOneBeat,
  hexToBytes,
  stepBytes,
} from '../tap02';

type OfficialVectors = {
  valid: Array<{
    name: string;
    nIn: number;
    nOut: number;
    netlist: string;
    initialState?: string;
    refs?: Array<{ cpu: string; id: number; nIn: number; nOut: number; netlist: string }>;
    truthTable?: Array<{ inputs: string; outputs: string }>;
    beats?: Array<{ inputs: string; outputs: string; newState: string }>;
  }>;
  illFormed: Array<{
    name: string;
    nIn: number;
    nOut: number;
    netlist: string;
    refs?: Array<{ cpu: string; id: number; nIn: number; nOut: number; netlist: string }>;
  }>;
  packingEdgeCases: {
    circuit: string;
    cases: Array<{ case: string; inputs: string; outputs: string }>;
  };
};

describe('Official TAP-02 Reference Test Vectors (TapeOutProtocol/TAPs)', () => {
  const data = rawVectors as unknown as OfficialVectors;

  it('passes all 5 official valid circuit suites (including 256-vector popcount8_3151, toggle, and REF state)', () => {
    for (const v of data.valid) {
      const refMap = new Map<string, CircuitDefinition>();
      if (v.refs) {
        for (const r of v.refs) {
          refMap.set(circuitKey(r.cpu, BigInt(r.id)), {
            cpu: r.cpu.toLowerCase(),
            id: BigInt(r.id),
            nIn: r.nIn,
            nOut: r.nOut,
            netlist: hexToBytes(r.netlist),
          });
        }
      }
      const root: CircuitDefinition = {
        nIn: v.nIn,
        nOut: v.nOut,
        netlist: hexToBytes(v.netlist),
      };
      const dec = decodeAndValidateNetlist(root.netlist, root.nIn, root.nOut);
      expect(dec.valid, `${v.name} should be valid`).toBe(true);

      if (v.truthTable) {
        for (const c of v.truthTable) {
          const res = stepBytes(root, new Uint8Array(0), hexToBytes(c.inputs), refMap);
          expect(bytesToHex(res.outputsBytes, false), `${v.name} inputs=${c.inputs}`).toBe(
            c.outputs.toLowerCase()
          );
        }
      }
      if (v.beats) {
        let state = hexToBytes(v.initialState ?? '');
        for (let i = 0; i < v.beats.length; i++) {
          const b = v.beats[i];
          const res = stepBytes(root, state, hexToBytes(b.inputs), refMap);
          expect(bytesToHex(res.outputsBytes, false), `${v.name} beat ${i} out`).toBe(
            b.outputs.toLowerCase()
          );
          expect(bytesToHex(res.newStateBytes, false), `${v.name} beat ${i} state`).toBe(
            b.newState.toLowerCase()
          );
          state = res.newStateBytes;
        }
      }
    }
  });

  it('rejects all 8 official ill-formed netlists', () => {
    for (const bad of data.illFormed) {
      const refMap = new Map<string, CircuitDefinition>();
      if (bad.refs) {
        for (const r of bad.refs) {
          refMap.set(circuitKey(r.cpu, BigInt(r.id)), {
            cpu: r.cpu.toLowerCase(),
            id: BigInt(r.id),
            nIn: r.nIn,
            nOut: r.nOut,
            netlist: hexToBytes(r.netlist),
          });
        }
      }
      const root: CircuitDefinition = {
        nIn: bad.nIn,
        nOut: bad.nOut,
        netlist: hexToBytes(bad.netlist),
      };
      expect(() => evaluateOneBeat(root, [], [], refMap), `illFormed ${bad.name} must throw`).toThrow();
    }
  });

  it('passes all 5 official §5 bit-packing lenient edge cases', () => {
    const ec = data.packingEdgeCases;
    const nandVec = data.valid.find((x) => x.name === ec.circuit)!;
    const root: CircuitDefinition = {
      nIn: nandVec.nIn,
      nOut: nandVec.nOut,
      netlist: hexToBytes(nandVec.netlist),
    };
    for (const c of ec.cases) {
      const res = stepBytes(root, new Uint8Array(0), hexToBytes(c.inputs));
      expect(bytesToHex(res.outputsBytes, false), `packing ${c.case}`).toBe(c.outputs.toLowerCase());
    }
  });
});
