# dsh-x86-tutor
[简体中文](./README.md) | **English**

<img src="./icon.svg" width="64" height="64" align="right" alt="dsh-x86-tutor icon" />

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-%3E%3D0.2.0-4F46E5.svg)](https://github.com/deepseek-ai)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-16A34A.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Runtime%20Deps-0-0EA5E9.svg)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B.svg)](./LICENSE)

**`dsh-x86-tutor`** is a [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) plugin and bundled teaching skill for **8086 / x86 microprocessor architecture, MASM/NASM assembly programming, machine-code verification, and classic peripheral interface chips (`8255A`, `8253/8254`, `8259A`, `8251A`)**.

General-purpose LLMs explain high-level computer architecture well, yet consistently trip over three low-level pitfalls in 16-bit x86 and hardware interfacing:
1. **Bit-level arithmetic drift**: miscalculating 20-bit `segment:offset` `A20` wraparound, confusing signed overflow (`OF`) with unsigned carry/borrow (`CF`), or flipping a single bit when packing 8-bit peripheral control words;
2. **Modern 64-bit corpus bias**: leaking 32/64-bit addressing modes into 8086 real-mode code, or mixing `MASM` (`OFFSET`, `BYTE PTR`) with `NASM` (`[label]`, `byte`) directives;
3. **No assembler ground truth**: predicting assembly text without verifying actual machine-code byte sequences, instruction lengths, or symbol relocations against a real assembler.

Built on DSH's Cordis microkernel, `dsh-x86-tutor` combines **4 deterministic calculation & verification tools**, **a progressive-disclosure tutoring skill with 4 concise reference guides**, and **a native WebUI / Desktop settings panel** into a zero-runtime-dependency bundle—letting deterministic code guarantee bit-accurate truth while the LLM focuses on problem decomposition and guided explanation.

---

## Key Capabilities

- **Real-Mode Addressing & ALU Flag Simulation (`x86_arch_calc`)**: Computes `segment × 16 + offset` 20-bit physical addresses, detects 1 MiB (`A20`) wraparound, checks default segment-register pairings (e.g., flagging that `[BP]` defaults to `SS`), resolves Interrupt Vector Table (`IVT`, `4 × n`) entries, and formats little-endian byte layouts; simulates 8/16-bit arithmetic, logical, and shift instructions to derive exact `CF / OF / ZF / SF / AF / PF` states (preserving `CF` across `INC/DEC` and computing `PF` over the low byte), DOS `DEBUG` mnemonics, and 18 conditional branch outcomes.
- **8086 Static Linter & Dialect Converter (`x86_syntax_diagnose`)**: Catches classic 8086 mistakes line by line—immediates loaded directly into segment registers, memory-to-memory operations, illegal 16-bit addressing combinations (`[AX]`, `[BX+BP]`, `[SI+DI]`), direct writes to `CS`, 8-bit `PUSH/POP`, missing operand size specifiers, and direct I/O ports `> 0FFH` without `DX`—while translating core syntax idioms between **MASM** and **NASM**.
- **Cross-Platform Assembler & Disassembler Sandbox (`x86_asm_verify`)**: Probes native `nasm` + `objdump` / `llvm-objdump` / `ndisasm` / `ld` on Linux, macOS, and Windows `PATH`, falling back automatically to **WSL** on Windows when native `nasm` is absent. Supports flat 16-bit binary (`bits16` hex dump + `i8086` disassembly) and `elf32` object/executable inspection. **Assembled binaries are never executed.**
- **Peripheral Interface Chip Wizard (`x86_chip_wizard`)**: Bidirectional control-word encoder/decoder and 8086 `OUT` initialization generator for **8255A** (mode set, Port C BSR, and `INTE` handshake mapping), **8253 / 8254** (control words, 8254 Read-back, frequency divider calculation, and automatic 2-channel cascade factorization when `N > 65536`), **8259A** (`ICW1–ICW4` & `OCW1–OCW3` even/odd port sequences plus `IRQ0` IVT + `EOI` ISR templates), and **8251A** (including the safe `00H×3, 40H` software reset sequence).
- **Multi-Surface Support & Live Settings**: Works across **WebUI**, **Desktop**, **`dsh-tui`**, and **`headless`** profiles, with an 8-field live-editable (`volatile`) configuration panel in graphical clients.

---

## Architecture

```mermaid
flowchart LR
    User["Learner / Developer Prompt"] --> DSH["DeepSeek Harness (Cordis Kernel)"]
    SettingsUI["WebUI / Desktop\nSettings → x86 Tutor"] <-->|"Live Volatile Sync"| Config["Host Config · x86-tutor"]
    Config --> DSH
    DSH --> Skill["ctx.skills · x86-micro-tutor\n(Tool-First Policy + Live Config Injection)"]
    Skill --> Refs["references/01..04\nDistilled Reference Guides"]
    DSH --> Tools["ctx.tools · 4 Deterministic Tools"]
    Tools --> T1["x86_arch_calc\nPA / A20 / IVT / ALU Flags"]
    Tools --> T2["x86_syntax_diagnose\n8086 Linter & MASM↔NASM"]
    Tools --> T3["x86_asm_verify\nCross-Platform NASM & objdump"]
    Tools --> T4["x86_chip_wizard\n8255A / 8253 / 8259A / 8251A"]
```

---

## Installation

> **Requirements**: `DeepSeek Harness >= 0.2.0` and `Node.js >= 22`. The package ships zero third-party runtime dependencies and reuses the host's `@deepseek-ai/schemastery` automatically.

### Option 1: Install from GitHub (Recommended)

```bash
# Add to the web profile (or any custom profile such as x86-lab or dsh-tui)
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor
dsh web
```

To pin an immutable release commit SHA:

```bash
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor#8aa1b8991153fc77ad797bc06effbf447385911d
```

### Option 2: Subscribe via DSH Plugin Marketplace Feed

This repository provides a Format 1 marketplace index at [`market-index.json`](./market-index.json):

```text
https://raw.githubusercontent.com/Aseneo/dsh-x86-tutor/main/market-index.json
```

### Option 3: Link a Local Checkout (Development / Isolated Profile)

Linked checkouts work out of the box without a local `node_modules` folder, including outside the Desktop Electron `app.asar`:

```bash
dsh --profile x86-lab --from-default-profile web --dump-config
dsh plugin --profile x86-lab add "link:/path/to/dsh-x86-tutor"
dsh x86-lab
```

---

## Example Prompts

Once installed, ask questions naturally—the agent loads `x86-micro-tutor` and chains the underlying tools automatically:

1. **Real-Mode Wraparound & Flag Comparison**
   > "What 20-bit physical address does `FFFFH:0010H` map to on an 8086? Starting with `AL = 7FH` and `CF = 1`, compare `ADD AL, 1` vs `INC AL` across `CF`, `OF`, `SF`, `JO`, and `JC`."
2. **Assembly Bug Diagnosis & Dialect Conversion**
   > "Find every 8086 error in this snippet and convert it to valid 16-bit NASM syntax: `MOV DS, 1000H`, `MOV [BX], [SI]`, `MOV AX, [BX+BP]`, `PUSH AL`, `OUT 300H, AL`."
3. **Machine-Code Byte Verification**
   > "Write a 16-bit snippet that outputs `80H` to port `206H`, verify it with `x86_asm_verify`, and show the exact hex machine-code bytes alongside the disassembly."
4. **Multi-Chip System Design (`8253` + `8259A` + `8255A`)**
   > "Given a 2 MHz input clock, configure an 8253 timer to trigger `IR0` on an 8259A (`vector 08H`) every 55 ms and update LEDs on Port A of an 8255A inside the ISR. Derive the cascade counts, explain every control word bit by bit, and verify the assembly routine with NASM."

---

## Tools & Skill Summary

| Component | Kind | Description |
| :--- | :--- | :--- |
| `x86_arch_calc` | Tool | Real-mode 20-bit PA & `A20` wraparound, segment pairing checks, `IVT` lookup, little-endian memory tables, and 8/16-bit ALU flag + branch evaluation. |
| `x86_syntax_diagnose` | Tool | Static 8086 operand/addressing/port diagnostics and `MASM ↔ NASM` dialect checks and rewrites. |
| `x86_asm_verify` | Tool | Cross-platform `nasm` + `objdump` / `ndisasm` / `llvm-objdump` / `ld` verification for `bits16` flat binaries and `elf32` targets. |
| `x86_chip_wizard` | Tool | Bidirectional control-word encoder/decoder, 8253 cascade factorizer, port-stride mapper, and 8086 init / `ISR` code generator for `8255A`, `8253/8254`, `8259A`, and `8251A`. |
| `x86-micro-tutor` | Skill | Enforces Tool-First verification, Socratic quiz flow, and client-aware diagrams, backed by 4 concise reference guides under `skills/x86-micro-tutor/references/`. |

---

## Settings Panel & Configuration Reference

In DSH **WebUI** or **Desktop**, open **Settings → x86 Tutor** to adjust all 8 live settings visually. Changes save immediately and apply on the next tool call or skill load without restarting DSH; click **Reset Defaults** at the bottom to clear overrides:

| Setting | Importance | Default | Allowed Values | Purpose & When to Change |
| :--- | :---: | :---: | :--- | :--- |
| `strictToolFirst` | **High** | `true` | `boolean` | **Core anti-hallucination guard**. Requires calling deterministic tools before answering address, flag, syntax, or chip control-word questions; disable only when benchmarking raw LLM behavior. |
| `defaultFlavor` | **High** | `"auto"` | `"auto"` \| `"masm"` \| `"nasm"` | **Default assembly dialect**. Resolves ambiguous snippets lacking explicit directives and sets the preferred dialect for newly generated examples. |
| `enableAsmSandbox` | **High** | `true` | `boolean` | **External assembler sandbox switch**. Controls whether `x86_asm_verify` may invoke host/WSL `nasm` and disassemblers. |
| `preferredToolchain` | Medium | `"auto"` | `"auto"` \| `"native"` \| `"wsl"` | **Toolchain backend priority**. `auto` probes native `PATH` binaries first and falls back to `WSL` on Windows when native `nasm` is absent. |
| `sandboxTimeoutMs` | Medium | `15000` | `2000` – `60000` | **Per-run verification timeout (ms)**. Keep at `15000` or higher on Windows when cold-starting WSL; lower if desired on fast native setups. |
| `defaultPortStep` | Medium | `1` | `1` \| `2` \| `4` | **Default chip register port stride**. Use `1` for contiguous PC I/O decoding, or `2` for 16-bit even/odd bank lab boards (`A1 → chip A0`). |
| `socraticQuizMode` | Medium | `false` | `boolean` | **Interactive Socratic quiz mode**. Precomputes ground truth silently via tools, asks one focused sub-question at a time, and grades student answers bitwise. |
| `diagramStyle` | Medium | `"auto"` | `"auto"` \| `"mermaid"` \| `"ascii"` \| `"off"` | **Diagram output style** across graphical and terminal clients (see table below). |

### Multi-Client Adaptation

| DSH Surface | Recommended `diagramStyle` | Presentation Behavior |
| :--- | :---: | :--- |
| **WebUI / Desktop** | `"auto"` or `"mermaid"` | Full interactive settings page, collapsible tool cards, Mermaid wiring/memory diagrams, and Markdown tables. |
| **Terminal UI (`dsh-tui`)** | `"ascii"` | Instructs the skill to draw plain-text ASCII box diagrams and timing waveforms readable directly in a terminal. |
| **Headless CLI (`headless`)** | `"ascii"` or `"off"` | `"off"` emits clean Markdown tables and code blocks only, ideal for scripted pipelines. |

---

## Cross-Platform Verification & Security Boundary

- **Toolchain discovery**: Linux and macOS resolve `nasm`, `objdump` / `llvm-objdump` / `ndisasm`, and `ld` from `PATH`. Windows `auto` mode prefers native `nasm` on `PATH` and falls back to WSL; if no assembler is installed, platform-specific installation hints are returned.
- **Strict isolation**: `x86_asm_verify` accepts self-contained assembly only, rejects external file directives (`%include`, `incbin`), runs `nasm -a` with macro preprocessing disabled inside an isolated temporary directory, enforces output-size and timeout caps, and cleans up on exit. **Generated binaries are inspected strictly as static bytes and never executed.**
- **Zero telemetry**: No network calls, no analytics, and no hardcoded machine paths.

---

## Repository Layout & Testing

```text
dsh-x86-tutor/
├── index.js                  # Cordis host entry (registers 4 tools, skill provider, and Config)
├── client.js                 # WebUI / Desktop bilingual settings panel module
├── cordis.patch.yml          # DSH profile patch descriptor
├── market-index.json         # DSH Plugin Market Format 1 index
├── icon.svg                  # Vector IC badge icon
├── locale/                   # Plugin manager metadata (zh.json / en.json)
├── lib/
│   ├── config.js             # Host-shared Schemastery loader & volatile config resolver
│   ├── skill-provider.js     # Bundled skill loader with live runtime policy injection
│   ├── utils/parse.js        # Numeric parsers, bit helpers, and strict JSON Schema builders
│   └── tools/                # 4 deterministic tools (arch / syntax / asm / chip)
├── skills/x86-micro-tutor/   # SKILL.md workflow & 4 distilled reference guides (01..04)
└── test/plugin.test.js       # Node test suite covering schemas, tools, UI, and NASM sandbox
```

Run the test suite and package file-list check from the repository root:

```bash
node --test test/*.test.js
npm pack --dry-run
```

---

## License

[MIT](./LICENSE) © 2026 Aseneo
