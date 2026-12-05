/**
 * Verified immutable TAP-02 netlist snapshots from OKX X Layer Mainnet (Chain ID 196).
 *
 * On TapeOut Protocol, once a circuit is taped out (`tapeout()`), its binary netlist,
 * I/O widths, latch state count, and deterministic ERC-6551 container address are
 * append-only and immutable forever. Pre-seeding these verified bytes enables 0ms
 * instant first paint while live Dual-RPC block quorum hydrates in the background.
 */

import { CircuitDefinition, CircuitKey, circuitKey, hexToBytes } from './tap02';
import type { ConsensusProof, OnchainCircuitBundle } from './xlayerRpc';

const BOOTSTRAP_CONSENSUS: ConsensusProof = {
  mode: 'single-fallback',
  pinnedBlock: 0,
  pinnedBlockHex: '0x0',
  operators: [],
};

const ONLYTEST_CPU = '0x839bdd6fa7a66416a609a735e11de5411b98574e';
const ONLYTEST_HEX = '0x00000002000003000000020000040000000300000400000005000006';
const SUBCIRCUIT_102_CPU = '0xf044d395c91e77459e6b2155015e14f0dd9b349f';
const SUBCIRCUIT_102_HEX =
  '0x0100000701000009000000020000020000000300000300000004000005000000060000060000000200000500000008000008000000070000070000000a00000a';

interface RawSnapshotSpec {
  cpuIndex: number | null;
  cpuName: string;
  cpuAddress: string;
  circuitId: bigint;
  canonicalTapeName: string;
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  netlistHex: string;
  owner: string;
  containerAddress: string;
  isContainerOpened: boolean;
  isContainerLive: boolean;
  dewebPathCount: number;
  dewebPaths: string[];
  includeRef102?: boolean;
  includeRefOnlyTest?: boolean;
}

