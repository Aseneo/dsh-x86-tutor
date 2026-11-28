import { enumOf, number, objectSchema, success } from "../utils/parse.js";
import { resolveRuntimeConfig } from "../config.js";

const byteRegisters = new Set(["AL", "AH", "BL", "BH", "CL", "CH", "DL", "DH"]);
const wordRegisters = new Set(["AX", "BX", "CX", "DX", "SI", "DI", "SP", "BP", "CS", "DS", "SS", "ES"]);
const segment = /^(?:CS|DS|SS|ES)$/i;
const binaryMemoryOps = /^(?:MOV|ADD|ADC|SUB|SBB|CMP|AND|OR|XOR|TEST|XCHG)$/i;
const sized = /\b(?:byte|word|dword)\b/i;
const identifier = /^[A-Za-z_.$?@][\w.$?@]*$/;
const dataLabel = /^\s*([A-Za-z_.$?@][\w.$?@]*)\s*:?\s+(?:db|dw|dd|resb|resw|resd)\b/i;
const masmOnly = /(?:^\s*(?:\w+\s+)?(?:SEGMENT|ENDS|ASSUME|PROC|ENDP|INVOKE)\b)|\bDUP\s*\(|\bOFFSET\s+|\b(?:BYTE|WORD|DWORD)\s+PTR\b|^\s*\.(?:data|code|model|stack)\b/i;
const nasmOnly = /^\s*\[?(?:section|segment\s+\.|bits|times|global|extern|cpu)\b|\b(?:byte|word|dword)\s+\[/i;
const dialectText = (line) => line.replace(/"[^"]*"|'[^']*'/g, '""');

function separate(line) {
  // Match complete quoted tokens before searching for an unquoted semicolon.
  const match = /^(?:"[^"]*"|'[^']*'|[^;'"])*/.exec(line);
  const code = match[0];
  return [code, line.slice(code.length)];
}

function lint(args, config) {
  const inputs = args.code.replace(/\r\n?/g, "\n").split("\n").map(separate);
  const sourceLines = inputs.map(([code]) => code);
  const masm = sourceLines.some((line) => masmOnly.test(dialectText(line)) && !nasmOnly.test(dialectText(line)));
  const nasm = sourceLines.some((line) => nasmOnly.test(dialectText(line)));
  const requested = args.flavor && args.flavor !== "auto";
  const flavorSource = requested ? "explicit" : masm && nasm ? "mixed" : masm || nasm ? "heuristic" : "config";
  const mixedTarget = flavorSource === "mixed" && (args.targetFlavor === "nasm" || args.targetFlavor === "masm");
  const flavor = requested ? args.flavor : mixedTarget ? args.targetFlavor
    : masm ? "masm" : nasm ? "nasm" : config.defaultFlavor === "auto" ? "masm" : config.defaultFlavor;
  const target = args.targetFlavor && args.targetFlavor !== "keep" ? args.targetFlavor : flavor;
  const symbols = sourceLines.map((line) => dataLabel.exec(line)?.[1]).filter(Boolean);
  const isData = (token) => symbols.some((name) => flavor === "masm" ? name.toUpperCase() === token.toUpperCase() : name === token);
  const diagnostics = [];
  const rewritten = inputs.map(([source, comment], i) => {
    const report = (severity, ruleId, message, fixHint) => diagnostics.push({ line: i + 1, severity, ruleId, message, fixHint });
    const indent = /^\s*/.exec(source)[0];
    const line = source.trim();
    if (!line) return source + comment;
    const removeModel = target === "nasm" && /^\.model\b/i.test(line);
    if (removeModel || flavor === "nasm" && masmOnly.test(dialectText(line)) && !nasmOnly.test(dialectText(line))) {
      report("error", !removeModel && /\bOFFSET\b/i.test(line) ? "NASM_OFFSET" : "MASM_DIRECTIVE",
        "NASM 不识别此 MASM 写法。", "取地址用标号，内存用方括号。段、重复定义和尺寸分别使用 section、times、byte/word。");
    }
    if (flavor === "masm" && nasmOnly.test(dialectText(line))) {
      report("error", "NASM_DIRECTIVE", "此处使用了 NASM 写法。", "使用 .DATA/.CODE 或 SEGMENT/ENDS，并使用 BYTE PTR/WORD PTR。");
    }
    if (removeModel) return indent + "; [removed MASM directive] " + line + (comment ? " " + comment : "");
    if (target === "nasm" && /^\.data$/i.test(line)) return indent + "section .data" + (comment ? " " + comment : "");
    if (target === "nasm" && /^\.code$/i.test(line)) return indent + "section .text" + (comment ? " " + comment : "");
    const match = /^(?:([A-Za-z_.$?@][\w.$?@]*:\s*))?([A-Za-z]+)\s+(.+)$/.exec(line);
    if (!match) return source + comment;
    const [, label = "", opcode, operands] = match;
    const op = opcode.toUpperCase();
    const tokens = operands.split(",").map((token) => token.trim());
    const [dest, src = ""] = tokens;
    const width = (token) => byteRegisters.has(token.toUpperCase()) || /\bbyte\b/i.test(token) ? 8
      : wordRegisters.has(token.toUpperCase()) || /\bword\b/i.test(token) ? 16 : 0;
    const memory = (token) => token.includes("[") || flavor === "masm" && isData(token);
    const bareSymbol = (token) => identifier.test(token) && !width(token);
    const finish = (text) => indent + label + text + (comment ? " " + comment : "");
    if ((op === "MOV" || op === "POP") && dest.toUpperCase() === "CS") {
      report("error", "WRITE_CS", "8086 不能以该指令写入 CS。", "使用远 JMP/CALL、RETF 或 IRET。");
    }
    let relay = false;
    if (op === "MOV" && segment.test(dest) && segment.test(src)) {
      report("error", "SEGMENT_TO_SEGMENT", "不能在两个段寄存器之间直接 MOV。", "使用 16 位通用寄存器中转。");
    }
    if (op === "MOV" && segment.test(dest) && !width(src) && !memory(src)) {
      relay = dest.toUpperCase() !== "CS";
      report("error", "SEGMENT_IMMEDIATE", "段寄存器不能直接接收立即数或段标号。", "先 MOV AX, " + src + "，再 MOV " + dest + ", AX。");
    }
    if (binaryMemoryOps.test(op) && memory(dest) && memory(src)) {
      report("error", "MEMORY_TO_MEMORY", "该指令不能同时使用两个显式内存操作数。", "确认尺寸后，先用 AL 或 AX 读源操作数，再对目的操作数执行指令。");
    }
    for (const token of tokens) {
      const inside = /\[([^\]]*)\]/.exec(token)?.[1];
      if (inside === undefined) continue;
      const registerNames = inside.toUpperCase().replace(/^\s*(?:CS|DS|SS|ES)\s*:\s*/, "")
        .match(/\b(?:[ABCD][HLX]|[SB]P|[SD]I|CS|DS|SS|ES|FS|GS|[ER](?:[ABCD]X|[SB]P|[SD]I)|R(?:[89]|1[0-5])[DWB]?)\b/g) ?? [];
      const legal = registerNames.every((reg) => ["BX", "BP", "SI", "DI"].includes(reg)) &&
        (registerNames.length <= 1 || registerNames.length === 2 &&
          registerNames.filter((reg) => reg === "BX" || reg === "BP").length === 1) &&
        !/[*/]/.test(inside) && !/-\s*(?:BX|BP|SI|DI)\b/i.test(inside);
      if (!legal) {
        report("error", "ILLEGAL_ADDRESS", "非法 8086 有效地址 " + token + "。", "单寄存器用 BX/BP/SI/DI，双寄存器用 BX/BP 与 SI/DI 各一个。");
      } else if (registerNames.includes("BP") && !/\b(?:CS|DS|SS|ES)\s*:/i.test(token)) {
        report("info", "BP_DEFAULT_SS", "含 BP 的有效地址默认使用 SS。", "若需要 DS，显式写出 DS 段覆盖。");
      }
    }
    if (binaryMemoryOps.test(op) && width(dest) && width(src) && width(dest) !== width(src) ||
        /^(?:PUSH|POP)$/.test(op) && width(dest) === 8) {
      report("error", "OPERAND_WIDTH", "操作数位宽不兼容。", "匹配 8/16 位操作数。8086 PUSH/POP 的操作数为 16 位。");
    }
    if (dest.includes("[") && !sized.test(dest) && !width(src) &&
        (binaryMemoryOps.test(op) && !memory(src) || /^(?:INC|DEC|NEG|NOT|SHL|SAL|SHR|SAR|ROL|ROR|RCL|RCR)$/.test(op)) &&
        !(flavor === "masm" && isData(dest.slice(dest.indexOf("[") + 1, dest.indexOf("]")).trim()))) {
      report("warning", "AMBIGUOUS_SIZE", "单凭操作数无法推断内存访问尺寸。", "按实际数据写 " + (flavor === "masm" ? "BYTE PTR 或 WORD PTR。" : "byte 或 word。"));
    }
    const portToken = op === "OUT" ? dest : src;
    let port = null;
    if (op === "IN" || op === "OUT") {
      try { port = number(portToken, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, "port"); } catch { /* Registers and expressions need context. */ }
      if (port !== null && (port < 0 || port > 65535)) report("error", "PORT_OUT_OF_RANGE", "端口地址必须在 0000H 到 FFFFH 之间。", "核对硬件译码地址。");
      else if (port > 255) report("error", "PORT_REQUIRES_DX", "直接端口字段只有 8 位（00H–FFH），NASM 会静默截断高字节并保留警告。",
        "先 MOV DX, " + portToken + "，再 " + (op === "OUT" ? "OUT DX, " + src : "IN " + dest + ", DX") + "。");
      const accumulator = op === "OUT" ? src : dest;
      if (!/^(?:AL|AX)$/i.test(accumulator)) report("error", "IO_ACCUMULATOR", "8086 端口指令的数据操作数只能是 AL 或 AX。", "先将数据放入累加器。");
      if (width(portToken) && !/^DX$/i.test(portToken)) report("error", "IO_PORT_REGISTER", "8086 间接端口寻址只能使用 DX。", "将端口地址放入 DX。");
    }
    if (flavor === "nasm" && binaryMemoryOps.test(op)) {
      for (const token of tokens) {
        if (isData(token) && (token === dest || op !== "MOV" || !segment.test(dest))) {
          report("warning", "NASM_BARE_LABEL", "裸标号 " + token + " 表示地址。", "若要访问变量值，请用 [" + token + "]。");
        }
      }
    }
    if (target === "nasm") {
      if (flavor === "masm" && binaryMemoryOps.test(op)) {
        for (let j = 0; j < tokens.length; j++) if (isData(tokens[j])) tokens[j] = "[" + tokens[j] + "]";
      }
      for (let j = 0; j < tokens.length; j++) tokens[j] = tokens[j].replace(/^OFFSET\s+(?=[\w.$?@]+$)/i, "").replace(/\b(BYTE|WORD|DWORD)\s+PTR\b/ig, "$1");
    } else if (flavor === "nasm" && target === "masm") {
      if (/^section\s+\.data$/i.test(line)) return finish(".DATA");
      if (/^section\s+\.text$/i.test(line)) return finish(".CODE");
      if (op === "MOV" && isData(src)) tokens[1] = "OFFSET " + src;
      for (let j = 0; j < tokens.length; j++) tokens[j] = tokens[j].replace(/\b(BYTE|WORD|DWORD)\s+(?=\[)/ig, "$1 PTR ");
    }
    if (relay) {
      const operand = tokens[1];
      if (bareSymbol(operand) && !/\s/.test(operand)) return source + comment; // Segment relocation needs the program's layout.
      return finish("MOV AX, " + operand + "\n" + indent + "MOV " + dest + ", AX");
    }
    if (port > 255 && port <= 65535) return finish("MOV DX, " + portToken + "\n" + indent + (op === "OUT" ? "OUT DX, " + src : "IN " + dest + ", DX"));
    if (tokens.join(",") !== operands.split(",").map((token) => token.trim()).join(",")) return finish(opcode + " " + tokens.join(", "));
    return source + comment;
  });
  const suggestedCode = rewritten.join("\n");
  const changed = suggestedCode !== args.code.replace(/\r\n?/g, "\n");
  const message = diagnostics.length ? diagnostics.map((d) => "- 第 " + d.line + " 行 [" + d.severity + "/" + d.ruleId + "] " + d.message + " " + d.fixHint).join("\n")
    : "未发现本工具覆盖的常见问题。";
  return success("### 8086 语法诊断（" + flavor.toUpperCase() + " → " + target.toUpperCase() + "）\n\n" + message +
    (changed ? "\n\n候选改写（请核对寄存器占用、段布局和剩余诊断）\n\n```asm\n" + suggestedCode + "\n```" : ""),
    { flavor, flavorSource, targetFlavor: target, diagnostics, ...(changed ? { suggestedCode } : {}) });
}

const definition = {
  name: "x86_syntax_diagnose",
  title: "8086 汇编语法诊断",
  description: "逐行检查 8086 寻址、位宽、段寄存器、端口与 MASM/NASM 方言。",
  parameters: objectSchema(["code"], { code: { type: "string" }, flavor: enumOf("auto", "masm", "nasm"), targetFlavor: enumOf("masm", "nasm", "keep") })
};

export function createSyntaxLinter(getConfig = () => resolveRuntimeConfig({})) {
  return { ...definition, execute: (args) => lint(args, getConfig()) };
}

export const syntaxLinter = createSyntaxLinter();
