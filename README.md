# SiliconScope · OKX X Layer TapeOut Circuit Analyzer & TAP-02 Workbench

> **Live Demo:** https://siliconscope.vercel.app/  
> **Demo Video (2m50s):** https://youtu.be/Wfn346v8bjc  
> **GitHub Repository:** https://github.com/e2289450629/siliconscope  
> **Target Network:** OKX X Layer Mainnet (Chain ID `196`, TapeOut Area Code `2`)

**SiliconScope** is a zero-server, pure-client hardware logic analyzer, **SiliconHDL-to-TAP-02** compiler, and **Dual-RPC Bit-Exact Equivalence Prover** built natively for the **TapeOut Protocol** on **OKX X Layer (Chain ID `196`, Area Code `2`)**.

> Live Chain Verified: Connects directly from the browser to **OKX Primary RPC** (`https://rpc.xlayer.tech`) and **dRPC** (`https://xlayer.drpc.org`) under **TAP-10 §4.1** byte-for-byte pinned-block quorum, auditing 485+ live TapeOut processors on X Layer Mainnet.

### Live Mainnet Proof — Composable `0x02 REF` Chip Taped Out by SiliconScope
SiliconScope is not just a read-only viewer: we compiled our **`Composable 1-Bit Full Adder`** in SiliconHDL Studio (reusing genesis X Layer XOR silicon `1.2.0.tape` twice via `0x02 REF`, burning only **7 local NAND transistors** for a **15-gate Full Adder**) and taped it out live on OKX X Layer Mainnet:
- **Live Onchain Circuit:** **`7.2.12.tape`** (`CPU #12`, Circuit `#7` · 123 bytes · 8/8 truth-table vectors verified onchain)
- **Inspect & Verify Live in SiliconScope:** https://siliconscope.vercel.app/?target=7.2.12.tape&view=proof
- **OKLink Mainnet TapeOut Transaction (Block `#77,682,482`):** https://www.oklink.com/xlayer/tx/0x7f397df892cfff04f951a29b0d5b09e136991238b558833188d238d4a45e041f

### Direct Deep-Links (Live on X Layer Mainnet)
- **SiliconScope Live `0x02 REF` Chip (`7.2.12.tape`) + 8/8 Proof:** https://siliconscope.vercel.app/?target=7.2.12.tape&view=proof
- **Genesis XOR Cell (`1.2.0.tape`) + Proof:** https://siliconscope.vercel.app/?target=1.2.0.tape&view=proof
- **Sequential REF Oscillator (`My4004 #1`):** https://siliconscope.vercel.app/?target=1.2.1.tape
- **208-Gate `TapeGate #1` + Live DeWEB Sandbox:** https://siliconscope.vercel.app/?target=1.2.476.tape&view=deweb
- **Composable `0x02 REF` SiliconHDL Studio + Native Mint:** https://siliconscope.vercel.app/?view=compiler

---

## Live Product Preview (OKX X Layer Mainnet)

### 1. Live Gate-Level Wafer Bench & Oscilloscope (`7.2.12.tape` Composable `0x02 REF` Chip)
![SiliconScope Live Wafer & Logic Bench inspecting 7.2.12.tape on OKX X Layer](docs/screenshots/01-bench-7212-ref.png)

### 2. Composable `0x02 REF` SiliconHDL Studio & Native ERC-1155 Minting
![SiliconScope Composable 0x02 REF SiliconHDL Compiler Studio](docs/screenshots/02-compiler-ref-studio.png)

### 3. TAP-10 DeWEB Isolated Sandbox Browser & SHA-256 Digest Audit (`TapeGate #1`)
![SiliconScope TAP-10 DeWEB Live Sandbox running TapeGate Agent onchain](docs/screenshots/03-deweb-sandbox-tapegate.png)

---

## Why SiliconScope Matters

TapeOut turns X Layer into an onchain silicon wafer where every circuit NFT is a deterministic netlist of `NAND (0x00)`, `LATCH (0x01)`, and recursive `REF (0x02)` subcircuits (TAP-02), and every circuit container is an ERC-6551 DeWEB host (TAP-10).

Until now, builders taping out circuits on X Layer had no dedicated workbench to:
1. **Inspect & visualize** live onchain circuits (such as `My4004 #1`, `Xehemoth #1`, or 208-gate `TapeGate #1`) at the gate and trace level;
2. **Verify bit-exact equivalence** between offchain simulators and X Layer's onchain `eval()` / `step()` execution under independent multi-RPC consensus (TAP-02 §7);
3. **Compile human-readable hardware descriptions (HDL)** into canonical, minimal TAP-02 netlist bytes with static §3 rule auditing and one-click `tapeout()` wallet broadcast;
4. **Audit protocol proxy seals** (`ProcessorFactory`, `SiteRegistry`, `DomainBinding` ERC-1967 implementation slots) and inspect ERC-6551 DeWEB container readiness.

---

## Key Features

### 1. Live X Layer Silicon Scope (TAP-02 + TAP-10)
- Resolves any X Layer circuit by canonical DeWEB name (`1.2.0.tape`), shorthand (`#1@2.1`), or contract address (`0xb57a...de8d#1`).
- Recursively resolves `0x02 REF` subcircuit dependencies at a single pinned block across **OKX + dRPC** independent operators.
- Renders an interactive **SVG Gate-Level Schematic** with live copper/green signal propagation and click-to-highlight wire tracing.
- Includes a **Disassembled TAP-02 Opcode Inspector** showing exact byte offsets, gate operands, and live bit states.

