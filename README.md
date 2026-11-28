# dsh-x86-tutor
**简体中文** | [English](./README.en.md)

面向 8086/x86 体系结构、MASM/NASM 汇编诊断、机器码验证和经典外设芯片的 DeepSeek Harness（DSH）插件，内置微机原理与接口技术导学技能。

助教将确定性工具与分步教学结合。工具负责计算实模式地址和 ALU 标志位、诊断汇编语法、核对机器码，以及编解码外设控制字。导学技能逐步解释工具结果，也可以据此出题并批改。

## 架构

```mermaid
flowchart LR
    User["学生"] --> Host["DeepSeek Harness / Cordis"]
    UI["WebUI / Desktop 设置"] <--> Config["宿主设置 · x86-tutor"]
    Config --> Host
    Host --> Skill["x86-micro-tutor 导学技能"]
    Host --> Arch["x86_arch_calc"]
    Host --> Syntax["x86_syntax_diagnose"]
    Host --> Verify["x86_asm_verify"]
    Host --> Chip["x86_chip_wizard"]
    Verify --> Backend["本机或 WSL 工具链"]
```

## 安装

**DSH >= 0.2.0** 提供 Cordis 工具和技能注册、宿主配置 Schema 及浏览器设置接口。**Node.js >= 22** 是插件 ES 模块和内置测试运行器的运行基线。配置 Schema 复用宿主的 Schemastery，因此源码可通过链接放在宿主包或 Desktop 的 `app.asar` 外部。独立运行 Node 时，如找不到 Schema 包，插件使用运行时默认配置。

### 从 GitHub 安装

```sh
dsh plugin --profile web add github:Aseneo/dsh-x86-tutor
dsh web
```

### 链接本地源码

如需使用独立配置，执行以下命令，将示例路径替换为源码目录的绝对路径。在 Windows 上可使用形如 `"link:C:/work/dsh-x86-tutor"` 的路径。

```sh
dsh --profile x86-lab --from-default-profile web --dump-config
dsh plugin --profile x86-lab add "link:/absolute/path/to/dsh-x86-tutor"
dsh x86-lab
```

### 插件市场

仓库也提供 [DSH 插件市场 Format 1 索引](./market-index.json)。

## WebUI / Desktop 设置面板

宿主加载插件后，在 WebUI 0.2.0 或 Desktop 0.2.2 打开 **设置 → x86 微机助教**。顶部状态栏显示工具优先、汇编方言、汇编验证、图示和测验的当前值。开关和预设会立即保存。自定义验证超时时，输入数值后点击 **保存** 或离开输入框，设置面板会把数值限制在 2000–60000 毫秒。

点击 **恢复默认设置** 可清除全部八项用户覆盖值，使设置继承宿主默认值。底部状态栏显示保存结果或只读状态。保存成功后，设置在下一次工具调用或技能加载时生效。

## 工具与技能

| 名称 | 类型 | 功能 |
| --- | --- | --- |
| `x86_arch_calc` | 工具 | 计算实模式地址与 A20 回绕、IVT 偏移、小端字节布局，以及 8/16 位 ALU 标志位和跳转条件。 |
| `x86_syntax_diagnose` | 工具 | 识别 MASM/NASM 方言，诊断寻址、操作数宽度、段寄存器及端口相关的常见 8086 错误。 |
| `x86_asm_verify` | 工具 | 汇编并反汇编 16 位平坦二进制或 ELF32 目标文件。支持相应工具链时也可链接 ELF32 程序。 |
| `x86_chip_wizard` | 工具 | 双向编解码 8255A、8253/8254、8259A 和 8251A 控制字，生成初始化代码，并覆盖 PIT 级联和 8259A 中断模板。 |
| `x86-micro-tutor` | 技能 | 指导工具优先的讲解与测验，按客户端选择图示，并提供 `skills/x86-micro-tutor/references/` 下的四篇参考。 |

## 多端适配

| 客户端 | 建议 `diagramStyle` | 输出 |
| --- | --- | --- |
| WebUI | `auto` 或 `mermaid` | Mermaid 图示及 Markdown 工具结果 |
| Desktop | `auto` 或 `mermaid` | Mermaid 图示及 Markdown 工具结果 |
| `dsh-tui` | `ascii` | 纯文本连线图和波形 |
| `headless` | `ascii` 或 `off` | 纯文本图示或 Markdown 表格 |

`auto` 通常输出 Mermaid。请求注明使用纯文本终端或 TUI 时，技能会改用 ASCII。

## 配置与重要度

| 设置 | 重要度 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `strictToolFirst` | 高 | `true` | 回答寻址、标志位、语法和外设控制字问题前先调用工具。 |
| `defaultFlavor` | 高 | `auto` | 支持 `auto`、`masm` 和 `nasm`，用于判断方言不明确的语法并指导新示例。 |
| `enableAsmSandbox` | 高 | `true` | 允许调用外部汇编、链接和反汇编工具核对机器码。 |
| `preferredToolchain` | 中 | `auto` | 选择本机工具链、Windows WSL，或自动优先尝试本机工具。 |
| `sandboxTimeoutMs` | 中 | `15000` | 限制单次验证用时，范围为 2000–60000 毫秒。 |
| `defaultPortStep` | 中 | `1` | 按硬件译码设置芯片寄存器的端口地址步进，可选 1、2 或 4。 |
| `socraticQuizMode` | 中 | `false` | 提前用工具计算标准答案，等学生作答后再讲评。 |
| `diagramStyle` | 中 | `auto` | 选择 `auto`、`mermaid`、`ascii` 或 `off`。选择 `off` 时使用表格。 |

## 跨平台汇编验证与安全边界

- Linux 和 macOS 从 `PATH` 查找本机 NASM 与反汇编工具。Windows 上的 `auto` 优先使用本机 NASM，找不到时尝试 WSL。`native` 指定本机，`wsl` 指定 Windows 上的 WSL。缺少 NASM 时，工具返回安装提示。
- 16 位平坦二进制通过 GNU `objdump` 或 NASM 自带的 `ndisasm` 反汇编。ELF32 使用 GNU `objdump` 或 `llvm-objdump`。Linux 和 WSL 可选择链接导出 `_start` 的 ELF32 程序。macOS 和 Windows 的本机工具链可用合适的反汇编器检查 ELF32 目标文件。
- 验证只接受自包含源码，拒绝引用外部文件的指令，禁用 NASM 预处理，并在临时目录中运行工具，限制运行时间和输出大小。**生成的二进制文件不会被执行。** 验证结果分别报告汇编、链接和反汇编的结果。

## 测试

在源码目录中运行以下命令。单元测试覆盖工具、运行时配置和设置面板交互。集成用例在可用时调用 NASM。打包预检列出发行文件。

```sh
node --test test/*.test.js
npm pack --dry-run
```

## 许可证

[MIT](./LICENSE) © 2026 Aseneo
