import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { apply, Config, inject, name } from "../index.js";
import { DEFAULT_CONFIG, resolveRuntimeConfig } from "../lib/config.js";

function mount(config = {}, fiber) {
  const tools = new Map();
  const providers = [];
  apply({
    fiber,
    tools: { register(tool) { tools.set(tool.name, tool); } },
    skills: { registerProvider(factory) { providers.push(factory()); } }
  }, config);
  return { tools, providers, call: (name, args, exec) => tools.get(name).execute(args, exec) };
}

const schemaKeys = new Set("type oneOf properties required additionalProperties items enum const description title default examples".split(" "));
function checkSchema(schema) {
  if (typeof schema === "boolean") return;
  for (const key of Object.keys(schema)) assert.ok(schemaKeys.has(key), key);
  if (schema.enum) assert.ok(schema.type || schema.oneOf, "DSH enums require a type or oneOf");
  for (const child of Object.values(schema.properties ?? {})) checkSchema(child);
  for (const child of schema.oneOf ?? []) checkSchema(child);
  if (schema.items !== undefined) checkSchema(schema.items);
  if (typeof schema.additionalProperties === "object") checkSchema(schema.additionalProperties);
}

function checkNumbers(value) {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value));
    assert.ok(!Object.is(value, -0));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach(checkNumbers);
  }
}

test("registers four DSH tools with strict input and output schemas", () => {
  assert.equal(name, "x86-tutor");
  assert.deepEqual(inject, ["tools", "skills"]);
  const { tools, providers } = mount();
  assert.deepEqual([...tools.keys()], ["x86_arch_calc", "x86_syntax_diagnose", "x86_asm_verify", "x86_chip_wizard"]);
  assert.equal(providers.length, 1);
  for (const tool of tools.values()) {
    checkSchema(tool.parameters);
    checkSchema(tool.output.schema);
    checkNumbers(tool.parameters);
    checkNumbers(tool.output.schema);
    assert.equal(tool.parameters.additionalProperties, false);
    assert.equal(tool.isConcurrencySafe(), true);
    assert.equal(tool.presentCall({}).card, "generic");
    assert.deepEqual(tool.output.render({}, { summaryMarkdown: "result" }), [{ type: "text", text: "result" }]);
  }
});

test("runtime config unwraps volatile getters, validates types, clamps timeout and detaches", () => {
  assert.deepEqual(resolveRuntimeConfig(null), DEFAULT_CONFIG);
  assert.deepEqual(resolveRuntimeConfig({
    strictToolFirst: 1, defaultFlavor: "gas", enableAsmSandbox: "false", preferredToolchain: 1,
    sandboxTimeoutMs: NaN, defaultPortStep: 3, socraticQuizMode: 0, diagramStyle: "svg"
  }), DEFAULT_CONFIG);
  const stride = { value: 2, get() { return this.value; } };
  const current = resolveRuntimeConfig({ defaultPortStep: stride, sandboxTimeoutMs: { get: () => 1 } });
  stride.value = 4;
  assert.equal(current.defaultPortStep, 2);
  assert.equal(current.sandboxTimeoutMs, 2000);
  assert.equal(resolveRuntimeConfig({ defaultPortStep: stride, sandboxTimeoutMs: 90000 }).sandboxTimeoutMs, 60000);
  assert.equal(resolveRuntimeConfig({ sandboxTimeoutMs: "3000" }).sandboxTimeoutMs, 15000);
});

test("Schemastery validates all eight volatile fields when the package resolves", (t) => {
  if (!Config) return t.skip("standalone checkout has no Schemastery dependency installed");
  assert.deepEqual(resolveRuntimeConfig(Config({})), DEFAULT_CONFIG);
  assert.deepEqual(Object.keys(Config.dict), Object.keys(DEFAULT_CONFIG));
  for (const field of Object.values(Config.dict)) {
    assert.equal(field.meta.volatile, true);
    assert.match(field.meta.description, /【重要度：[高中]/);
  }
  assert.equal(resolveRuntimeConfig(Config({ defaultFlavor: "nasm", defaultPortStep: 4 })).defaultPortStep, 4);
  assert.throws(() => Config({ defaultFlavor: "gas" }));
  assert.throws(() => Config({ defaultPortStep: 3 }));
});

