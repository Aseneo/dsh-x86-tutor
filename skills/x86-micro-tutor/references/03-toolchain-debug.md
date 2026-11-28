# 汇编、链接与调试工作流

## DOS 与 OMF

1. 用对应 16 位 MASM 版本汇编 `HELLO.ASM`，经典交互式版本可用 `MASM HELLO.ASM;`。查看首个错误和列表文件中的符号、段和偏移。
2. 用 DOS OMF 版 `LINK HELLO.OBJ;` 得到 `HELLO.EXE`。链接器解析跨模块符号和段重定位。确认 `END start` 入口、栈段和 DS 初始化。较新的 Win32 MASM/LINK 输出 COFF/PE，适用于另一套格式。
3. 在 DOS 或兼容仿真环境运行 `DEBUG HELLO.EXE`。记录初始段寄存器；单步越过数据段装载后，再查看 DS 下的变量。平坦 .COM 常由 NASM 直接生成，也可使用支持 tiny 模型和 DOS .COM 生成的传统工具链。

| 命令 | 用法 | 观察点 |
|---|---|---|
| R | `r`、`r ax` | 当前寄存器、标志和下一条指令；指定寄存器可交互编辑 |
| D | `d ds:100 l 20` | 按地址转储内存，核对小端 |
| E | `e ds:100 34 12` | 写入连续字节，再用 D 核对 |
| U | `u cs:100 l 10` | 从指定字节开始反汇编，注意指令边界 |
| T | `t` | 跟踪一条指令，通常会进入 CALL 中 |
| P | `p` | 跳过调用或循环等复合操作以观察返回状态 |
| G | `g`、`g=100 108` | 从当前或指定地址运行至断点 |
| A | `a 100` | 在指定偏移交互汇编，空行退出 |

DEBUG 的数值通常按十六进制输入。D/E 使用 DS 的场合多，U/A/G 主要针对代码，练习时显式给段以便复核。涉及软件中断或宿主服务时，优先用 P 越过并检查结果。更改字节后，先 U 检查编码再运行。

## 现代工具链

先检查 `nasm -v` 与 `objdump --version`。Linux/WSL Ubuntu 可装 `nasm binutils`。macOS 可用 Homebrew NASM 提供的 `ndisasm` 检查平坦代码，用 LLVM 工具处理 ELF 对象。Windows 可安装 NASM 并配置 PATH，或使用 WSL Ubuntu 的完整工具链。GNU objdump 与系统同名工具支持的参数、格式可能不同。

### 16 位平坦目标

```sh
nasm -f bin source.asm -o out.bin
ndisasm -b 16 out.bin
objdump -D -b binary -m i8086 -M intel out.bin
```

`bits 16` 设置默认操作数和地址尺寸；`cpu 8086` 约束指令代际；`org` 调整标号的装入偏移。DOS .COM 可用 `org 100h`，裸机程序须匹配实验板装入地址。用 `ndisasm -o 0x100` 对齐显示起始偏移。平坦文件缺少符号、节权限和重定位信息，数据字节可能被误解为指令。用原始字节和源清单核查反汇编边界。

### 32 位 ELF

```asm
global _start
section .text
_start:
    mov eax, 1
    xor ebx, ebx
    int 80h
```

```sh
nasm -f elf32 source.asm -o out.o
objdump -dr -M intel out.o
ld -m elf_i386 -o out.elf out.o
readelf -h out.elf
objdump -d -M intel out.elf
# 使用 LLVM 时检查目标文件
llvm-objdump -d --x86-asm-syntax=intel out.o
```

目标文件是 ELF32 可重定位对象，`objdump -r` 可显示未完成的重定位。链接成功后用 `readelf -h` 核对 Class、Machine、Type 和 Entry。macOS 和 Windows 可直接检查 `out.o`，GNU ELF 链接可在 Linux 或 WSL 完成。示例里的 `int 80h` 使用 Linux i386 系统调用约定，DOS 的 `int 21h` 使用另一套约定。插件验证阶段到查看字节、符号和头部为止。

## 排查树

| 现象 | 优先检查 |
|---|---|
| 找不到汇编器／反汇编器 | 当前进程 PATH；Windows 的原生或 WSL 后端；确认所选后端提供的工具支持目标格式 |
| 第一行就是未知指令或伪指令 | 方言、注释和编码；MASM 的 `OFFSET`／`PTR`／`ASSUME` 与 NASM 语法 |
| invalid combination of opcode and operands | 目标位宽、段寄存器、显式双内存操作数、IN/OUT 数据寄存器 |
| invalid effective address／operation size not specified | 8086 基址及变址组合；内存与立即数的尺寸修饰 |
| undefined symbol／relocation truncated | 标号拼写与是否导出；跳转距离；目标是否支持所需重定位或数据宽度 |
| file format not recognized／wrong machine | 分清 flat bin、OMF、COFF、ELF32；确认链接器支持对应架构和格式 |
| 缺失入口／Undefined reference | `global _start`、`.text` 与目标文件列表；通过 `readelf -s` 检查符号 |
| 汇编通过但反汇编看似错位 | 同一原始字节用 16/32 位正确模式解码，检查起始偏移、数据和代码边界 |

复制最小失败片段并保留原行号，修正首个导致级联错误的行，然后重新汇编。插件使用 NASM `-a` 关闭预处理，先展开宏并移除依赖外部文件的指令；常用 `BITS`、`ORG`、`SECTION` 和 `GLOBAL` 会转成汇编器底层形式。跨格式移植按段布局、入口约定、数据引用逐项验证。

参考 [NASM 官方手册](https://www.nasm.us/doc/)。