const RAW_SNAPSHOTS: RawSnapshotSpec[] = [
  {
    cpuIndex: 0,
    cpuName: 'OnlyTestXLayer',
    cpuAddress: '0x839bdd6fa7a66416a609a735e11de5411b98574e',
    circuitId: 1n,
    canonicalTapeName: '1.2.0.tape',
    nIn: 2,
    nOut: 1,
    nState: 0,
    gateCount: 4,
    netlistHex: '0x00000002000003000000020000040000000300000400000005000006',
    owner: '0x571d447f4f24688ec35ccf07f1d6993655f6af15',
    containerAddress: '0xe2e5ffd861c8a0b50ce21a7bcbdd6bb5aac250ab',
    isContainerOpened: true,
    isContainerLive: false,
    dewebPathCount: 1,
    dewebPaths: ['.well-known/taperelay.json'],
  },
  {
    cpuIndex: 1,
    cpuName: 'My4004',
    cpuAddress: '0x0565ea48ca41ae559d8d491dbb0a9ec945db551b',
    circuitId: 1n,
    canonicalTapeName: '1.2.1.tape',
    nIn: 0,
    nOut: 1,
    nState: 2,
    gateCount: 10,
    netlistHex: '0x02f044d395c91e77459e6b2155015e14f0dd9b349f00000000000000660001',
    owner: '0xa2e4592ebbd0a08cf49dc306358b064587ab3362',
    containerAddress: '0x374fa57399f356030847eb0c56851be9a1194e5d',
    isContainerOpened: false,
    isContainerLive: false,
    dewebPathCount: 0,
    dewebPaths: [],
    includeRef102: true,
  },
  {
    cpuIndex: 2,
    cpuName: 'Xehemoth',
    cpuAddress: '0xe0ef4fffd869cbd24b2f83e6d2d83109937e05ff',
    circuitId: 1n,
    canonicalTapeName: '1.2.2.tape',
    nIn: 2,
    nOut: 1,
    nState: 0,
    gateCount: 3,
    netlistHex: '0x000000020000030000000400000400000005000005',
    owner: '0x1cc445da5d717fe8648b0d161dd8ba395a75077a',
    containerAddress: '0xfe3218367d05c32654cf9b60c82c39c2bef448f2',
    isContainerOpened: true,
    isContainerLive: true,
    dewebPathCount: 2,
    dewebPaths: ['index.html', '.well-known/taperelay.json'],
  },
  {
    cpuIndex: 476,
    cpuName: 'TapeGate',
    cpuAddress: '0xb57a16b229594393d6aed95fd3279442c470de8d',
    circuitId: 1n,
    canonicalTapeName: '1.2.476.tape',
    nIn: 32,
    nOut: 1,
    nState: 0,
    gateCount: 208,
    netlistHex:
      '0x0000000200000200000022000012000000230000230000000200001200000002000025000000120000250000002600002700000028000028000000290000010000002a00002a000000240000240000002b00002b0000002c00002d000000030000030000002f0000130000003000003000000003000013000000030000320000001300003200000033000034000000350000350000003600002e0000003700003700000031000031000000380000380000003900003a000000040000040000003c0000140000003d00003d000000040000140000000400003f0000001400003f00000040000041000000420000420000004300003b000000440000440000003e00003e000000450000450000004600004700000005000005000000490000150000004a00004a000000050000150000000500004c0000001500004c0000004d00004e0000004f00004f00000050000048000000510000510000004b00004b00000052000052000000530000540000000600000600000056000016000000570000570000000600001600000006000059000000160000590000005a00005b0000005c00005c0000005d0000550000005e00005e000000580000580000005f00005f0000006000006100000007000007000000630000170000006400006400000007000017000000070000660000001700006600000067000068000000690000690000006a0000620000006b00006b000000650000650000006c00006c0000006d00006e00000008000008000000700000180000007100007100000008000018000000080000730000001800007300000074000075000000760000760000007700006f0000007800007800000072000072000000790000790000007a00007b000000090000090000007d0000190000007e00007e00000009000019000000090000800000001900008000000081000082000000830000830000008400007c000000850000850000007f00007f00000086000086000000870000880000000a00000a0000008a00001a0000008b00008b0000000a00001a0000000a00008d0000001a00008d0000008e00008f0000009000009000000091000089000000920000920000008c00008c00000093000093000000940000950000000b00000b0000009700001b000000980000980000000b00001b0000000b00009a0000001b00009a0000009b00009c0000009d00009d0000009e0000960000009f00009f00000099000099000000a00000a0000000a10000a20000000c00000c000000a400001c000000a50000a50000000c00001c0000000c0000a70000001c0000a7000000a80000a9000000aa0000aa000000ab0000a3000000ac0000ac000000a60000a6000000ad0000ad000000ae0000af0000000d00000d000000b100001d000000b20000b20000000d00001d0000000d0000b40000001d0000b4000000b50000b6000000b70000b7000000b80000b0000000b90000b9000000b30000b3000000ba0000ba000000bb0000bc0000000e00000e000000be00001e000000bf0000bf0000000e00001e0000000e0000c10000001e0000c1000000c20000c3000000c40000c4000000c50000bd000000c60000c6000000c00000c0000000c70000c7000000c80000c90000000f00000f000000cb00001f000000cc0000cc0000000f00001f0000000f0000ce0000001f0000ce000000cf0000d0000000d10000d1000000d20000ca000000d30000d3000000cd0000cd000000d40000d4000000d50000d600000010000010000000d8000020000000d90000d900000010000020000000100000db000000200000db000000dc0000dd000000de0000de000000df0000d7000000e00000e0000000da0000da000000e10000e1000000e20000e300000011000011000000e5000021000000e60000e600000011000021000000110000e8000000210000e8000000e90000ea000000eb0000eb000000ec0000e4000000ed0000ed000000e70000e7000000ee0000ee000000ef0000f0',
    owner: '0x2e69a524fda9fa745ab7db34b793a5d231390385',
    containerAddress: '0xc8888e01daf0e3386edd8e1986527067b7535620',
    isContainerOpened: true,
    isContainerLive: false,
    dewebPathCount: 1,
    dewebPaths: ['index.html'],
  },
  {
    cpuIndex: 12,
    cpuName: 'Tapeout',
    cpuAddress: '0x10af08dc3a03076d6e58054392c357ba22873c24',
    circuitId: 7n,
    canonicalTapeName: '7.2.12.tape',
    nIn: 3,
    nOut: 2,
    nState: 0,
    gateCount: 15,
    netlistHex:
      '0x02839bdd6fa7a66416a609a735e11de5411b98574e0000000000000001020100000200000302839bdd6fa7a66416a609a735e11de5411b98574e0000000000000001020100000500000400000002000003000000040000050000000700000800000006000006000000090000090000000100000a0000000100000b',
    owner: '0xa0e8b3df7654cd60dba28a81d82d60f54158f3a3',
    containerAddress: '0x1d0b12d5dbaff9970c3dd7382337266ef82b1d4d',
    isContainerOpened: false,
    isContainerLive: false,
    dewebPathCount: 0,
    dewebPaths: [],
    includeRefOnlyTest: true,
  },
  {
    cpuIndex: null,
    cpuName: 'BEM OTC',
    cpuAddress: SUBCIRCUIT_102_CPU,
    circuitId: 102n,
    canonicalTapeName: '0xf044d395#102',
    nIn: 0,
    nOut: 1,
    nState: 2,
    gateCount: 10,
    netlistHex: SUBCIRCUIT_102_HEX,
    owner: '0x983317279a43e19a9000950e1db64ab1ab4a959e',
    containerAddress: '0xdd7a0bb0a727740a4c0a3d6b554e31726a2e6708',
    isContainerOpened: false,
    isContainerLive: false,
    dewebPathCount: 0,
    dewebPaths: [],
  },
];

