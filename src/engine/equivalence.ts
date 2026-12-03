/**
 * TAP-02 §7 Onchain Equivalence Verifier (Proof-of-Design Certificate Generator)
 * Compares local TAP-02 evaluation bit-for-bit against OKX X Layer onchain eval()/step()
 * under dual-RPC consensus (OKX + dRPC).
 */

import {
  bytesToHex,
  CircuitDefinition,
  evaluateOneBeat,
  packBitsLSB,
  unpackBitsLSB,
} from './tap02';
import {
  callOnchainEvalOrStep,
  OnchainCircuitBundle,
  probeDualOperators,
  XLAYER_CONFIG,
} from './xlayerRpc';

export interface EquivalenceVectorResult {
  index: number;
  label: string;
  inputHex: string;
  stateInHex: string;
  localOutputHex: string;
  onchainOutputHex: string;
  localNewStateHex: string;
  onchainNewStateHex: string;
  match: boolean;
}

export interface EquivalenceCertificate {
  spec: 'TAP-02/1.0-Equivalence-Audit';
  verifiedAtUtc: string;
  network: string;
  chainId: number;
  pinnedBlock: number;
  consensusMode: string;
  rpcOperators: Array<{ label: string; endpoint: string; ok: boolean; latencyMs: number }>;
  factorySealBeacon: string;
  factorySealCircuitImpl: string;
  target: {
    canonicalName: string;
    cpuAddress: string;
    cpuName: string;
    circuitId: string;
    nIn: number;
    nOut: number;
    nState: number;
    gateCount: number;
    netlistBytes: number;
    refDependencies: string[];
  };
  vectorsChecked: number;
  allMatched: boolean;
  vectors: EquivalenceVectorResult[];
}

export async function runOnchainEquivalenceAudit(
  bundle: OnchainCircuitBundle,
  sampleCount = 8,
  onProgress?: (done: number, total: number) => void
): Promise<EquivalenceCertificate> {
  const rootDef: CircuitDefinition = {
    cpu: bundle.cpuAddress,
    id: bundle.circuitId,
    nIn: bundle.nIn,
    nOut: bundle.nOut,
    netlist: bundle.netlist,
  };

  const results: EquivalenceVectorResult[] = [];
  let activeConsensus =
    bundle.consensus.pinnedBlock > 0 ? bundle.consensus : await probeDualOperators();

  if (bundle.nState === 0) {
    // Combinational: exhaustively check up to 16 vectors if nIn <= 4, otherwise deterministic boundary + PRNG vectors
    const exhaustive = bundle.nIn <= 4;
    const total = exhaustive ? Math.min(1 << bundle.nIn, Math.max(4, sampleCount)) : sampleCount;

    for (let i = 0; i < total; i++) {
      const inBits = new Array<number>(bundle.nIn).fill(0);
      if (exhaustive) {
        for (let b = 0; b < bundle.nIn; b++) inBits[b] = (i >> b) & 1;
      } else if (i === 0) {
        // all zeros
      } else if (i === 1) {
        inBits.fill(1);
      } else {
        // deterministic LCG pattern for reproducible audits
        let seed = (i + 1) * 2654435761;
        for (let b = 0; b < bundle.nIn; b++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          inBits[b] = (seed >>> 24) & 1;
        }
      }

      const inBytes = packBitsLSB(inBits);
      const local = evaluateOneBeat(rootDef, inBits, [], bundle.refMap);
      const chain = await callOnchainEvalOrStep(
        bundle.cpuAddress,
        bundle.circuitId,
        0,
        new Uint8Array(0),
        inBytes,
        activeConsensus
      );
      activeConsensus = chain.consensus;

      const localHex = bytesToHex(local.outputsBytes, true);
      const chainHex = bytesToHex(chain.outputsBytes, true);

      results.push({
        index: i,
        label: exhaustive ? `Truth #${i}` : i === 0 ? 'All-0' : i === 1 ? 'All-1' : `Vec #${i}`,
        inputHex: bytesToHex(inBytes, true),
        stateInHex: '0x',
        localOutputHex: localHex,
        onchainOutputHex: chainHex,
        localNewStateHex: '0x',
        onchainNewStateHex: '0x',
        match: localHex === chainHex,
      });
      onProgress?.(i + 1, total);
    }
  } else {
    // Sequential: step state across N consecutive beats from zero state
    const beats = Math.max(4, Math.min(sampleCount, 12));
    let curStateBits = new Array<number>(bundle.nState).fill(0);

    for (let beat = 0; beat < beats; beat++) {
      const inBits = new Array<number>(bundle.nIn).fill(0);
      for (let b = 0; b < bundle.nIn; b++) {
        inBits[b] = ((beat + 1) >> b) & 1;
      }
      const inBytes = packBitsLSB(inBits);
      const stBytes = packBitsLSB(curStateBits);

      const local = evaluateOneBeat(rootDef, inBits, curStateBits, bundle.refMap);
      const chain = await callOnchainEvalOrStep(
        bundle.cpuAddress,
        bundle.circuitId,
        bundle.nState,
        stBytes,
        inBytes,
        activeConsensus
      );
      activeConsensus = chain.consensus;

      const localOutHex = bytesToHex(local.outputsBytes, true);
      const chainOutHex = bytesToHex(chain.outputsBytes, true);
      const localStHex = bytesToHex(local.newStateBytes, true);
      const chainStHex = bytesToHex(chain.newStateBytes, true);

      results.push({
        index: beat,
        label: `Beat ${beat + 1}`,
        inputHex: bytesToHex(inBytes, true),
        stateInHex: bytesToHex(stBytes, true),
        localOutputHex: localOutHex,
        onchainOutputHex: chainOutHex,
        localNewStateHex: localStHex,
        onchainNewStateHex: chainStHex,
        match: localOutHex === chainOutHex && localStHex === chainStHex,
      });

      curStateBits = unpackBitsLSB(chain.newStateBytes, bundle.nState);
      onProgress?.(beat + 1, beats);
    }
  }

  return {
    spec: 'TAP-02/1.0-Equivalence-Audit',
    verifiedAtUtc: new Date().toISOString(),
    network: XLAYER_CONFIG.name,
    chainId: XLAYER_CONFIG.chainId,
    pinnedBlock: activeConsensus.pinnedBlock,
    consensusMode: activeConsensus.mode,
    rpcOperators: activeConsensus.operators.map((o) => ({
      label: o.label,
      endpoint: o.endpoint,
      ok: o.ok,
      latencyMs: o.latencyMs,
    })),
    factorySealBeacon: XLAYER_CONFIG.expectedImpl.circuitBeacon,
    factorySealCircuitImpl: XLAYER_CONFIG.expectedImpl.circuitImpl,
    target: {
      canonicalName: bundle.canonicalTapeName,
      cpuAddress: bundle.cpuAddress,
      cpuName: bundle.cpuName,
      circuitId: bundle.circuitId.toString(),
      nIn: bundle.nIn,
      nOut: bundle.nOut,
      nState: bundle.nState,
      gateCount: bundle.gateCount,
      netlistBytes: bundle.netlist.length,
      refDependencies: Array.from(bundle.refMap.keys()),
    },
    vectorsChecked: results.length,
    allMatched: results.every((r) => r.match),
    vectors: results,
  };
}
