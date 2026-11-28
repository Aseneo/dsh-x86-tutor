# 8086 指令、寻址与汇编方言

## 七类操作数寻址

| 类别 | 例子 | 含义 |
|---|---|---|
| 立即数 | `mov ax,1234h` | 常数是源操作数 |
| 寄存器 | `mov dx,ax` | 从寄存器读写 |
| 直接内存 | `mov al,[1234h]` | 偏移由指令字段给出 |
| 寄存器间接 | `mov ax,[si]` | 偏移来自 BX/BP/SI/DI 之一 |
| 寄存器相对 | `mov ax,[bp+6]` | 单寄存器加位移 |
| 基址加变址 | `mov ax,[bx+di]` | BX/BP 之一加 SI/DI 之一 |
| 相对基址变址 | `mov ax,[bp+si+6]` | 合法双寄存器加位移 |

8086 无比例变址。禁止 `[SP]`、`[AX]`、`[BX+BP]`、`[SI+DI]`、`[SI*2]` 和 32/64 位寄存器。单独 `[BP]` 有效，编码以零位移表示，默认 SS。区分 `LEA BX,[SI+4]`（计算偏移）与 `MOV BX,[SI+4]`（读取内存内容）。相对跳转则以指令结束后的 IP 加位移，属于转移指令的寻址问题。

## 指令组与边界

| 组 | 指令 | 检查点 |
|---|---|---|
| 传送 | MOV、XCHG、LEA、LDS、LES、PUSH、POP | 普通 MOV 无内存到内存形式。段寄存器从 16 位寄存器或内存装入，段间需中转。用远转移等机制更新 CS。 |
| 算术 | ADD、ADC、SUB、SBB、CMP、INC、DEC、NEG | ADC/SBB 适合从低字到高字传递进借位；INC/DEC 保留 CF；NEG 最小补码会置 OF。 |
| 乘除 | MUL、IMUL、DIV、IDIV | 8 位乘积进 AX，16 位乘积进 DX:AX；8 位除法用 AX，商在 AL、余数在 AH；16 位商在 AX、余数在 DX。除零和商溢出均异常。 |
| 位逻辑 | AND、OR、XOR、NOT、TEST | TEST 更新标志并保留原操作数；NOT 本身不改标志。内存与立即数的组合常需明确宽度。 |
| 移位/循环 | SHL/SAL、SHR、SAR、ROL、ROR、RCL、RCR | 8086 编码使用计数 1 或 CL。SHR 补零，SAR 补符号，RCL/RCR 把 CF 纳入循环。 |
| 转移 | JMP、Jcc、CALL、RET、LOOP、INT、IRET | 近调用只保存 IP；远调用还保存 CS；硬件 ISR 用 IRET。LOOP 减 CX 后测试 CX≠0，保留标志。 |
| 字符串 | MOVS、CMPS、SCAS、LODS、STOS、REP | DS:SI 是常用源，ES:DI 是固定目的。DF 决定方向。REP 用 CX 计数，REPE/REPNE 在比较类指令上附加 ZF 条件。 |
| 端口 | IN、OUT | 数据寄存器只用 AL/AX。端口立即数限 FFH，较大端口先写 DX，例如 `mov dx,300h / out dx,al`。 |

排查时先固定处理器代际。PUSH AL、`MOV DS,1000H`、`MOV [BX],[SI]` 都会失败。PUSH 立即数、带直接多位计数的移位属于后续处理器编码。字符串 MOVS 有固定的隐式内存操作数，可用于内存复制。用 `CLD` 配合向前复制；重叠缓冲区需选择正确方向并恢复 DF。

## MASM 与 NASM

| 意图 | MASM（16 位常见写法） | NASM |
|---|---|---|
| 定义代码/数据 | `.MODEL SMALL`、`.DATA`、`.CODE` | `bits 16`、`section .text`、`section .data` |
| 变量内容 | `mov al,value` | `mov al,[value]` |
| 变量偏移 | `mov bx,OFFSET value` | `mov bx,value` |
| 无类型内存操作数 | `mov BYTE PTR [bx],0` | `mov byte [bx],0` |
| 重复初始化 | `db 10 DUP (0)` | `times 10 db 0` |
| 段关联 | `ASSUME DS:DATASEG` 辅助汇编 | 显式选择段，按输出格式布置段 |
| 入口和导出 | `END start`、`PUBLIC symbol` | `global symbol` 导出；由链接器或平坦布局确定入口 |

MASM 段关联只是声明，仍须在运行时加载 DS。NASM 裸标号是地址表达式；使用方括号才能读内容。以 A–F 开头的后缀式十六进制常量加前导 0，如 `0FFH`。数据段和代码段转换后，还要复核目标对象格式、重定位和段初始化。

## 两种 DOS 入口

MASM 小模型 .EXE（经 OMF 链接）。DOS 装入代码与栈，程序显式建立数据段。

```asm
.model small
.stack 100h
.data
    ch db 'A'
.code
start:
    mov ax,@data
    mov ds,ax
    mov dl,ch
    mov ah,02h
    int 21h
    mov ax,4c00h
    int 21h
end start
```

NASM .COM（`nasm -f bin`）。DOS PSP 占最前面 100H 字节，入口 CS:0100H，通常 CS=DS=ES=SS。以下示例依赖 DOS 提供初始栈。

```asm
bits 16
org 100h
    mov dx,msg
    mov ah,09h
    int 21h
    mov ax,4c00h
    int 21h
msg db 'Ready',13,10,'$'
```

## DOS INT 21H 速查

| AH | 输入 | 结果 |
|---|---|---|
| 01H | 无 | AL 收单个字符并回显 |
| 02H | DL 字符 | 标准输出写一个字符 |
| 09H | DS:DX 指向字符串 | 输出至 `$` 结束 |
| 0AH | DS:DX 指向缓冲区 | 首字节是容量；次字节返回长度（不含 CR）；字符从偏移 2 起，末尾留 CR |
| 25H | AL 向量号、DS:DX 新入口 | 安装向量 |
| 35H | AL 向量号 | ES:BX 返回现有入口 |
| 4CH | AL 返回码 | 结束进程并返回 DOS |

用 35H 保存原向量，再用 25H 安装新向量，结束前恢复。硬件 ISR 避免在任意时刻调用 DOS 服务，通常仅保存现场、记录事件、处理 EOI 并 IRET。
