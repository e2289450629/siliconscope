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
  mergeConsensus,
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

export interface CertificateAttestation {
  scheme: 'EIP-191-personal_sign';
  auditor: string;
  walletName: string;
  signedAtUtc: string;
  message: string;
  signature: string;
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
  commitmentSha256: string;
  attestation?: CertificateAttestation;
}

export async function computeCertificateCommitment(
  cert: Omit<EquivalenceCertificate, 'commitmentSha256' | 'attestation'>
): Promise<string> {
  const canonical = JSON.stringify({
    spec: cert.spec,
    verifiedAtUtc: cert.verifiedAtUtc,
    network: cert.network,
    chainId: cert.chainId,
    pinnedBlock: cert.pinnedBlock,
    consensusMode: cert.consensusMode,
    rpcOperators: cert.rpcOperators,
    factorySealBeacon: cert.factorySealBeacon,
    factorySealCircuitImpl: cert.factorySealCircuitImpl,
    target: cert.target,
    vectorsChecked: cert.vectorsChecked,
    allMatched: cert.allMatched,
    vectors: cert.vectors,
  });
  const encoded = new TextEncoder().encode(canonical);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest), true).toLowerCase();
}

export async function verifyCertificateIntegrity(raw: unknown): Promise<{
  valid: boolean;
  reason: string;
  cert?: EquivalenceCertificate;
}> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reason: 'JSON payload is not an object.' };
  }
  const c = raw as Partial<EquivalenceCertificate>;
  if (c.spec !== 'TAP-02/1.0-Equivalence-Audit' || !c.target || !Array.isArray(c.vectors)) {
    return { valid: false, reason: 'Not a valid TAP-02/1.0-Equivalence-Audit certificate.' };
  }
  if (typeof c.commitmentSha256 !== 'string' || !/^0x[0-9a-f]{64}$/i.test(c.commitmentSha256)) {
    return {
      valid: false,
      reason: 'Certificate is missing a valid SHA-256 commitment digest.',
    };
  }
  const recomputed = await computeCertificateCommitment({
    spec: c.spec,
    verifiedAtUtc: c.verifiedAtUtc ?? '',
    network: c.network ?? XLAYER_CONFIG.name,
    chainId: c.chainId ?? XLAYER_CONFIG.chainId,
    pinnedBlock: c.pinnedBlock ?? 0,
    consensusMode: c.consensusMode ?? '',
    rpcOperators: c.rpcOperators ?? [],
    factorySealBeacon: c.factorySealBeacon ?? '',
    factorySealCircuitImpl: c.factorySealCircuitImpl ?? '',
    target: c.target,
    vectorsChecked: c.vectorsChecked ?? c.vectors.length,
    allMatched: Boolean(c.allMatched),
    vectors: c.vectors,
  });
  if (recomputed !== c.commitmentSha256.toLowerCase()) {
    return {
      valid: false,
      reason: `Tampered certificate! Expected commitment ${c.commitmentSha256.slice(0, 18)}..., recomputed ${recomputed.slice(0, 18)}...`,
    };
  }
  if (c.vectors.length === 0) {
    return {
      valid: false,
      reason: 'Certificate contains 0 proof vectors and cannot attest equivalence.',
    };
  }
  if (c.vectorsChecked !== c.vectors.length) {
    return {
      valid: false,
      reason: `Certificate vector count mismatch (vectorsChecked=${String(c.vectorsChecked)}, actual=${c.vectors.length}).`,
    };
  }
  if (c.consensusMode === 'mismatch') {
    return {
      valid: false,
      reason: 'Certificate recorded a TAP-10 §4.1 RPC consensus mismatch.',
    };
  }
  const vectorsValid = c.vectors.every(
    (v) =>
      Boolean(v) &&
      v.match === true &&
      typeof v.localOutputHex === 'string' &&
      typeof v.onchainOutputHex === 'string' &&
      typeof v.localNewStateHex === 'string' &&
      typeof v.onchainNewStateHex === 'string' &&
      v.localOutputHex.toLowerCase() === v.onchainOutputHex.toLowerCase() &&
      v.localNewStateHex.toLowerCase() === v.onchainNewStateHex.toLowerCase()
  );
  let attestationNote = '';
  if (c.attestation) {
    const validSigHex =
      typeof c.attestation.signature === 'string' && /^0x[0-9a-f]{130}$/i.test(c.attestation.signature);
    const validAuditor =
      typeof c.attestation.auditor === 'string' && /^0x[0-9a-f]{40}$/i.test(c.attestation.auditor);
    const bindsCommitment =
      typeof c.attestation.message === 'string' &&
      c.attestation.message.toLowerCase().includes(recomputed);
    if (!validSigHex || !validAuditor || !bindsCommitment) {
      return {
        valid: false,
        reason:
          'SHA-256 vector commitment is intact, but attached EIP-191 attestation metadata is malformed or does not bind this commitment hash.',
      };
    }
    attestationNote = ` · EIP-191 attestation attached (claimed auditor ${c.attestation.auditor.slice(
      0,
      8
    )}...${c.attestation.auditor.slice(-4)}; verify signature via ecrecover)`;
  }

  return {
    valid: vectorsValid && Boolean(c.allMatched),
    reason:
      vectorsValid && c.allMatched
        ? `SHA-256 commitment verified (${c.vectors.length}/${c.vectors.length} vectors matched at block #${c.pinnedBlock?.toLocaleString()}${attestationNote}).`
        : 'Commitment intact, but certificate recorded vector mismatch.',
    cert: c as EquivalenceCertificate,
  };
}

export async function runOnchainEquivalenceAudit(
  bundle: OnchainCircuitBundle,
  sampleCount = 8,
  onProgress?: (done: number, total: number) => void,
  customRpcUrl?: string
): Promise<EquivalenceCertificate> {
  const rootDef: CircuitDefinition = {
    cpu: bundle.cpuAddress,
    id: bundle.circuitId,
    nIn: bundle.nIn,
    nOut: bundle.nOut,
    netlist: bundle.netlist,
  };

  const results: EquivalenceVectorResult[] = [];
  // Probe a fresh pinned block (uses 8s dedup cache) so audits never fail on pruned historical blocks
  let activeConsensus = await probeDualOperators(customRpcUrl);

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
      activeConsensus = mergeConsensus(activeConsensus, chain.consensus);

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
      activeConsensus = mergeConsensus(activeConsensus, chain.consensus);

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

  const baseCert: Omit<EquivalenceCertificate, 'commitmentSha256' | 'attestation'> = {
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
  const commitmentSha256 = await computeCertificateCommitment(baseCert);

  return {
    ...baseCert,
    commitmentSha256,
  };
}