test("apply reads current fiber config on every tool call and skill load", async () => {
  const state = { enableAsmSandbox: false, socraticQuizMode: true, diagramStyle: "ascii", defaultFlavor: "nasm", defaultPortStep: 2 };
  const fiber = { config: Object.fromEntries(Object.keys(state).map((key) => [key, { get: () => state[key] }])) };
  const { providers, call } = mount({ defaultFlavor: "masm" }, fiber);
  const [provider] = providers;
  const [candidate] = await provider.list();
  assert.equal(candidate.name, "x86-micro-tutor");
  assert.ok(candidate.description.length <= 420);
  const skill = await provider.get();
  assert.match(skill.content, /^# /);
  assert.match(skill.content, /socraticQuizMode: true/);
  assert.match(skill.content, /one targeted sub-question/);
  assert.match(skill.content, /pure ASCII/);
  assert.match(skill.content, /Preferred Assembly Dialect.*nasm/);
  assert.deepEqual((await call("x86_asm_verify", {})).data, { disabled: true, compiled: false });
  assert.equal((await call("x86_syntax_diagnose", { code: "mov ax,bx" })).data.flavor, "nasm");
  const chip = { chip: "8255A", action: "encode", basePort: "0200H" };
  assert.equal((await call("x86_chip_wizard", chip)).data.ports.control, 0x206);
  assert.equal((await call("x86_chip_wizard", { ...chip, portStep: 1 })).data.ports.control, 0x203);
  state.enableAsmSandbox = true;
  state.defaultFlavor = "masm";
  state.defaultPortStep = 4;
  state.socraticQuizMode = false;
  state.diagramStyle = "off";
  assert.equal((await call("x86_syntax_diagnose", { code: "mov ax,bx", flavor: "auto" })).data.flavor, "masm");
  assert.equal((await call("x86_chip_wizard", chip)).data.ports.control, 0x20C);
  const updated = await provider.get();
  assert.match(updated.content, /socraticQuizMode: false/);
  assert.match(updated.content, /plain Markdown tables/);
  assert.equal((await call("x86_asm_verify", { code: '%include "example.inc"' })).ok, false);
  fiber.config = { strictToolFirst: false, diagramStyle: "mermaid" };
  assert.match((await provider.get()).content, /strictToolFirst: false/);
  assert.match((await provider.get()).content, /Always use Mermaid/);
  const fallback = mount({ defaultPortStep: 2 });
  assert.equal((await fallback.call("x86_chip_wizard", chip)).data.ports.control, 0x206);
});

test("architecture checks address wrap, BP segment, vector and little-endian boundaries", async () => {
  const { call } = mount();
  const address = (args) => call("x86_arch_calc", { mode: "address", ...args });
  const wrapped = (await address({ segment: "FFFFH", offset: "0010H", baseReg: "BP", segReg: "DS", vector: "08H" })).data;
  assert.equal(wrapped.rawPA, 0x100000);
  assert.equal(wrapped.pa20, 0);
  assert.equal(wrapped.a20Wraparound, true);
  assert.deepEqual(wrapped.defaultSegmentCheck, { expected: "SS", valid: false, stringDestination: false });
  assert.deepEqual(wrapped.ivt, { vector: 8, ivtBase: 32, ipAddr: 32, csAddr: 34, bytes: ["IP_L", "IP_H", "CS_L", "CS_H"] });
  const endian = (await address({ segment: "0FFFFH", offset: "000FH", wordValue: "12345678H" })).data;
  assert.deepEqual(endian.littleEndian, [
    { address: 0xFFFFF, byte: 0x78 }, { address: 0, byte: 0x56 }, { address: 1, byte: 0x34 }, { address: 2, byte: 0x12 }
  ]);
  assert.equal((await address({ segment: "-0", offset: "03FCH" })).data.ivt.vector, 255);
  assert.equal((await address({ segment: "0", offset: "0b" })).data.pa20, 0);
  assert.equal((await address({ segment: "10000H", offset: "0" })).ok, false);
  checkNumbers({ wrapped, endian });
});

test("ALU tracks signed overflow, borrow, carry preservation, parity and shifts", async () => {
  const { call } = mount();
  const alu = async (args) => {
    const result = await call("x86_arch_calc", { mode: "alu_flags", width: 8, ...args });
    assert.ok(result.ok, result.summaryMarkdown);
    checkNumbers(result.data);
    return result.data;
  };
  const add = await alu({ op: "ADD", a: "7FH", b: "01H" });
  assert.equal(add.result, 0x80);
  assert.deepEqual(add.flags, { CF: 0, OF: 1, ZF: 0, SF: 1, AF: 1, PF: 0 });
  assert.equal(add.debug.OF, "OV");
  assert.equal(add.jumps.JO, true);
  for (const [op, a] of [["INC", "7FH"], ["DEC", "80H"]]) {
    for (const cfIn of [false, true]) {
      const { flags } = await alu({ op, a, cfIn });
      assert.equal(flags.CF, Number(cfIn));
      assert.equal(flags.OF, 1);
    }
  }
  assert.equal((await alu({ op: "AND", width: 16, a: "0100H", b: "0FFFFH" })).flags.PF, 1);
  assert.equal((await alu({ op: "SBB", a: "0", b: "0", cfIn: true })).result, 255);
  assert.equal((await alu({ op: "CMP", a: "80H", b: "1" })).jumps.JL, true);
  for (const [op, result, CF, OF] of [["SHL", 2, 1, 1], ["SHR", 0x40, 1, 1], ["SAR", 0xC0, 1, 0]]) {
    const unchanged = await alu({ op, a: "81H", count: -0, cfIn: true });
    assert.equal(unchanged.result, 0x81);
    assert.deepEqual(unchanged.flags, { CF: 1, OF: null, ZF: null, SF: null, AF: null, PF: null });
    const shifted = await alu({ op, a: "81H", count: 1 });
    assert.equal(shifted.result, result);
    assert.equal(shifted.flags.CF, CF);
    assert.equal(shifted.flags.OF, OF);
  }
});

test("linter tracks dialect evidence and flags common illegal 8086 operands", async () => {
  const { call } = mount();
  const lint = (code, args) => call("x86_syntax_diagnose", { code, ...args });
  const mixed = (await lint([
    "bits 16", ".MODEL SMALL", "mov ax,[BP]", "mov ax,[ds:bp]", "out 300H,al",
    "MOV DS,1000H", "MOV [BX],[SI]", "PUSH AL", "MOV AX,[BX+BP]", "mov ax,[rax]", "out 0FFH,al", "out 10000h,al"
  ].join("\n"))).data;
  assert.equal(mixed.flavorSource, "mixed");
  assert.deepEqual(mixed.diagnostics.map(({ line, ruleId }) => [line, ruleId]), [
    [1, "NASM_DIRECTIVE"], [3, "BP_DEFAULT_SS"], [5, "PORT_REQUIRES_DX"], [6, "SEGMENT_IMMEDIATE"],
    [7, "MEMORY_TO_MEMORY"], [8, "OPERAND_WIDTH"], [9, "ILLEGAL_ADDRESS"], [10, "ILLEGAL_ADDRESS"], [12, "PORT_OUT_OF_RANGE"]
  ]);
  assert.match(mixed.suggestedCode, /MOV DX, 300H\nOUT DX, al/);
  const translated = (await lint(".DATA ; storage\nvalue db 1\n.CODE\nmov al,value\nmov bx,OFFSET value",
    { targetFlavor: "nasm" })).data;
  assert.equal(translated.flavorSource, "heuristic");
  assert.equal(translated.suggestedCode, "section .data ; storage\nvalue db 1\nsection .text\nmov al, [value]\nmov bx, value");
  const nasm = (await lint('section .data\nvalue db 1\nnote db "OFFSET END"\nmov al,value')).data;
  assert.equal(nasm.flavor, "nasm");
  assert.ok(nasm.diagnostics.some((d) => d.ruleId === "NASM_BARE_LABEL"));
  assert.equal((await lint('db "DUP (1)" ; PROC', { flavor: "masm" })).data.flavorSource, "explicit");
});

test("8255A mode and BSR encode/decode with mapped ports", async () => {
  const { call } = mount();
  const run = (args) => call("x86_chip_wizard", { chip: "8255A", ...args });
  const output = (await run({ action: "encode", basePort: "300H", portStep: 2,
    options: { groupAMode: 1, portADir: "in", groupBMode: 1 } })).data;
  assert.equal(output.words[0].value, 0xB4);
  assert.match(output.asm, /mov dx, 0306H\nout dx, al/);
  const decoded = (await run({ action: "decode", controlWord: "0B4H" })).data;
  assert.deepEqual(decoded.fields, output.fields);
  assert.deepEqual((await run({ action: "decode", controlWord: "0C0H" })).data.fields.portADir, "bidirectional");
  const bsr = (await run({ action: "encode", basePort: "-0", options: { modeType: "bsr", pcBit: "-0", set: true } })).data;
  assert.equal(bsr.words[0].value, 1);
  checkNumbers(bsr);
  assert.equal((await run({ action: "encode", basePort: "0FFFFH" })).ok, false);
});

test("PIT derives 55 ms single and cascaded counts, maximum encoding and 8254 read-back", async () => {
  const { call } = mount();
  const run = (options, chip = "8253") => call("x86_chip_wizard", { chip, action: "encode", options });
  const single = (await run({ inputFreqHz: 1e6, periodMs: 55, mode: 2 })).data;
  assert.deepEqual(single.words.map((w) => w.value), [0x34, 0xD8, 0xD6]);
  const cascade = (await run({ inputFreqHz: 2e6, periodMs: 55, mode: 2 })).data;
  assert.deepEqual(cascade.frequency.factors, [1100, 100]);
  assert.ok(Math.abs(cascade.frequency.actualPeriodMs - 55) < 1e-10);
  assert.deepEqual(cascade.words.map((w) => w.value), [0x34, 0x4C, 0x04, 0x74, 0x64, 0]);
  assert.deepEqual((await run({ inputFreqHz: 65536, outputFreqHz: 1 })).data.words.map((w) => w.value), [0x36, 0, 0]);
  assert.deepEqual((await run({ inputFreqHz: 10000, outputFreqHz: 1, bcd: true })).data.words.map((w) => w.value), [0x37, 0, 0]);
  const readBack = (await run({ channel: "read_back", counters: [0, 2], latchStatus: false }, "8254")).data;
  assert.equal(readBack.words[0].value, 0xDA);
  assert.deepEqual(readBack.fields.counters, [0, 2]);
  assert.equal((await run({ channel: "read_back", variant: "8253" })).ok, false);
  assert.equal((await run({ inputFreqHz: 1e6, periodMs: 0 })).ok, false);
  assert.equal((await run({ inputFreqHz: 2e6, periodMs: 55, cascadeChannel: 0 })).ok, false);
  checkNumbers({ single, cascade, readBack });
});

test("8259A handles ICWs, OCWs, cascade and IRQ0 ISR", async () => {
  const { call } = mount();
  const run = (options) => call("x86_chip_wizard", { chip: "8259A", action: "encode", options });
  const master = (await run({ baseVector: "60H", includeIsrTemplate: true })).data;
  assert.deepEqual(master.words.map((w) => w.value), [0x13, 0x60, 1, 0xFE]);
  assert.match(master.isr, /\[es:0180H\].*timer_isr/);
  assert.match(master.isr, /mov al, 020H[\s\S]*iret/);
  const cascade = (await run({ cascade: true, baseVector: "60H", slaveMaskOrId: 4 })).data;
  assert.deepEqual(cascade.words.map((w) => w.value), [0x11, 0x60, 4, 1, 0xFF]);
  assert.equal((await run({ cascade: true, isMaster: false, slaveMaskOrId: 2 })).data.fields.ICW3.slaveId, 2);
  assert.equal((await run({ commandType: "ocw2", operation: "specific_eoi", level: 3 })).data.words[0].value, 0x63);
  const ocw3 = (await call("x86_chip_wizard", { chip: "8259A", action: "decode", controlWord: "0BH" })).data;
  assert.equal(ocw3.fields.readRegister, "ISR");
  assert.equal((await run({ baseVector: "61H" })).ok, false);
  assert.equal((await run({ includeIsrTemplate: true, imrMask: "0FFH" })).ok, false);
  checkNumbers({ master, cascade, ocw3 });
});

test("8251A sequences reset, asynchronous framing and synchronous characters", async () => {
  const { call } = mount();
  const run = (options) => call("x86_chip_wizard", { chip: "8251A", action: "encode", options });
  const async = (await run({ modeWord: { baudFactor: 16, charBits: 8, stopBits: 1 }, commandWord: { txEnable: true, rxEnable: true } })).data;
  assert.deepEqual(async.words.map((w) => w.value), [0, 0, 0, 0x40, 0x4E, 0x05]);
  const sync = (await run({ modeWord: { baudFactor: "sync", singleSync: true, syncChars: ["16H"] }, commandWord: { huntMode: true } })).data;
  assert.deepEqual(sync.words.slice(4).map((w) => w.value), [0x8C, 0x16, 0x80]);
  const decoded = (await call("x86_chip_wizard", { chip: "8251A", action: "decode", controlWord: "04EH" })).data;
  assert.deepEqual(decoded.fields, async.fields.mode);
  assert.equal((await run({ modeWord: { baudFactor: "sync", syncChars: [] } })).ok, false);
  assert.equal((await run({ modeWord: { baudFactor: 0 } })).ok, false);
  checkNumbers({ async, sync, decoded });
});

test("sandbox rejects external source directives and reports missing native tools", async () => {
  const { call } = mount({ preferredToolchain: "native" });
  for (const code of ['%include "a.inc"', 'incbin "a.bin"', '[map all a.map]']) {
    const result = await call("x86_asm_verify", { code });
    assert.equal(result.ok, false);
    assert.match(result.summaryMarkdown, /自包含/);
  }
  const oldPath = process.env.PATH;
  process.env.PATH = "";
  try {
    const result = await call("x86_asm_verify", { code: "nop" });
    assert.equal(result.ok, false);
    assert.match(result.summaryMarkdown, /apt install nasm binutils/);
    assert.match(result.summaryMarkdown, /brew install nasm/);
    assert.match(result.summaryMarkdown, /winget install NASM.NASM/);
  } finally {
    if (oldPath === undefined) delete process.env.PATH;
    else process.env.PATH = oldPath;
  }
});

const backends = process.platform === "win32" ? ["auto", "native", "wsl"] : ["native"];
const flatCode = "bits 16\norg 100h\nmov al,80h\nout 63h,al\nhlt";
const elfCode = "global _start\nsection .text\n_start:\n mov eax,1\n xor ebx,ebx\n int 80h";
for (const backend of backends) {
  test("real NASM and disassembly via " + backend, async (t) => {
    const { call } = mount({ preferredToolchain: backend });
    const assemble = (args) => call("x86_asm_verify", args);
    const flat = await assemble({ code: flatCode, arch: "bits16" });
    if (!flat.ok && /找不到 NASM/.test(flat.summaryMarkdown)) return t.skip("NASM unavailable for " + backend);
    assert.ok(flat.data?.compiled, flat.summaryMarkdown);
    if (backend !== "auto") assert.equal(flat.data.backend, backend);
    assert.equal(flat.data.byteCount, 5);
    assert.equal(flat.data.hexDump, "0000: B0 80 E6 63 F4");
    assert.match(flat.data.disassembly, /\bmov\s+al,\s*0x80/);
    assert.match(flat.data.disassembly, /\bout\b/);
    assert.equal(flat.data.linked, false);
    const elf = await assemble({ code: elfCode, arch: "elf32" });
    assert.ok(elf.data?.compiled, elf.summaryMarkdown);
    if (elf.data.disassembly) assert.match(elf.data.disassembly, /\bint\s+0x80/);
    else assert.match(elf.data.disassemblyErrors, /objdump|反汇编工具/);
    if (elf.data.linked) {
      assert.match(elf.data.disassembly, /<_start>/);
      if (elf.data.elfHeader) assert.match(elf.data.elfHeader, /ELF32/);
    } else assert.ok(elf.data.linkErrors);
    const object = await assemble({ code: elfCode, arch: "elf32", link: false });
    assert.ok(object.data?.compiled, object.summaryMarkdown);
    assert.equal(object.data.linked, false);
    assert.equal(object.data.linkErrors, "");
    const invalid = await assemble({ code: "nop\nmov ds,1000h" });
    assert.equal(invalid.ok, true);
    assert.equal(invalid.data.compiled, false);
    assert.match(invalid.data.nasmErrors, /source\.asm:2:.*error/i);
  });
}

test("distribution tree contains only plugin source and no forbidden identifiers or artifacts", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const forbidden = [
    ["264", "45"].join(""), ["DO", "CS"].join(""), ["期中", "大作业"].join(""),
    ["Huang", "zb"].join(""), ["黄", "祖斌"].join(""), ["课程", "报告"].join(""),
    ["course-", "do", "cs"].join(""), ["dev", "logs"].join("-")
  ].map((token) => token.toLowerCase());
  const pii = /(?:[\p{Script=Han}]{2,}(?:大学|学院)(?!集)|(?:QQ\s*群|班级编号|学号)\s*[：:]?\s*\d{4,}|(?:[A-Za-z]+\s+){1,5}University\b)/iu;
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (dir === root && entry.name === ".git") continue;
      const path = join(dir, entry.name);
      assert.ok(!forbidden.some((token) => entry.name.toLowerCase().includes(token)), entry.name);
      assert.doesNotMatch(entry.name, /^(?:node_modules|coverage|__pycache__|scripts)$|\.(?:log|tmp|bak|pptx?|pdf|docx?|xlsx?)$/i);
      if (entry.isDirectory()) {
        await walk(path);
      } else {
        assert.ok(entry.isFile(), entry.name);
        assert.match(entry.name, /^(?:\.gitignore|LICENSE)$|\.(?:md|js|json|svg|yml)$/);
        const content = await readFile(path, "utf8");
        assert.ok(!forbidden.some((token) => content.toLowerCase().includes(token)), entry.name);
        assert.doesNotMatch(content, pii, entry.name);
      }
    }
  }
  await walk(root);
});
