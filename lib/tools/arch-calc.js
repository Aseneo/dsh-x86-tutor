import { bits, byte, choose, enumOf, hex, number, numericInput, objectSchema, success } from "../utils/parse.js";

const operations = ["ADD", "ADC", "SUB", "SBB", "CMP", "INC", "DEC", "NEG", "AND", "OR", "XOR", "TEST", "SHL", "SHR", "SAR"];
const operands = {
  IP: "CS", SP: "SS", BP: "SS", BX: "DS", SI: "DS", DI: "DS"
};

function address(args) {
  const explicitVector = args.vector !== undefined ? number(args.vector, 0, 255, "vector", { defaultHex: true }) : null;
  const segment = args.segment === undefined && explicitVector !== null ? 0
    : number(args.segment, 0, 0xFFFF, "segment", { defaultHex: true });
  const offset = args.offset === undefined && explicitVector !== null ? (segment === 0 ? explicitVector * 4 : 0)
    : number(args.offset, 0, 0xFFFF, "offset", { defaultHex: true });
  const start = segment << 4;
  const rawPA = start + offset;
  const pa20 = rawPA & 0xFFFFF;
  const a20Wraparound = rawPA > 0xFFFFF;
  const data = { segment, offset, rawPA, pa20, a20Wraparound, segmentRange: [start, start + 0xFFFF] };
  const lines = [
    "### 8086 段地址计算",
    "段基址 `" + hex(segment, 4) + "H × 10H = " + hex(start, 5) + "H`",
    "原始和 `" + hex(start, 5) + "H + " + hex(offset, 4) + "H = " + hex(rawPA, 5) + "H`，物理地址 **" + hex(pa20, 5) + "H**。",
    "段可达线性范围 `" + hex(start, 5) + "H–" + hex(start + 0xFFFF, 5) + "H`。",
    a20Wraparound ? "超过 1 MiB，原始 8086 只有 20 根地址线，高位丢弃后回绕。" : "地址落在 20 位地址空间内。"
  ];
  if (args.baseReg) {
    const expected = operands[choose(args.baseReg, Object.keys(operands), "baseReg")];
    const stringDestination = args.segReg === "ES" && args.baseReg === "DI";
    const valid = !args.segReg || args.segReg === expected || stringDestination;
    data.defaultSegmentCheck = { expected: stringDestination ? "ES" : expected, valid, stringDestination };
    lines.push(valid
      ? "段寄存器检查：" + (stringDestination ? "字符串目的操作数为 ES:DI。普通 [DI] 默认 DS。" : args.baseReg + " 默认使用 " + expected + "。")
      : "⚠ " + args.baseReg + " 默认使用 " + expected + "，请检查是否需要或允许段覆盖。");
  }
  const vector = explicitVector ?? (segment === 0 && offset <= 0x3FC && offset % 4 === 0 ? offset / 4 : null);
  if (vector !== null) {
    const ivtBase = vector * 4;
    data.ivt = { vector, ivtBase, ipAddr: ivtBase, csAddr: ivtBase + 2, bytes: ["IP_L", "IP_H", "CS_L", "CS_H"] };
    lines.push("IVT 向量 `" + hex(vector) + "H` 占 `" + hex(ivtBase, 4) + "H.." + hex(ivtBase + 3, 4) + "H`，字节顺序为 `IP_L, IP_H, CS_L, CS_H`。");
  }
  if (args.wordValue !== undefined) {
    const value = number(args.wordValue, 0, 0xFFFFFFFF, "wordValue", { defaultHex: true });
    const token = typeof args.wordValue === "string" ? args.wordValue.trim().replace(/^[+-]/, "") : "";
    const hexDigits = /^(?:0b[01]+|[01]+b|\d+d)$/i.test(token) ? ""
      : token.replace(/^0x|h$/i, "").replace(/^0(?=[a-f])/i, "");
    const length = value > 0xFFFF || hexDigits.length > 4 ? 4 : 2;
    data.littleEndian = Array.from({ length }, (_, i) => ({
      address: (pa20 + i) & 0xFFFFF,
      byte: (value >>> (8 * i)) & 0xFF
    }));
    lines.push("\n| 地址 | 小端字节 |\n|---|---|\n" + data.littleEndian.map((row) =>
      "| " + hex(row.address, 5) + "H | " + hex(row.byte) + "H |").join("\n"));
  }
  return success(lines.join("\n\n"), data);
}

function branches({ CF, OF, ZF, SF }) {
  const known = (inputs, predicate) => inputs.includes(null) ? null : predicate();
  const tests = [
    ["JE/JZ", [ZF], () => ZF === 1], ["JNE/JNZ", [ZF], () => ZF === 0],
    ["JA/JNBE", [CF, ZF], () => !CF && !ZF], ["JAE/JNB/ JNC", [CF], () => !CF],
    ["JB/JNAE/JC", [CF], () => CF === 1], ["JBE/JNA", [CF, ZF], () => Boolean(CF || ZF)],
    ["JG/JNLE", [ZF, SF, OF], () => !ZF && SF === OF], ["JGE/JNL", [SF, OF], () => SF === OF],
    ["JL/JNGE", [SF, OF], () => SF !== OF], ["JLE/JNG", [ZF, SF, OF], () => ZF === 1 || SF !== OF],
    ["JO", [OF], () => OF === 1], ["JNO", [OF], () => OF === 0],
    ["JS", [SF], () => SF === 1], ["JNS", [SF], () => SF === 0]
  ];
  return Object.fromEntries(tests.flatMap(([names, inputs, predicate]) =>
    names.split("/").map((name) => [name.trim(), known(inputs, predicate)])));
}

