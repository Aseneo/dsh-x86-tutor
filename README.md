# dsh-x86-tutor
**简体中文** | [English](./README.en.md)

<img src="./icon.svg" width="64" height="64" align="right" alt="dsh-x86-tutor icon" />

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-%3E%3D0.2.0-4F46E5.svg)](https://github.com/deepseek-ai)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-16A34A.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Runtime%20Deps-0-0EA5E9.svg)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B.svg)](./LICENSE)

`dsh-x86-tutor` 是面向 **8086 实模式、32 位 x86 汇编与经典微机接口芯片（`8255A`、`8253/8254`、`8259A`、`8251A`）** 的 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 扩展插件。

---

## 这个插件主要用于做什么？

通用大模型在回答微机原理与底层汇编问题时，最容易在三个地方出错：**心算 20 位地址或二进制控制字漏掉一位、把 64 位或现代语法混进 8086 实模式代码、以及在不调用汇编器的情况下凭空编造机器码**。

这个插件专门用来解决上述问题，把确定性的计算、规则检查与真机编译校验交给本地工具完成，主要提供以下四项核心功能：

1. **核算实模式地址与标志位**：精确计算 `段基址:偏移` 合成的 20 位物理地址、判断是否发生 1 MiB（`A20`）回绕、定位中断向量表（`IVT`）偏移与小端字节分布，并模拟 8/16 位算术、逻辑、移位指令执行后的六大状态标志与条件跳转结果。
2. **排查 8086 汇编错误并转换方言**：逐行检出立即数直接写段寄存器、双内存操作数、非法基址变址组合、8 位压栈、超过 `0FFH` 的端口未通过 `DX` 寻址等硬伤，提示 `[BP]` 默认走 `SS` 等隐含风险，并支持 `MASM` 与 `NASM` 常用写法的相互转换。
3. **调用真实汇编器验证机器码**：通过本机或 WSL 环境下的 `NASM` 与 `objdump` / `ndisasm` 实际组装 16 位平坦二进制或 32 位 ELF 代码，返回真实报错行号、十六进制机器码与逐条反汇编结果。
4. **编解码外设控制字并生成驱动骨架**：按位生成或反解 `8255A`、`8253/8254`、`8259A`、`8251A` 控制字，根据端口步进自动生成硬件初始化代码；遇到单通道 `65536` 装不下的定时分频需求时自动分解为两通道级联，并可生成 `8259A` 中断向量安装与中断服务程序（`ISR`）模板。

---

## 四个核心工具与内置技能

插件通过 Cordis 注册 4 个确定性工具和 1 套教学技能（`x86-micro-tutor`）：

| 组件 | 类型 | 具体负责什么 |
|---|---|---|
| `x86_arch_calc` | Tool | 8086 段地址与 20 位 `A20` 回绕计算、段寄存器配对检查、`IVT (4 × n)` 查询、小端字节表，以及 8/16 位 ALU 与移位指令的 `CF / OF / ZF / SF / AF / PF`、DOS `DEBUG` 符号与 18 种条件跳转判定。 |
| `x86_syntax_diagnose` | Tool | 8086 汇编静态诊断与 `MASM ↔ NASM` 方言转换（检查段寄存器立即数、双内存操作数、`[AX]` / `[BX+BP]` 等非法寻址、直接写 `CS`、`8` 位 `PUSH/POP`、缺失尺寸修饰、`> 0FFH` 端口直写等）。 |
| `x86_asm_verify` | Tool | 跨平台真实汇编校验沙箱：自动查找本机或 WSL 下的 `nasm`、`objdump` / `ndisasm` / `llvm-objdump` 与 `ld`，支持 `bits16` 平坦二进制字节码转储与 `elf32` 编译链接检查。 |
| `x86_chip_wizard` | Tool | `8255A`、`8253/8254`、`8259A`、`8251A` 双向控制字编解码、端口地址步进映射（1/2/4）、`8253` 双通道自动级联分解、`8259A` `IR0` 向量安装与 `EOI/IRET` 模板及 `8251A` 安全复位序列生成。 |
| `x86-micro-tutor` | Skill | 约束大模型优先调用上述四个工具查证后再作答（工具报错则自动修正重验），内含架构、指令语法、工具链调试与外设芯片 4 份速查参考，并支持出题自测模式与多端图表切换。 |

```mermaid
flowchart LR
    User["用户提问 / 贴入汇编代码"] --> DSH["DeepSeek Harness"]
    Settings["设置 → x86 微机助教 (热更新)"] --> DSH
    DSH --> Skill["x86-micro-tutor (工具优先规范与参考手册)"]
    DSH --> T1["x86_arch_calc (寻址 / IVT / 标志位)"]
    DSH --> T2["x86_syntax_diagnose (静态排错 / 方言转换)"]
    DSH --> T3["x86_asm_verify (NASM 真机汇编与反汇编)"]
    DSH --> T4["x86_chip_wizard (8255A / 8253 / 8259A / 8251A)"]
```

---

## 适用边界与局限性

为避免误用，以下边界请提前了解：

1. **指令集范围限于 16 位 `8086` 与 32 位 `i386`**：不支持 64 位 `x86-64`（如 `RAX`～`R15`、Win64/System V 调用约定、`SSE/AVX` 指令），也不支持 ARM、RISC-V 等其它体系结构。
2. **仅验证自包含单文件代码，不做多文件工程构建**：出于安全隔离，`x86_asm_verify` 每次在独立临时目录中组装单个源码片段，明确拒绝 `%include`、`incbin`、`[map]` 等外部文件指令，禁用宏预处理（`nasm -a`）。
3. **只做静态编译与反汇编，不执行程序、不仿真硬件**：生成的机器码仅用于读取十六进制字节与反汇编检查，**绝不会在宿主机上运行**，也不提供指令单步模拟或硬件波形时序仿真；实际运行测试仍需放到 DOSBox、QEMU、Proteus 或实验箱中完成。
4. **真机编译后端绑定 `NASM`**：对 `MASM` 写法只提供静态错误诊断与面向 `NASM` 的转换建议，真实汇编与字节码产出统一依赖开源跨平台的 `NASM + binutils`（或 `ndisasm` / `llvm-objdump`），不调用 `ml.exe` 或 DOS `LINK.EXE`。

---

## 快速安装

### 前置环境与跨平台支持

本插件**支持 Linux、macOS、Windows 全平台运行**（并非仅限 Windows），前置依赖分为两层：

- **基础必选环境**：`DeepSeek Harness >= 0.2.0`、`Node.js >= 22`。插件零第三方 npm 运行时依赖，无需额外执行 `npm install`；仅满足基础环境即可完整使用 `x86_arch_calc`、`x86_syntax_diagnose`、`x86_chip_wizard`、内置技能与双语设置面板。
- **真机汇编工具链（可选，供 `x86_asm_verify` 调用）**：如需实际汇编并输出十六进制机器码与反汇编结果，请按所用系统安装对应命令行工具（未安装时其余三项工具与静态语法检查仍可正常使用）：
  - **Linux（Debian / Ubuntu）**：`sudo apt install nasm binutils`（原生支持 `bits16`、`elf32` 编译、`ld -m elf_i386` 链接及 `objdump` 反汇编）。
  - **macOS**：`brew install nasm`（自带 `ndisasm` 即可完成 16 位实模式反汇编；如需反汇编 `elf32` 目标文件，可额外安装 LLVM 并将 `llvm-objdump` 加入 `PATH`）。
  - **Windows（原生与 WSL 二选一，`preferredToolchain = "auto"` 自动识别）**：
    - 本机原生方案：`winget install NASM.NASM`（并将 `ndisasm` 或 `objdump` / `llvm-objdump` 加入系统 `PATH`）；
    - WSL 自动回退：若本机未安装原生 `nasm`，插件会自动调用 WSL（如 Ubuntu），只需在 WSL 内执行 `sudo apt install nasm binutils` 即可。

### 从 GitHub 安装（推荐）

```bash
# 安装到 web Profile（也可替换为自定义 Profile，如 x86-lab、dsh-tui）
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor
dsh web
```

如需锁定 `v0.1.1` 发布提交，可附加完整 40 位 Commit SHA：

```bash
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor#0720c032f56bbf73c0c5083bd8aff58038fd9f56
```

### 通过插件市场源订阅

在 DSH 插件市场源中填入仓库内置的 Format 1 索引地址：

```text
https://raw.githubusercontent.com/Aseneo/dsh-x86-tutor/main/market-index.json
```

### 本地目录挂载（调试 / 独立 Profile）

支持直接通过 `link:` 挂载（包括在桌面端 `app.asar` 外部运行，会自动从宿主入口解析 `@deepseek-ai/schemastery`）：

```bash
dsh --profile x86-lab --from-default-profile web --dump-config
dsh plugin --profile x86-lab add "link:/path/to/dsh-x86-tutor"
dsh x86-lab
```

---

## 提问示例

1. **实模式寻址与标志位**
   > “原始 8086 上 `FFFFH:0010H` 对应的 20 位物理地址是多少？在进入指令前 `CF=1` 的条件下，对 `AL=7FH` 分别执行 `ADD AL, 1` 和 `INC AL`，标志位与 `JO`/`JC` 跳转行为有何区别？”
2. **混写代码静态排查与方言转换**
   > “检查这段 8086 汇编里有哪些错误，并转成规范的 16 位 NASM 写法：`MOV AX, [BP]`、`MOV DS, 1000H`、`MOV [BX], [SI]`、`PUSH AL`、`OUT 206H, AL`。”
3. **16 位真实汇编与小端序核对**
   > “把向 `0206H` 端口输出 `80H` 的 16 位 `NASM` 代码送进 `x86_asm_verify` 编译，列出十六进制机器码并对照反汇编说明字节序。”
4. **外设多芯片联调设计**
   > “16 位实验板端口步进设为 2，时钟 2 MHz。用 8253（基址 `0210H`，方式 2）每隔 55 ms 触发 8259A（基址 `0220H`，`IR0`，向量基址 `60H`）中断，在中断服务程序中累加计数输出至 8255A A 口（基址 `0200H`），给出所有控制字并验证整段程序能否编过。”

---

## 设置面板与配置项

在 DSH **WebUI** 或 **Desktop** 打开 **设置 → x86 微机助教**，即可修改以下 8 项运行配置（修改后即时生效，无需重启宿主；点击 **恢复默认设置** 可一键还原）：

| 配置项 | 重要度 | 默认值 | 可选值 | 说明 |
| :--- | :---: | :---: | :--- | :--- |
| `strictToolFirst` | 高 | `true` | `boolean` | 约束模型遇到寻址、标志位、语法排错与芯片计算时必须先调用工具，禁止纯心算作答。 |
| `defaultFlavor` | 高 | `"auto"` | `"auto"` \| `"masm"` \| `"nasm"` | 当源码缺少明显指令特征时的回退诊断方言，以及生成示例时的首选方言。 |
| `enableAsmSandbox` | 高 | `true` | `boolean` | 控制是否允许 `x86_asm_verify` 调用外部汇编器与反汇编器。 |
| `preferredToolchain` | 中 | `"auto"` | `"auto"` \| `"native"` \| `"wsl"` | 工具链偏好；`auto` 优先查找本机 `PATH`，Windows 缺失原生 `nasm` 时回退至 `WSL`。 |
| `sandboxTimeoutMs` | 中 | `15000` | `2000` – `60000` | 单次汇编与反汇编超时上限（毫秒）；Windows 首次唤醒 WSL 建议保持 `15000` 以上。 |
| `defaultPortStep` | 中 | `1` | `1` \| `2` \| `4` | 外设寄存器默认地址步进；标准 PC 连续寻址用 `1`，16 位总线偶地址译码实验箱常用 `2`。 |
| `socraticQuizMode` | 中 | `false` | `boolean` | 苏格拉底自测模式；开启后先后台调工具算出答案，每次只出一道小题并在作答后逐位批改。 |
| `diagramStyle` | 中 | `"auto"` | `"auto"` \| `"mermaid"` \| `"ascii"` \| `"off"` | 硬件连线与内存布局的输出格式；图形端可用 `auto`/`mermaid`，终端界面 `dsh-tui` 建议 `ascii`，无头批处理可设 `off` 仅输出表格。 |

---

## 目录结构与本地测试

```text
dsh-x86-tutor/
├── index.js                  # 宿主插件入口（注册 4 工具、技能提供者与 Config）
├── client.js                 # WebUI / Desktop 原生双语设置面板
├── cordis.patch.yml          # DSH Profile 注入声明
├── market-index.json         # DSH 插件市场 Format 1 索引
├── icon.svg                  # 插件图标
├── locale/                   # 插件管理器中英双语文本 (zh.json / en.json)
├── lib/
│   ├── config.js             # 宿主 Schemastery 解析与运行时配置校验
│   ├── skill-provider.js     # 内置技能加载与动态配置注入
│   ├── utils/parse.js        # 进制解析、位辅助函数与严格 Schema 构造
│   └── tools/                # 4 个核心工具 (arch / syntax / asm / chip)
├── skills/x86-micro-tutor/   # SKILL.md 工作流与 01~04 参考资料
└── test/plugin.test.js       # Schema、配置、工具逻辑、UI 与汇编沙箱测试
```

在仓库根目录运行测试套件与打包文件清单检查：

```bash
node --test test/*.test.js
npm pack --dry-run
```

---

## 许可证

[MIT](./LICENSE) © 2026 Aseneo