export function buildCuratedBootstrapBundles(): Map<string, OnchainCircuitBundle> {
  const sub102Bytes = hexToBytes(SUBCIRCUIT_102_HEX.slice(2));
  const onlyTestBytes = hexToBytes(ONLYTEST_HEX.slice(2));
  const map = new Map<string, OnchainCircuitBundle>();

  for (const s of RAW_SNAPSHOTS) {
    const netlist = hexToBytes(s.netlistHex.slice(2));
    const refMap = new Map<CircuitKey, CircuitDefinition>();
    if (s.includeRef102) {
      refMap.set(circuitKey(SUBCIRCUIT_102_CPU, 102n), {
        cpu: SUBCIRCUIT_102_CPU,
        id: 102n,
        nIn: 0,
        nOut: 1,
        netlist: sub102Bytes,
      });
    }
    if (s.includeRefOnlyTest) {
      refMap.set(circuitKey(ONLYTEST_CPU, 1n), {
        cpu: ONLYTEST_CPU,
        id: 1n,
        nIn: 2,
        nOut: 1,
        netlist: onlyTestBytes,
      });
    }
    const cacheKey = `default::${s.cpuAddress.toLowerCase()}#${s.circuitId.toString()}`;
    map.set(cacheKey, {
      cpuIndex: s.cpuIndex,
      cpuAddress: s.cpuAddress.toLowerCase(),
      cpuName: s.cpuName,
      circuitId: s.circuitId,
      canonicalTapeName: s.canonicalTapeName,
      nIn: s.nIn,
      nOut: s.nOut,
      nState: s.nState,
      gateCount: s.gateCount,
      netlist,
      netlistHex: s.netlistHex,
      owner: s.owner,
      containerAddress: s.containerAddress,
      isContainerOpened: s.isContainerOpened,
      isContainerLive: s.isContainerLive,
      dewebPathCount: s.dewebPathCount,
      dewebPaths: [...s.dewebPaths],
      refMap,
      consensus: BOOTSTRAP_CONSENSUS,
    });
  }

  return map;
}