function alu(args) {
  const op = choose(args.op, operations, "op");
  const width = choose(args.width, [8, 16], "width");
  const modulus = 2 ** width;
  const mask = modulus - 1;
  const sign = modulus / 2;
  const signed = (n) => n >= sign ? n - modulus : n;
  const operand = (value, label) => number(value, -sign, mask, label) & mask;
  const a = operand(args.a, "a");
  const cfIn = Number(choose(args.cfIn ?? false, [true, false], "cfIn"));
  const isShift = ["SHL", "SHR", "SAR"].includes(op);
  const unary = ["INC", "DEC", "NEG"].includes(op);
  const b = unary || isShift ? null : operand(args.b, "b");
  let result, CF, OF, AF;
  let count = null;
  const notes = [];
  if (isShift) {
    count = number(args.count ?? 1, 0, 255, "count");
    result = a;
    CF = cfIn;
    OF = null;
    AF = null;
    for (let i = 0; i < count; i++) {
      CF = op === "SHL" ? Number(Boolean(result & sign)) : result & 1;
      if (op === "SHL") result = (result << 1) & mask;
      else if (op === "SHR") result >>>= 1;
      else result = (signed(result) >> 1) & mask;
    }
    if (count === 1) OF = op === "SHL" ? Number(Boolean(result & sign)) ^ CF
      : op === "SHR" ? Number(Boolean(a & sign)) : 0;
    if (count === 0) notes.push("计数为 0，所有标志保留。仅输入了原 CF，其余原标志未知。");
    else notes.push("8086 按 CL 的完整计数移位。AF 未定义，OF 仅在计数为 1 时定义。");
  } else if (["AND", "OR", "XOR", "TEST"].includes(op)) {
    result = op === "OR" ? a | b : op === "XOR" ? a ^ b : a & b;
    CF = 0;
    OF = 0;
    AF = null;
    notes.push("逻辑运算清零 CF 和 OF，AF 未定义。");
  } else {
    const left = op === "NEG" ? 0 : a;
    const right = op === "NEG" ? a : unary ? 1 : b;
    const subtract = ["SUB", "SBB", "CMP", "DEC", "NEG"].includes(op);
    const carry = ["ADC", "SBB"].includes(op) ? cfIn : 0;
    const direction = subtract ? -1 : 1;
    const raw = left + direction * (right + carry);
    const rawSigned = signed(left) + direction * (signed(right) + carry);
    const nibble = (left & 15) + direction * ((right & 15) + carry);
    result = raw & mask;
    CF = ["INC", "DEC"].includes(op) ? cfIn : Number(raw < 0 || raw > mask);
    OF = Number(rawSigned < -sign || rawSigned >= sign);
    AF = Number(nibble < 0 || nibble > 15);
    if (["INC", "DEC"].includes(op)) notes.push(op + " 保留输入 CF。");
  }
  if (["CMP", "TEST"].includes(op)) notes.push(op + " 只更新标志，结果不写回。");
  const flags = {
    CF, OF, ZF: count === 0 ? null : Number(result === 0), SF: count === 0 ? null : Number(Boolean(result & sign)),
    AF, PF: count === 0 ? null : Number(bits(result & 255).replaceAll("0", "").length % 2 === 0)
  };
  const mnemonics = { CF: ["NC", "CY"], OF: ["NV", "OV"], ZF: ["NZ", "ZR"], SF: ["PL", "NG"], AF: ["NA", "AC"], PF: ["PO", "PE"] };
  const debug = Object.fromEntries(Object.entries(flags).map(([key, value]) => [key, mnemonics[key][value] ?? null]));
  const binary = { a: bits(a, width), b: b === null ? null : bits(b, width), result: bits(result, width) };
  const jumps = branches(flags);
  const rows = Object.keys(flags).map((key) => "| " + key + " | " + (flags[key] ?? "—") + " | " + (debug[key] ?? "—") + " |");
  const inputs = binary.a + (binary.b === null ? "" : ", " + binary.b) + (count === null ? "" : "，计数 " + count);
  const jumpText = Object.entries(jumps).map(([name, taken]) => name + " " + (taken === null ? "未知" : taken ? "跳转" : "不跳转")).join(" · ");
  return success([
    "### " + op + " / " + width + " 位", "输入 `" + inputs + "` → `" + binary.result + "`（" + hex(result, width / 4) + "H）",
    "| 标志 | 值 | DOS DEBUG |\n|---|---|---|\n" + rows.join("\n"),
    "PF 只统计结果低 8 位的 1 的个数。", ...notes, jumpText
  ].join("\n\n"), { op, width, a, b, count, result, flags, debug, binary, jumps, notes });
}

export const archCalc = {
  name: "x86_arch_calc",
  title: "8086 地址和标志位",
  description: "计算 8086 段地址、20 位回绕、IVT、小端布局、ALU 标志与条件跳转。",
  parameters: objectSchema(["mode"], {
    mode: enumOf("address", "alu_flags"),
    segment: { type: "string", description: "段地址，支持裸十六进制；仅提供 vector 时默认为 0000H。" },
    offset: { type: "string", description: "偏移地址，支持裸十六进制；仅提供 vector 时默认为 vector × 4。" },
    segReg: enumOf("CS", "DS", "SS", "ES"), baseReg: enumOf(...Object.keys(operands)),
    vector: { ...numericInput, description: "IVT 向量，支持裸十六进制；仅提供 vector 时使用 0000:(vector × 4)。" },
    wordValue: { type: "string" }, op: enumOf(...operations), width: enumOf(8, 16), a: { type: "string" },
    b: { type: "string" }, cfIn: { type: "boolean" }, count: { type: "integer" }
  }),
  execute(args) {
    return choose(args.mode, ["address", "alu_flags"], "mode") === "address" ? address(args) : alu(args);
  }
};

export function createArchCalc() {
  return archCalc;
}
