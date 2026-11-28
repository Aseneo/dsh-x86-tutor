# dsh-x86-tutor
**简体中文** | [English](./README.en.md)

<img src="./icon.svg" width="64" height="64" align="right" alt="dsh-x86-tutor icon" />

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-%3E%3D0.2.0-4F46E5.svg)](https://github.com/deepseek-ai)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-16A34A.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Runtime%20Deps-0-0EA5E9.svg)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B.svg)](./LICENSE)

**`dsh-x86-tutor`** 是一款面向 **8086 / x86 微机原理、汇编语言与接口技术** 的 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 扩展插件与内置导学技能包。

通用大语言模型擅长梳理宏观概念，但在底层硬件与实模式汇编场景下存在三类顽固短板：
1. **逐位算术易漂移**：心算 20 位段地址 `A20` 回绕、区分有符号溢出 `OF` 与无符号进借位 `CF`、或拼装 8 位外设控制字时，轻量模型与长链路推理极易算错单个比特；
2. **现代语料偏见**：预训练语料以 64 位现代汇编为主，直接提问 8086 实模式问题时常混入 32/64 位寻址，或将 `MASM`（`OFFSET`、`BYTE PTR`）与 `NASM`（`[label]`、`byte`）语法混写；
3. **缺少编译器真值**：仅凭文本预测生成汇编代码，无法获知真实的机器码字节序列、指令长度与链接重定位错误。

本插件通过 Cordis 微内核将 **4 个确定性计算与真机验证工具**、**1 套渐进式导学技能（含 4 份结构化速查参考）** 以及 **WebUI / Desktop 原生设置面板** 融为一体——让确定性代码兜底每一位二进制计算与字节码编译，让大模型专注于拆解硬件题意、串联验证闭环与启发式讲解。

---

## 核心特性（简单来说就是插件自带的四个工具）

- **实模式寻址与 ALU 标志位推演（`x86_arch_calc`）**：精确计算 `段基址 × 16 + 偏移地址`、检测 1 MiB（`A20`）回绕、检查段寄存器默认配对（如提醒 `[BP]` 默认走 `SS` 段）、定位实模式中断向量表 `IVT (4 × n)` 与小端序内存布局；模拟 8/16 位算术、逻辑、移位指令，给出 `CF / OF / ZF / SF / AF / PF` 真值（严格实现 `INC/DEC` 保留原 `CF`、`PF` 仅统计低 8 位等硬件细节）、DOS `DEBUG` 标志符号及 18 种条件跳转判定。
- **8086 汇编静态查错与方言互转（`x86_syntax_diagnose`）**：逐行排查立即数直传段寄存器、双内存操作数、非法 16 位寻址组合（如 `[AX]`、`[BX+BP]`、`[SI+DI]`）、直接改写 `CS`、8 位压栈、缺失尺寸修饰、`> 0FFH` 端口漏用 `DX` 间接寻址等高频错误，并支持 **MASM ↔ NASM** 核心伪指令与寻址写法转换。
- **跨平台真机汇编与反汇编沙箱（`x86_asm_verify`）**：自动探测 Linux / macOS / Windows 本机 `PATH` 工具链，Windows 未装原生 `nasm` 时无缝回退至 **WSL**；支持 `bits16` 平坦二进制（输出机器码 Hex Dump 与 `i8086` 反汇编）与 `elf32` 编译链接校验，**仅做编译反汇编，绝不执行生成的二进制产物**。
- **经典外设芯片双向向导（`x86_chip_wizard`）**：覆盖 **8255A**（方式选择字 / C 口 BSR 置位复位 / `INTE` 中断允许位）、**8253 / 8254**（控制字 / 8254 Read-back / 分频初值计算 / 超 `65536` 自动因式分解双通道级联方案）、**8259A**（`ICW1–ICW4` 与 `OCW1–OCW3` 奇偶口序列 + 硬件中断向量安装与 `EOI` 服务程序模板）及 **8251A**（含 `00H×3, 40H` 安全软件复位序列）。
- **全端自适应与实时热更新配置**：同时兼容 **WebUI**、**Desktop 桌面端**、**`dsh-tui` 终端界面** 与 **`headless` 批处理模式**；在图形端内置双语设置面板，8 项配置全部支持免重启实时生效。

---

## 系统架构

```mermaid
flowchart LR
    User["学习者 / 开发者提问"] --> DSH["DeepSeek Harness (Cordis 内核)"]
    SettingsUI["WebUI / Desktop\n设置 → x86 微机助教"] <-->|"实时热更新 (Volatile)"| Config["宿主配置 · x86-tutor"]
    Config --> DSH
    DSH --> Skill["ctx.skills · x86-micro-tutor\n(Tool-First 导学策略 + 动态配置注入)"]
    Skill --> Refs["references/01..04\n四模块精炼参考手册"]
    DSH --> Tools["ctx.tools · 四大确定性工具"]
    Tools --> T1["x86_arch_calc\n实模式寻址 / IVT / ALU 标志"]
    Tools --> T2["x86_syntax_diagnose\n8086 静态查错 & MASM↔NASM"]
    Tools --> T3["x86_asm_verify\n跨平台 NASM & objdump 沙箱"]
    Tools --> T4["x86_chip_wizard\n8255A / 8253 / 8259A / 8251A"]
```

---

## 快速安装

> **环境要求**：`DeepSeek Harness >= 0.2.0`，`Node.js >= 22`。插件零第三方运行时依赖，直接复用宿主内置的 `@deepseek-ai/schemastery`，无需额外 `npm install`。

### 方式一：从 GitHub 直接安装（推荐）

```bash
# 安装到 web Profile（也可替换为 x86-lab、dsh-tui 等任意自定义 Profile）
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor
dsh web
```

如需锁定可审计的精确发布提交（以 `v0.1.0` 为例），可在末尾附上 40 位 Commit SHA：

```bash
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor#8aa1b8991153fc77ad797bc06effbf447385911d
```

### 方式二：通过 DSH 插件市场源订阅

本仓库根目录内置标准 Format 1 索引文件 [`market-index.json`](./market-index.json)，可直接将以下 Raw 地址添加至 DSH 插件市场源：

```text
https://raw.githubusercontent.com/Aseneo/dsh-x86-tutor/main/market-index.json
```

### 方式三：本地源码链接（开发调试 / 独立 Profile）

插件支持直接从外部目录通过 `link:` 挂载（包括在 Windows Desktop 客户端的 `app.asar` 外部运行）：

```bash
# 新建互不干扰的独立实验 Profile 并挂载本地仓库
dsh --profile x86-lab --from-default-profile web --dump-config
dsh plugin --profile x86-lab add "link:/path/to/dsh-x86-tutor"
dsh x86-lab
```

---

## 快速上手示例

安装并启动 DSH 后，可以直接在对话中用自然语言提问，助教会按需加载 `x86-micro-tutor` 技能并自动组合调用底层工具：

1. **寻址回绕与标志位辨析**
   > “8086 实模式下 `FFFFH:0010H` 的物理地址是多少？如果 `AL=7FH`，在 `CF=1` 的前提下分别执行 `ADD AL, 1` 和 `INC AL`，`CF`、`OF`、`SF` 以及 `JO` / `JC` 跳转结果有什么差异？”
2. **汇编语法排错与方言转换**
   > “帮我检查下面这段 8086 代码有哪些语法硬伤，并改写成合法的 NASM 16 位代码：`MOV DS, 1000H`、`MOV [BX], [SI]`、`MOV AX, [BX+BP]`、`PUSH AL`、`OUT 300H, AL`。”
3. **真机编译看机器码与小端字节序**
   > “写一段向 `206H` 控制口写入 `80H` 的 16 位汇编，调用 `x86_asm_verify` 实际汇编，给我看生成的十六进制机器码字节和反汇编结果。”
4. **外设接口多芯片协同设计**
   > “系统输入时钟为 2 MHz，要求用 8253 每隔 55 ms 触发一次 8259A 的 `IR0` 中断（向量号 `08H`），在中断服务程序中更新连接在 8255A A 口上的指示灯。请推算分频方案、逐位列出各芯片控制字，并给出经 NASM 验证通过的初始化与中断服务程序。”

---

## 工具与内置技能一览

| 组件名称 | 类型 | 核心职责 |
| :--- | :--- | :--- |
| `x86_arch_calc` | Tool | 实模式 `段:偏移` 20 位物理地址合成、`A20` 回绕判定、段寄存器默认配对检查、`IVT` 向量地址换算、小端字节排布表，以及 8/16 位 ALU 标志位与条件跳转仿真。 |
| `x86_syntax_diagnose` | Tool | 8086 汇编静态规则扫描（段寄存器立即数、双内存操作数、非法基址变址、操作数位宽冲突、写 `CS`、`> 0FFH` 端口寻址等）与 `MASM ↔ NASM` 方言诊断改写。 |
| `x86_asm_verify` | Tool | 调用本机或 WSL 下的 `nasm` + `objdump` / `ndisasm` / `llvm-objdump` / `ld` 完成 `bits16` 平坦二进制或 `elf32` 编译、链接与反汇编核验。 |
| `x86_chip_wizard` | Tool | `8255A`、`8253/8254`、`8259A`、`8251A` 控制字正向生成与反向按位解码、8253 自动双通道级联分解、端口步进映射及 8086 初始化 / `ISR` 模板生成。 |
| `x86-micro-tutor` | Skill | 约束 Tool-First 防幻觉工作流、苏格拉底自测互动与多端图表输出规范，内含 `01` 架构、`02` 指令语法、`03` 工具链调试、`04` 外设接口四份精炼参考手册。 |

---

## 设置面板与配置项参考

在 DSH **WebUI** 或 **Desktop** 客户端中打开 **设置 → x86 微机助教**，即可通过可视化面板实时调整全部 8 项运行策略（修改立即保存并在下一次工具调用或技能加载时生效，无需重启宿主；点击底部 **恢复默认设置** 可一键还原）：

| 配置项 | 重要度 | 默认值 | 可选范围 | 功能说明与适用场景 |
| :--- | :---: | :---: | :--- | :--- |
| `strictToolFirst` | **高** | `true` | `boolean` | **防幻觉核心开关**。强制模型在回答寻址、标志位、语法查错和外设控制字前必须先调用插件工具获取真值；仅在做“裸模型 vs 插件”对比实验时临时关闭。 |
| `defaultFlavor` | **高** | `"auto"` | `"auto"` \| `"masm"` \| `"nasm"` | **默认汇编方言基准**。当输入代码缺少明显伪指令特征时作为诊断回退方言，并决定生成新示例时优先采用的语法风格。 |
| `enableAsmSandbox` | **高** | `true` | `boolean` | **真机汇编沙箱总开关**。控制是否允许 `x86_asm_verify` 调用外部汇编器与反汇编器；在严格受限环境或纯静态理论教学时可关闭。 |
| `preferredToolchain` | 中 | `"auto"` | `"auto"` \| `"native"` \| `"wsl"` | **跨平台工具链偏好**。`auto` 优先查找本机 `PATH` 中的原生工具，Windows 未安装原生 `nasm` 时自动回退至 `WSL`。 |
| `sandboxTimeoutMs` | 中 | `15000` | `2000` – `60000` | **单次沙箱验证超时上限（毫秒）**。Windows 首次冷启动唤醒 WSL 建议保持 `15000` 以上；纯原生环境可按需调小。 |
| `defaultPortStep` | 中 | `1` | `1` \| `2` \| `4` | **外设寄存器默认地址步进**。标准 PC 连续端口编址选 `1`；16 位数据总线奇偶分体实验箱（如 `A1` 接芯片 `A0`）常选 `2`。 |
| `socraticQuizMode` | 中 | `false` | `boolean` | **苏格拉底互动测验模式**。开启后助教会先在后台静默调用工具算出标准真值，每次向学习者抛出一个小问题，待作答后再逐位批改讲评。 |
| `diagramStyle` | 中 | `"auto"` | `"auto"` \| `"mermaid"` \| `"ascii"` \| `"off"` | **多端硬件框图格式**。控制信号流与内存布局的可视化形式（详见下方多端适配建议）。 |

### 多端 UI 适配建议

| 运行终端 | 推荐 `diagramStyle` | 呈现效果说明 |
| :--- | :---: | :--- |
| **WebUI / Desktop** | `"auto"` 或 `"mermaid"` | 渲染完整的图形化设置面板、可折叠工具调用卡片、Mermaid 硬件连线框图与 Markdown 表格。 |
| **终端界面（`dsh-tui`）** | `"ascii"` | 自动指示助教绘制纯字符方框连线图与脉冲时序波形，避免在纯文本终端直接刷出 Mermaid 源码。 |
| **无头模式（`headless`）** | `"ascii"` 或 `"off"` | 设为 `"off"` 时仅输出结构化 Markdown 表格与代码，便于自动化评测脚本直接解析输出。 |

---

## 跨平台验证与安全边界

- **多平台自动探测**：Linux 与 macOS 直接调用 `PATH` 中的 `nasm`、`objdump` / `llvm-objdump` / `ndisasm` 与 `ld`；Windows 在 `auto` 模式下优先使用本机 `nasm`，缺失时自动切换至 WSL 工具链；若环境未安装汇编器，工具会返回对应系统的安装命令指引。
- **严格沙箱隔离**：`x86_asm_verify` 仅接受自包含汇编源码，拒绝 `%include` / `incbin` 等外部文件指令，使用 `nasm -a` 关闭宏预处理，并在每次调用后自动销毁独立临时目录、限制输出体积与执行时长。**所有汇编与链接产物仅供读取字节码和反汇编文本，绝不会被执行。**
- **零遥测与隐私干净**：插件不包含任何遥测上报、外部网络请求或硬编码私有路径。

---

## 仓库目录与本地开发

```text
dsh-x86-tutor/
├── index.js                  # Cordis 宿主插件入口（注册 4 工具 + 技能提供者 + Config）
├── client.js                 # WebUI / Desktop 原生双语设置面板模块
├── cordis.patch.yml          # DSH Profile 注入补丁配置
├── market-index.json         # DSH 插件市场 Format 1 索引清单
├── icon.svg                  # 插件矢量图标
├── locale/                   # 插件管理器中英双语元数据 (zh.json / en.json)
├── lib/
│   ├── config.js             # 宿主共享 Schemastery 解析与运行时配置校验
│   ├── skill-provider.js     # 内置技能加载与动态配置段落注入
│   ├── utils/parse.js        # 进制解析、位操作与 Schema 构造工具
│   └── tools/                # 四大确定性工具实现 (arch / syntax / asm / chip)
├── skills/x86-micro-tutor/   # 导学 SKILL.md 与 01~04 四模块精炼参考手册
└── test/plugin.test.js       # 覆盖 Schema、工具边界、UI 交互与真机汇编的测试套件
```

在仓库根目录运行测试与打包预检：

```bash
node --test test/*.test.js
npm pack --dry-run
```

---

## 许可证

[MIT](./LICENSE) © 2026 Aseneo