### 2. Interactive Logic Analyzer & Timing Oscilloscope
- Hardware **DIP Switch Bank** for toggling circuit inputs in real time.
- Multi-beat **Digital Timing Waveform** supporting combinational and sequential (`LATCH` + `REF`) circuits (`Step 1 Beat`, `Clock 8 Beats`, `Reset Trace`).

### 3. Onchain Bit-Exact Equivalence Prover & Verifiable Proofs (TAP-02 §7)
- Runs exhaustive truth-table or multi-beat sequential state vectors locally and compares every output and `newState` bit against X Layer's live `eval(id, inputs)` / `step(id, state, inputs)` contracts.
- Exports a tamper-evident **TAP-02 §7 JSON Audit Certificate** sealed with a **WebCrypto SHA-256 commitment**, pinned block number, dual-RPC quorum proof, REF dependency tree, optional **EIP-191 wallet attestation signature** (`Sign Proof`), and built-in **Verify JSON** independent tamper checker.

### 4. Composable `0x02 REF` SiliconHDL → TAP-02 Compiler Studio
- Compiles combinational, sequential, and **composable `0x02 REF` onchain IP imports** (`use xor_die = ref 1.2.0.tape`, `input`, `latch`, `wire`, `next`, `output`, `~ & | ^ NAND NOR XNOR MUX`) into canonical TAP-02 netlist bytes with memoization, double-negation peephole optimization, and backward dead-gate pruning.
- Built-in presets: **Composable Full Adder (Onchain `0x02 REF` reusing `1.2.0.tape` · -8 local transistors)**, **1-Bit Full Adder**, **4-Bit Synchronous Counter**, **2-Bit Programmable ALU**, **4-Bit LFSR PRNG**, and **2-of-3 Multisig Majority Gate**.
- Static 6-point TAP-02 §3 compliance checklist, one-click load into Live Oscilloscope (with live REF drill-down), `tapeout()` calldata export, and direct **OKX Wallet / MetaMask** X Layer broadcast.

### 5. Live TAP-10 DeWEB Sandbox Browser, SHA-256 Verifier & Site Packager
- Reads live `SiteRegistry` manifests for any circuit's ERC-6551 container (`TapeGate #1`, `Xehemoth #1`, `OnlyTestXLayer #1`), fetches all raw bytes under dual-RPC quorum, verifies integrity byte-for-byte with native browser `SHA-256`, and **renders live onchain HTML/SVG DeWEB apps inside an isolated browser sandbox** (`tape://...`).
- Includes a client-side **TAP-10 DeWEB Site Packager & 24 KB Chunk Planner** to compute local WebCrypto SHA-256 digests and export TAP-10 upload manifests with zero server dependency.

### 6. Paginated Multi-Circuit CPU Registry, Dynamic `TAPEOUT_FEE()` & ERC-1967 Seal Audit
- Live paginated index (`Genesis 0..` / `Newest`) across all **485+ deployed CPUs** on X Layer `ProcessorFactory` (`0x1f09daefa827f02cbb40967cc91b259763760761`) with direct index jump, name/address filtering, and multi-circuit probing (`#1`, `#2`, `#3`, `#N`).
- Dynamically queries each CPU contract's `TAPEOUT_FEE()` (`0xadfb2b69`, currently `0.0013 OKB` on X Layer) with wallet-free `eth_call` preflight simulation before broadcasting `tapeout()`.
- Automated test suite (**16/16 passing**) verifies all official `TapeOutProtocol/TAPs` TAP-02 reference vectors (256-case `popcount8_3151`, sequential latches, REF subcircuits, 8 ill-formed rejections, 5 §5 packing edge cases), composable `0x02 REF` HDL compilation, certificate SHA-256 tamper detection, and live X Layer Mainnet integration.

---

## Verified X Layer Mainnet Contracts (Chain ID 196)

| Contract | X Layer Mainnet Address | Role |
| :--- | :--- | :--- |
| **ProcessorFactory** | `0x1f09daefa827f02cbb40967cc91b259763760761` | Append-only registry of X Layer TapeOut CPUs (`cpuCount`, `cpuAt`) |
| **Container Opener** | `0x536add8f30f03b69f6fbf29d425a816a0dc50106` | Deterministic ERC-6551 container derivation (`accountOf`, `isOpened`) |
| **SiteRegistry (Proxy)** | `0xd6efb7adcc9c83dc4924ad56f6a8e4e969b9adb6` | Onchain DeWEB file storage & manifest (`pathCount`, `pathsRange`) |
| **DomainBinding (Proxy)** | `0x68809fd2fb343aa57d0aeb7f33defe477c9666f9` | `.tape` name & container liveness (`isContainerLive`) |

---

## Quick Start & Tests

```bash
npm install
npm test        # Runs TAP-02 unit tests, HDL compiler proofs & live X Layer mainnet equivalence tests
npm run dev     # Starts local workbench at http://localhost:5173
npm run build   # Production zero-server static bundle (~120 kB gzipped, DeWEB-ready)
```

---

## Target Audience, GTM & Sustainability Model

- **Target Audience:** Onchain hardware designers, TapeOut circuit builders, Proof-of-Design (PoD) auditors, DeWEB publishers, and university digital logic educators on OKX X Layer.
- **Go-to-Market:** Zero-install browser URL + deployable directly onto a TapeOut `.tape` DeWEB container on X Layer; integrates natively with OKX Wallet and links directly from X Layer circuit explorers.
- **Revenue / Utility Model:** Core analyzer, compiler, and TAP-02 prover remain 100% free and open-source (MIT); sustainable revenue comes from optional **Verified Circuit Badge & Automated PoD Audit Certificates**, institutional multi-circuit Verilog-to-TAP02 synthesis pipelines, and one-click DeWEB site packaging for X Layer builders.

## License

MIT
