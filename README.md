# dsh-x86-tutor

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-green.svg)](https://nodejs.org/)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-%3E%3D0.2.0-indigo.svg)](https://github.com/deepseek-ai)

A **DeepSeek Harness (DSH)** plugin and bundled teaching skill for **8086/x86 architecture, MASM/NASM assembly diagnostics, cross-platform byte verification, and classic peripheral chips (`8255A`, `8253/8254`, `8259A`, `8251A`)**.

## Why Deterministic Tools + Distilled Domain Skill?

Even strong reasoning or fast LLMs suffer from three systematic failure modes on hardware & assembly coursework:
1. **Bit-level arithmetic drift**: miscomputing 20-bit real-mode wraparound, `OF`/`CF` distinctions, or 8-bit peripheral control words under fast/lightweight models.
2. **Modern 64-bit bias**: leaking 32/64-bit addressing modes or mixing MASM (`OFFSET`, `BYTE PTR`) with NASM (`[var]`, `byte`) directives.
3. **Lack of compiler ground truth**: predicting assembly text without machine-code byte verification or real assembler diagnostics.

`dsh-x86-tutor` pairs **4 deterministic Cordis tools** (symbolic ground truth) with a **distilled, progressive-disclosure `SKILL.md` knowledge base** (pedagogical SOP & architecture concepts).

## Architecture

```mermaid
flowchart LR
    User["Student / Developer Prompt"] --> DSH["DeepSeek Harness (Cordis Kernel)"]
    DSH --> Skill["ctx.skills: x86-micro-tutor"]
    Skill --> Refs["references/01..04 (Distilled Markdown)"]
    DSH --> Tools["ctx.tools: 4 Deterministic Tools"]
    Tools --> T1["x86_arch_calc\n(PA / A20 / IVT / ALU Flags)"]
    Tools --> T2["x86_syntax_diagnose\n(8086 Linter & MASM/NASM)"]
    Tools --> T3["x86_asm_verify\n(Cross-Platform NASM & objdump)"]
    Tools --> T4["x86_chip_wizard\n(8255A / 8253 / 8259A / 8251A)"]
```

## Installation

### DSH version requirement

Use **DSH >= 0.2.0** and **Node.js >= 22**. DSH Settings discovers the loader entry `x86-tutor` through its exported `Config` schema. All eight fields are volatile, so edits take effect on the next tool call or skill load. This version also provides `ctx.tools.register` with strict JSON Schema and `ctx.skills.registerProvider` for the bundled skill. The host resolves `@deepseek-ai/schemastery` when installing the plugin. Standalone Node tests can use runtime defaults without an install.

### From GitHub (Recommended)

```bash
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor
```

### Local package in an isolated profile

Pack the checkout from another directory, then install the tarball into a DSH profile. DSH installs the schema dependency with the package, and the source checkout needs no dependency install.

```bash
npm pack /path/to/dsh-x86-tutor
dsh --profile x86-lab --from-default-profile web --dump-config
dsh plugin --profile x86-lab add ./dsh-x86-tutor-0.1.0.tgz
dsh x86-lab
```

### Marketplace Feed (`market-index.json`)

This repository ships a DSH Plugin Market Format 1 index at [`market-index.json`](./market-index.json):

```text
https://raw.githubusercontent.com/Aseneo/dsh-x86-tutor/main/market-index.json
```

## Tools & Skill Reference

| Component | Type | Capabilities |
| :--- | :--- | :--- |
| `x86_arch_calc` | Tool | Real-mode `segment:offset` 20-bit PA, 1 MiB (`A20`) wraparound check, little-endian memory layout, IVT (`4*n`) lookup, and 8/16-bit ALU flag simulation (`CF, OF, ZF, SF, AF, PF`) with DOS `DEBUG` mnemonics & branch evaluation. |
| `x86_syntax_diagnose` | Tool | Static 8086 lint rules (segment immediate, mem-to-mem, illegal base/index combinations, operand width mismatch, `CS` writes, `>FFH` port without `DX`) plus MASM ↔ NASM dialect diagnostics. |
| `x86_asm_verify` | Tool | Real assembly & disassembly via NASM + `objdump`/`ndisasm`/`ld` for `bits16` and `elf32` targets. |
| `x86_chip_wizard` | Tool | Bidirectional control-word encoder/decoder and 8086 `OUT` initialization code generator for `8255A`, `8253/8254` (including multi-channel cascade divisor factorization), `8259A` (`ICW1..4` / `OCW1..3` + ISR template), and `8251A`. |
| `x86-micro-tutor` | Skill | Tool-First tutoring workflow, Mermaid block/timing diagram guidance, and 4 reference guides under `skills/x86-micro-tutor/references/`. |

## Multi-UI adaptation

| Client | Recommended `diagramStyle` | Presentation |
|---|---|---|
| WebUI | `auto` or `mermaid` | Mermaid diagrams and Markdown tool results |
| Desktop | `auto` or `mermaid` | Mermaid diagrams and Markdown tool results |
| `dsh-tui` | `ascii` | Plain ASCII connections and waveforms |
| `headless` | `ascii` or `off` | ASCII for terminal output, Markdown tables with `off` |

`auto` uses Mermaid by default and ASCII when the request identifies a text terminal or TUI.

## Configuration reference

| Setting | Importance | Default | Effect |
|---|---|---|---|
| `strictToolFirst` | 高 (high) | `true` | Instructs the model to call tools before answering supported address, flag, syntax and control-word questions. |
| `defaultFlavor` | 高 (high) | `"auto"` | Picks the fallback dialect for ambiguous code and guides new examples. Accepts `auto`, `masm`, `nasm`. |
| `enableAsmSandbox` | 高 (high) | `true` | Enables external assembly, linking and disassembly for verification. |
| `preferredToolchain` | 中 (medium) | `"auto"` | Selects `native`, Windows `wsl`, or `auto` (native first). |
| `sandboxTimeoutMs` | 中 (medium) | `15000` | Overall verification time budget, clamped to 2000–60000 ms. |
| `defaultPortStep` | 中 (medium) | `1` | Default chip register address stride of 1, 2 or 4. |
| `socraticQuizMode` | 中 (medium) | `false` | Silently calculates answers, asks one sub-question at a time, and grades bitwise. |
| `diagramStyle` | 中 (medium) | `"auto"` | Selects `auto`, `mermaid`, `ascii` or `off` (tables). |

## Cross-platform assembly verification

- Linux and macOS use native tools on `PATH`. Windows in `auto` mode uses native NASM when present and otherwise checks WSL. The tool returns platform-specific installation instructions when NASM is unavailable.
- Flat 16-bit output uses GNU `objdump` or NASM's `ndisasm`. ELF32 uses GNU `objdump` or `llvm-objdump`. Linux and WSL can optionally link an ELF32 program with an exported `_start`; native macOS and Windows return object-file disassembly when the appropriate decoder is available.
- Verification accepts self-contained source, bounds captured output and uses a temporary work directory and a timeout. `compiled` reports assembler success, `linked` reports linker success, and `disassemblyErrors` reports decoder issues. **Generated binaries are never executed.**

## Development & Testing

```bash
node --test test/*.test.js
```

## License

[MIT](./LICENSE) © 2026 Aseneo
