# dsh-x86-tutor
[简体中文](./README.md) | **English**

<img src="./icon.svg" width="64" height="64" align="right" alt="dsh-x86-tutor icon" />

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-%3E%3D0.2.0-4F46E5.svg)](https://github.com/deepseek-ai)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-16A34A.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Runtime%20Deps-0-0EA5E9.svg)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B.svg)](./LICENSE)

`dsh-x86-tutor` is a [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) plugin for **8086 real-mode architecture, 16/32-bit x86 assembly programming, real assembler verification, and classic peripheral interface chips (`8255A`, `8253/8254`, `8259A`, `8251A`)**.

---

## What Is This Plugin For?

General-purpose LLMs frequently fail on low-level x86 coursework and 8086 driver snippets in three predictable ways: **dropping bits in 20-bit address or control-word math, leaking 64-bit or mixed `MASM`/`NASM` syntax into 16-bit code, and guessing machine-code bytes without running an assembler**.

This plugin offloads arithmetic, rule checking, hardware bit-packing, and actual assembly to deterministic local tools. Its four core functions are:

1. **Real-Mode Addressing & Flag Calculation**: Computes exact `segment:offset` 20-bit physical addresses, detects 1 MiB (`A20`) wraparound, locates Interrupt Vector Table (`IVT`) entries and little-endian byte layouts, and evaluates all six ALU flags and conditional branches for 8/16-bit operations.
2. **8086 Assembly Linting & Dialect Translation**: Flags invalid segment-register immediates, memory-to-memory transfers, illegal index/base combinations, 8-bit `PUSH/POP`, direct I/O ports above `0FFH` missing `DX`, and implicit `[BP]`→`SS` segment defaults line by line, with `MASM ↔ NASM` conversion helpers.
3. **Real Assembler & Disassembler Verification**: Compiles self-contained 16-bit flat binary or 32-bit ELF assembly through native or WSL `NASM` + `objdump` / `ndisasm`, returning exact assembler error lines, hex machine-code bytes, and disassembly listings.
4. **Peripheral Control-Word Packing & Driver Skeletons**: Encodes and decodes control/status words for `8255A`, `8253/8254`, `8259A`, and `8251A` using configurable port strides, factors `8253` dividers exceeding `65536` into two-channel cascades automatically, and generates `IRQ` vector installation and `EOI`/`IRET` ISR templates.

---

## Four Core Tools & Bundled Skill

The plugin registers 4 deterministic tools and 1 progressive-disclosure skill (`x86-micro-tutor`) on the Cordis microkernel:

| Component | Kind | Responsibility |
|---|---|---|
| `x86_arch_calc` | Tool | Computes 20-bit physical addresses, `A20` wraparound, default segment checks, `IVT (4 × n)` offsets, little-endian byte layouts, and 8/16-bit ALU/shift `CF / OF / ZF / SF / AF / PF` flags, DOS `DEBUG` mnemonics, and 18 conditional jumps. |
| `x86_syntax_diagnose` | Tool | Performs line-by-line 8086 static linting (segment immediates, double memory operands, `[AX]` / `[BX+BP]` illegal addressing, direct writes to `CS`, 8-bit stack ops, missing operand sizes, `> 0FFH` direct ports) and `MASM ↔ NASM` diagnostics/rewrites. |
| `x86_asm_verify` | Tool | Runs a cross-platform `NASM` + `objdump` / `ndisasm` / `llvm-objdump` / `ld` sandbox (native `PATH` or Windows `WSL`) to verify `bits16` flat binaries and `elf32` builds statically. |
| `x86_chip_wizard` | Tool | Encodes and decodes bitfields for `8255A`, `8253/8254`, `8259A`, and `8251A`, applies port strides (`1/2/4`), factorizes `8253` cascades automatically, and emits 8086 `OUT` sequences, `IRQ0` ISR templates, and `8251A` reset sequences. |
| `x86-micro-tutor` | Skill | Instructs the agent to verify answers with the 4 tools before responding, auto-correct assembler errors, switch diagram formats per client, support Socratic self-testing, and load 4 concise reference guides when needed. |

```mermaid
flowchart LR
    User["User Prompt / Assembly Draft"] --> DSH["DeepSeek Harness"]
    Settings["Settings → x86 Tutor (Volatile)"] --> DSH
    DSH --> Skill["x86-micro-tutor (Tool-First Workflow & References)"]
    DSH --> T1["x86_arch_calc (PA / IVT / ALU Flags)"]
    DSH --> T2["x86_syntax_diagnose (Static Linter / Dialect)"]
    DSH --> T3["x86_asm_verify (NASM Assemble & Disassemble)"]
    DSH --> T4["x86_chip_wizard (8255A / 8253 / 8259A / 8251A)"]
```

---

## Scope & Limitations

1. **Targets 16-bit `8086` and 32-bit `i386` only**: Does not cover 64-bit `x86-64` (`RAX`–`R15`, Win64/System V calling conventions, `SSE/AVX`) or other architectures such as ARM or RISC-V.
2. **Single-file static assembly only (no multi-file builds)**: For sandbox isolation, `x86_asm_verify` compiles self-contained snippets in a temporary directory with macro preprocessing disabled (`nasm -a`) and rejects external file directives (`%include`, `incbin`, `[map]`).
3. **Static assembly & disassembly only (no execution or hardware emulation)**: Generated binaries are inspected only as static bytes and disassembly text—**they are never executed**, and CPU execution / hardware pin waveforms are not simulated. End-to-end runtime testing still belongs in DOSBox, QEMU, Proteus, or physical lab boards.
4. **Assembler backend relies on `NASM`**: `MASM` snippets receive static diagnostics and conversion hints, whereas actual machine-code compilation always uses cross-platform `NASM` + `objdump` / `ndisasm` / `llvm-objdump` rather than `ml.exe` or DOS `LINK.EXE`.

---

## Installation

### Prerequisites & Cross-Platform Support

`dsh-x86-tutor` runs natively across **Linux, macOS, and Windows** (it is not Windows-only). Prerequisites are split into two tiers:

- **Base Runtime (Required)**: `DeepSeek Harness >= 0.2.0` and `Node.js >= 22`. Ships zero third-party npm runtime dependencies—no `npm install` needed. With just the base runtime, `x86_arch_calc`, `x86_syntax_diagnose`, `x86_chip_wizard`, the built-in skill, and the bilingual settings UI all work out of the box.
- **Native Assembler Toolchain (Optional, required by `x86_asm_verify`)**: Required only if you want real `NASM` machine-code bytes and disassembly (all other tools and static linting keep working without it):
  - **Linux (Debian / Ubuntu)**: `sudo apt install nasm binutils` (supports `bits16` and `elf32` assembly, `ld -m elf_i386` linking, and `objdump` disassembly).
  - **macOS**: `brew install nasm` (includes `ndisasm` for 16-bit real-mode disassembly; optionally install LLVM and add `llvm-objdump` to `PATH` for `elf32` object disassembly).
  - **Windows (Native or WSL, auto-detected via `preferredToolchain = "auto"`)**:
    - Native: `winget install NASM.NASM` (with `ndisasm` or `objdump` / `llvm-objdump` in `PATH`);
    - Automatic WSL fallback: if native `nasm` is absent on `PATH`, the plugin automatically falls back to WSL (e.g., Ubuntu with `sudo apt install nasm binutils`).

### Install from GitHub (Recommended)

```bash
# Install into the web profile (or any custom profile such as x86-lab or dsh-tui)
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor
dsh web
```

To pin the `v0.1.1` release commit SHA:

```bash
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor#0720c032f56bbf73c0c5083bd8aff58038fd9f56
```

### Subscribe via Marketplace Index

Add the repository's Format 1 marketplace feed in DSH:

```text
https://raw.githubusercontent.com/Aseneo/dsh-x86-tutor/main/market-index.json
```

### Link a Local Checkout (Development / Isolated Profile)

Linked installs work outside Desktop's `app.asar` with no local `node_modules` folder by resolving `@deepseek-ai/schemastery` from the host process:

```bash
dsh --profile x86-lab --from-default-profile web --dump-config
dsh plugin --profile x86-lab add "link:/path/to/dsh-x86-tutor"
dsh x86-lab
```

---

## Example Prompts

1. **Real-Mode Wraparound & ALU Flags**
   > "What 20-bit physical address does `FFFFH:0010H` map to on an 8086? With `CF = 1` initially and `AL = 7FH`, compare `ADD AL, 1` vs `INC AL` across all flags plus `JO` and `JC`."
2. **Static Linting & MASM-to-NASM Conversion**
   > "Diagnose every 8086 rule violation in this mixed draft and rewrite it into clean 16-bit NASM: `MOV AX, [BP]`, `MOV DS, 1000H`, `MOV [BX], [SI]`, `PUSH AL`, `OUT 206H, AL`."
3. **Machine-Code & Little-Endian Verification**
   > "Assemble a minimal 16-bit NASM snippet that writes `80H` to port `0206H` via `x86_asm_verify`, and explain the hex bytes and disassembly."
4. **Multi-Chip Peripheral System (`8253` + `8259A` + `8255A`)**
   > "Using port stride `2` and a 2 MHz clock, configure an 8253 at `0210H` (Mode 2) for a 55 ms interrupt into an 8259A (`0220H`, `IR0`, vector base `60H`), updating LEDs on 8255A Port A (`0200H`) inside the ISR, and assemble the full program."

---

## Settings Panel & Configuration

In DSH **WebUI** or **Desktop**, open **Settings → x86 Tutor** to adjust all 8 live-editable (`volatile`) settings without restarting DSH (click **Reset Defaults** to clear overrides):

| Setting | Importance | Default | Values | Purpose |
| :--- | :---: | :---: | :--- | :--- |
| `strictToolFirst` | High | `true` | `boolean` | Requires calling the 4 deterministic tools before answering address, flag, syntax, or chip questions. |
| `defaultFlavor` | High | `"auto"` | `"auto"` \| `"masm"` \| `"nasm"` | Fallback dialect when snippets lack explicit directives, and target syntax for generated examples. |
| `enableAsmSandbox` | High | `true` | `boolean` | Master toggle allowing `x86_asm_verify` to invoke external assemblers and disassemblers. |
| `preferredToolchain` | Medium | `"auto"` | `"auto"` \| `"native"` \| `"wsl"` | Toolchain backend choice; `auto` prefers native `PATH` binaries and falls back to `WSL` on Windows. |
| `sandboxTimeoutMs` | Medium | `15000` | `2000` – `60000` | Timeout cap per verification run (ms); keep at `15000+` on Windows if WSL cold-starts. |
| `defaultPortStep` | Medium | `1` | `1` \| `2` \| `4` | Default chip register address stride (`1` for contiguous PC I/O, `2` for 16-bit even-bank boards). |
| `socraticQuizMode` | Medium | `false` | `boolean` | Computes answers silently via tools first, asks one sub-question at a time, and grades user replies bitwise. |
| `diagramStyle` | Medium | `"auto"` | `"auto"` \| `"mermaid"` \| `"ascii"` \| `"off"` | Diagram output mode: `auto`/`mermaid` for WebUI/Desktop, `ascii` for `dsh-tui`, or `off` for Markdown tables only. |

---

## Repository Layout & Testing

```text
dsh-x86-tutor/
├── index.js                  # Cordis host entry (registers 4 tools, skill provider, Config)
├── client.js                 # WebUI / Desktop native bilingual settings UI
├── cordis.patch.yml          # DSH profile patch descriptor
├── market-index.json         # DSH Plugin Market Format 1 feed index
├── icon.svg                  # Vector plugin icon
├── locale/                   # Plugin manager metadata (zh.json / en.json)
├── lib/
│   ├── config.js             # Host-shared Schemastery loader & runtime config resolver
│   ├── skill-provider.js     # Bundled skill loader with volatile policy injection
│   ├── utils/parse.js        # Numeric parsers, bit helpers, and strict JSON Schema helpers
│   └── tools/                # Core deterministic tools (arch / syntax / asm / chip)
├── skills/x86-micro-tutor/   # SKILL.md workflow and 4 concise references (01..04)
└── test/plugin.test.js       # Unit tests for schemas, config, tools, UI, and sandbox
```

Run the test suite and verify the published package file list from the repository root:

```bash
node --test test/*.test.js
npm pack --dry-run
```

---

## License

[MIT](./LICENSE) © 2026 Aseneo
