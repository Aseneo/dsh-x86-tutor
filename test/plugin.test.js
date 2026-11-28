import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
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
  if (!Config) return t.skip("standalone checkout has no host Schemastery");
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

async function mountClient(options = {}) {
  const source = await readFile(new URL("../client.js", import.meta.url), "utf8");
  const hooks = [];
  const calls = [];
  let cursor = 0;
  let changed = 0;
  let listener;
  let serve;
  let registration;
  let dictionaries;
  let client;
  let write = async () => true;
  let state = { status: "ready", writable: true, value: { ...DEFAULT_CONFIG }, ...options.snapshot };

  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) {
      if (!listener) subscribe(() => { changed++; });
      assert.equal(getServerSnapshot(), getSnapshot());
      return getSnapshot();
    },
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value) => { hooks[index] = value; }];
    },
    useRef(initial) {
      const index = cursor++;
      return hooks[index] ??= { current: initial };
    },
    useEffect() {}
  };
  const window = { __ModuleLoader__: { load({ id, factory }) {
    assert.equal(id, "dsh-x86-tutor");
    client = factory((id) => {
      assert.equal(id, "react");
      return React;
    });
  } } };
  runInNewContext(source, { window }, { filename: "client.js" });

  function update(changes) {
    state = { ...state, ...changes };
    listener?.();
  }

  const form = {
    getSnapshot: () => state,
    subscribe(callback) {
      listener = callback;
      return () => { listener = undefined; };
    },
    async set(key, value) {
      calls.push(["set", key, value]);
      const accepted = await write();
      if (accepted) update({ value: { ...state.value, [key]: value } });
      return accepted;
    }
  };
  if (options.mutate !== false) {
    form.mutate = async (ops) => {
      calls.push(["mutate", JSON.parse(JSON.stringify(ops))]);
      const accepted = await write();
      if (accepted) update({ value: { ...DEFAULT_CONFIG, ...state.base } });
      return accepted;
    };
  }
  assert.deepEqual([...client.inject], ["slots", "locale", "configForms"]);
  const ns = "settings.x86Tutor";
  client.apply({
    effect: (start) => start(),
    locale: {
      register(namespace, bundle) {
        assert.equal(namespace, ns);
        dictionaries = bundle;
        return () => {};
      },
      bind(namespace) {
        assert.equal(namespace, ns);
        return (key) => {
          assert.ok(Object.hasOwn(dictionaries.en, key), key);
          return dictionaries.en[key];
        };
      }
    },
    slots: {
      inject(name, register) {
        assert.equal(name, "settings.section");
        return register();
      },
      register(options, component) {
        registration = { options, component };
        return () => { registration = undefined; };
      }
    },
    configForms: {
      get(id) {
        assert.equal(id, "x86-tutor");
        return form;
      },
      whileServed(ids, register) {
        assert.deepEqual([...ids], ["x86-tutor"]);
        serve = () => register(new Set(ids));
        return () => {};
      }
    }
  });

  function render() {
    const { options, component } = registration;
    const t = (key) => {
      assert.ok(Object.hasOwn(dictionaries.en, key), key);
      return dictionaries.en[key];
    };
    cursor = 0;
    return component({ ...options.inject(), t });
  }
  return {
    calls, dictionaries, form, render, serve, update,
    get registration() { return registration; },
    get changes() { return changed; },
    setWrite(callback) { write = callback; }
  };
}

function* elements(tree) {
  if (!tree || typeof tree !== "object") return;
  yield tree;
  for (const child of tree.children) yield* elements(child);
}

function findElement(tree, predicate) {
  const element = [...elements(tree)].find(predicate);
  assert.ok(element, "expected settings element");
  return element;
}

function findButton(tree, label) {
  return findElement(tree, (element) => element.type === "button" && element.children[0] === label);
}

test("client locale keys match and the settings section tracks the served entry", async () => {
  const client = await mountClient();
  const { zh, en } = client.dictionaries;
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  assert.ok(Object.values(zh).every(Boolean));
  assert.ok(Object.values(en).every(Boolean));
  assert.equal(zh.navTitle, "x86 微机助教");
  assert.equal(en.navTitle, "x86 Tutor");
  assert.equal(client.registration, undefined);
  const dispose = client.serve();
  const { options } = client.registration;
  assert.equal(options.id, "x86-tutor");
  assert.equal(options.name, "settings.section");
  assert.equal(options.order, 42);
  assert.equal(options.locale, "settings.x86Tutor");
  assert.equal(options.label(), "x86 Tutor");
  assert.equal(options.inject().form, client.form);
  dispose();
  assert.equal(client.registration, undefined);
});

test("client renders and writes all eight settings and clears overrides in one mutation", async () => {
  const client = await mountClient();
  client.serve();
  let tree = client.render();
  assert.equal([...elements(tree)].filter((element) => element.type === "section").length, 3);
  const { en } = client.dictionaries;
  const pillCount = (label) => [...elements(tree)].filter((element) => element.children[0] === label).length;
  assert.equal(pillCount(en.high), 3);
  assert.equal(pillCount(en.medium), 5);
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    const field = findElement(tree, (element) => element.props?.id === `x86-tutor-${key}`);
    assert.equal(field.children[0], en[key]);
    findElement(tree, (element) => element.children[0] === en[`${key}Hint`]);
  }
  const changes = {
    strictToolFirst: false, defaultFlavor: "nasm", enableAsmSandbox: false, preferredToolchain: "wsl",
    sandboxTimeoutMs: 30000, defaultPortStep: 4, socraticQuizMode: true, diagramStyle: "ascii"
  };
  for (const [key, value] of Object.entries(changes)) {
    if (typeof value === "boolean") {
      const control = findElement(tree, (element) =>
        element.props?.role === "switch" && element.props["aria-label"] === en[key]);
      assert.equal(control.props["aria-checked"], !value);
      await control.props.onClick();
    } else {
      const group = findElement(tree, (element) =>
        element.props?.role === "group" && element.props["aria-labelledby"] === `x86-tutor-${key}`);
      await findButton(group, en[value] ?? String(value)).props.onClick();
    }
    assert.deepEqual(client.calls.at(-1), ["set", key, value]);
    tree = client.render();
  }
  const summary = findElement(tree, (element) => element.type === "dl");
  assert.deepEqual(summary.children.map((row) => row.children[1].children[0]),
    [en.off, en.nasm, en.off, en.ascii, en.on]);
  assert.equal(client.changes, 8);
  await findButton(tree, en.reset).props.onClick();
  assert.deepEqual(client.calls.at(-1), ["mutate",
    Object.keys(DEFAULT_CONFIG).map((key) => ({ op: "unset", path: [key] }))]);
  assert.deepEqual(client.form.getSnapshot().value, DEFAULT_CONFIG);
});

test("client clamps timeout edits and reports loading, unavailable, pending and write failures", async () => {
  const client = await mountClient({ snapshot: { status: "loading", writable: false } });
  client.serve();
  const { en } = client.dictionaries;
  const status = (tree) => findElement(tree, (element) => element.props?.role === "status").children[0];
  const input = (tree) => findElement(tree, (element) => element.type === "input");
  assert.equal(status(client.render()), en.loading);
  client.update({ status: "unavailable" });
  assert.equal(status(client.render()), en.unavailable);
  client.update({ status: "ready" });
  let tree = client.render();
  assert.equal(status(tree), en.readonly);
  assert.ok([...elements(tree)].filter(({ type }) => type === "input" || type === "button")
    .every(({ props }) => props.disabled));
  await findButton(tree, en.reset).props.onClick();
  assert.equal(client.calls.length, 0);

  client.update({ writable: true });
  const edit = (value) => input(client.render()).props.onChange({ target: { value } });
  edit("");
  await input(client.render()).props.onBlur({});
  assert.equal(status(client.render()), en.invalidTimeout);
  assert.equal(client.calls.length, 0);

  edit("1000");
  let accept;
  client.setWrite(() => new Promise((resolve) => { accept = resolve; }));
  const save = findButton(client.render(), en.save).props.onClick();
  tree = client.render();
  assert.equal(status(tree), en.saving);
  assert.ok(input(tree).props.disabled);
  await findButton(tree, en.reset).props.onClick();
  assert.deepEqual(client.calls, [["set", "sandboxTimeoutMs", 2000]]);
  accept(true);
  await save;
  assert.equal(status(client.render()), en.saved);
  assert.equal(input(client.render()).props.value, "2000");

  edit("67000");
  client.setWrite(async () => false);
  await input(client.render()).props.onBlur({});
  assert.equal(status(client.render()), en.error);
  assert.equal(input(client.render()).props.value, "67000");
  client.setWrite(async () => true);
  await input(client.render()).props.onBlur({});
  assert.deepEqual(client.calls.at(-1), ["set", "sandboxTimeoutMs", 60000]);
  assert.equal(input(client.render()).props.value, "60000");
});

test("client resets through set when mutate is unavailable", async () => {
  const base = { strictToolFirst: false, sandboxTimeoutMs: 8000 };
  const client = await mountClient({ mutate: false, snapshot: { base } });
  client.serve();
  await findButton(client.render(), client.dictionaries.en.reset).props.onClick();
  const expected = { ...DEFAULT_CONFIG, ...base };
  assert.deepEqual(client.calls, Object.entries(expected).map(([key, value]) => ["set", key, value]));
  assert.deepEqual(client.form.getSnapshot().value, expected);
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

test("address inputs default to hex and explicit IVT vectors fill omitted coordinates", async () => {
  const { call } = mount();
  const address = async (args) => {
    const result = await call("x86_arch_calc", { mode: "address", ...args });
    assert.ok(result.ok, result.summaryMarkdown);
    return result.data;
  };
  assert.equal((await address({ segment: "FFFF", offset: "0010" })).pa20, 0);
  for (const [wordValue, bytes] of [
    ["0FFFF", [0xFF, 0xFF]], ["0FFFFH", [0xFF, 0xFF]], ["0xFFFF", [0xFF, 0xFF]],
    ["12345678", [0x78, 0x56, 0x34, 0x12]], ["00001234", [0x34, 0x12, 0, 0]],
    ["0x00001234", [0x34, 0x12, 0, 0]], ["00001234H", [0x34, 0x12, 0, 0]],
    ["0b1010", [10, 0]], ["1010b", [10, 0]], ["000010d", [10, 0]]
  ]) {
    const { littleEndian } = await address({ segment: "0", offset: "0", wordValue });
    assert.deepEqual(littleEndian.map(({ byte }) => byte), bytes, wordValue);
  }
  for (const [vector, pa20] of [["60", 0x180], ["0x08", 0x20], ["0", 0]]) {
    const data = await address({ vector });
    assert.equal(data.segment, 0);
    assert.equal(data.offset, pa20);
    assert.equal(data.pa20, pa20);
    assert.equal(data.ivt.vector, pa20 / 4);
  }
  assert.equal((await address({ vector: "08", segment: "1000" })).pa20, 0x10000);
  const explicitOffset = await address({ vector: "08", offset: "40" });
  assert.equal(explicitOffset.pa20, 0x40);
  assert.equal(explicitOffset.ivt.ivtBase, 0x20);
  for (const [args, label] of [[{ offset: "0" }, "segment"], [{ segment: "0" }, "offset"], [{ vector: "100" }, "vector"]]) {
    const result = await call("x86_arch_calc", { mode: "address", ...args });
    assert.equal(result.ok, false);
    assert.match(result.summaryMarkdown, new RegExp(label));
  }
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

test("ALU accepts bare hex while keeping unmarked digits decimal", async () => {
  const { call } = mount();
  for (const [a, b, expected] of [["7F", "01", 0x80], ["10", "5", 15], ["0b", "0", 0], ["2B", "1010b", 0x35]]) {
    const result = await call("x86_arch_calc", { mode: "alu_flags", op: "ADD", width: 8, a, b });
    assert.ok(result.ok, result.summaryMarkdown);
    assert.equal(result.data.result, expected);
  }
  const shift = await call("x86_arch_calc", { mode: "alu_flags", op: "SHL", width: 16, a: "1", count: "10" });
  assert.ok(shift.ok, shift.summaryMarkdown);
  assert.equal(shift.data.count, 10);
  assert.equal(shift.data.result, 0x400);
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

test("mixed assembly follows an explicit target and the NASM rewrite is idempotent", async () => {
  const { call } = mount();
  const lint = (code, targetFlavor) => call("x86_syntax_diagnose", { code, flavor: "auto", targetFlavor });
  const code = [
    "bits 16", ".MODEL SMALL", "value db 1", "MOV AX,[BP]", "MOV DS, 1000H",
    "MOV [BX], [SI]", "PUSH AL", "MOV BX, OFFSET value", "OUT 206H, AL"
  ].join("\n");
  const first = await lint(code, "nasm");
  assert.ok(first.ok, first.summaryMarkdown);
  const { flavor, flavorSource, diagnostics, suggestedCode } = first.data;
  assert.equal(flavor, "nasm");
  assert.equal(flavorSource, "mixed");
  assert.deepEqual(diagnostics.map(({ line, ruleId }) => [line, ruleId]), [
    [2, "MASM_DIRECTIVE"], [4, "BP_DEFAULT_SS"], [5, "SEGMENT_IMMEDIATE"], [6, "MEMORY_TO_MEMORY"],
    [7, "OPERAND_WIDTH"], [8, "NASM_OFFSET"], [9, "PORT_REQUIRES_DX"]
  ]);
  assert.equal(diagnostics[0].severity, "error");
  assert.match(diagnostics.at(-1).message, /8 位（00H–FFH）.*截断高字节/);
  assert.match(suggestedCode, /^; \[removed MASM directive\] \.MODEL SMALL$/m);
  assert.match(suggestedCode, /^MOV BX, value$/m);
  const second = await lint(suggestedCode, "nasm");
  assert.ok(second.ok, second.summaryMarkdown);
  assert.equal(second.data.flavor, "nasm");
  assert.equal(second.data.suggestedCode ?? suggestedCode, suggestedCode);
  for (const target of ["masm", "keep"]) {
    const { data } = await lint(code, target);
    assert.equal(data.flavor, "masm");
    assert.ok(data.diagnostics.some(({ line, ruleId }) => line === 1 && ruleId === "NASM_DIRECTIVE"));
  }
  const model = (await lint("  .MODEL SMALL ; layout", "nasm")).data;
  assert.equal(model.suggestedCode, "  ; [removed MASM directive] .MODEL SMALL ; layout");
  assert.deepEqual(model.diagnostics.map(({ severity, ruleId }) => [severity, ruleId]), [["error", "MASM_DIRECTIVE"]]);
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

test("chip wizard validates action inputs and treats bare port and byte strings as hex", async () => {
  const { call } = mount();
  const run = (args) => call("x86_chip_wizard", args);
  const encode = await run({ chip: "8253", action: "encode", controlWord: "0x34" });
  assert.equal(encode.ok, false);
  assert.match(encode.summaryMarkdown, /使用 options.*action 设为 decode/);
  const missing = await run({ chip: "8253", action: "decode" });
  assert.equal(missing.ok, false);
  assert.match(missing.summaryMarkdown, /decode.*必须提供 controlWord/);
  const ppi = await run({ chip: "8255A", action: "decode", basePort: "0200", portStep: 2, controlWord: "80" });
  assert.ok(ppi.ok, ppi.summaryMarkdown);
  assert.equal(ppi.data.ports.portA, 0x0200);
  assert.equal(ppi.data.ports.control, 0x0206);
  assert.equal(ppi.data.words[0].value, 0x80);
  assert.equal(ppi.data.fields.modeType, "mode_set");
  const timer = await run({ chip: "8253", action: "decode", controlWord: "34" });
  assert.ok(timer.ok, timer.summaryMarkdown);
  assert.equal(timer.data.words[0].value, 0x34);
  assert.equal(timer.data.fields.mode, 2);
  const usart = await run({ chip: "8251A", action: "encode",
    options: { modeWord: { baudFactor: "sync", singleSync: true, syncChars: ["16"] } } });
  assert.ok(usart.ok, usart.summaryMarkdown);
  assert.equal(usart.data.words.find(({ name }) => name === "SYN1").value, 0x16);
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

test("8259A automatic decoding also explains the data port", async () => {
  const { call } = mount();
  const decode = async (controlWord, options) => {
    const result = await call("x86_chip_wizard", { chip: "8259A", action: "decode", controlWord, options });
    assert.ok(result.ok, result.summaryMarkdown);
    return result;
  };
  const mask = await decode("FE");
  assert.equal(mask.data.words[0].name, "ICW1");
  assert.equal(mask.data.words[0].port, mask.data.ports.command);
  assert.equal(mask.data.fields, mask.data.words[0].fields);
  assert.deepEqual(mask.data.dataPortInterpretations.OCW1, { imrMask: 0xFE, enabledIR: [0] });
  assert.deepEqual(mask.data.dataPortInterpretations.ICW2, { baseVector: 0xF8 });
  assert.match(mask.summaryMarkdown, /A0=1 数据口.*OCW1.*IR0.*ICW4.*aeoi.*buffered.*ICW2.*baseVector.*options\.commandType/);
  const mode = await decode("01");
  assert.equal(mode.data.words[0].name, "OCW2");
  assert.equal(mode.data.dataPortInterpretations.ICW4.uPM, "8086");
  const legacy = await decode("FE", { uPM: "8080" });
  assert.deepEqual(legacy.data.dataPortInterpretations.ICW2, { uPM: "8080", addressHighByte: 0xFE });
  const explicit = await decode("FE", { commandType: "ocw1" });
  assert.equal(explicit.data.words[0].port, explicit.data.ports.data);
  assert.deepEqual(explicit.data.fields, { imrMask: 0xFE, enabledIR: [0] });
  assert.equal(explicit.data.dataPortInterpretations, undefined);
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
  const rootEntries = await readdir(root);
  for (const file of ["client.js", "README.md", "README.en.md", "test"]) {
    assert.ok(rootEntries.includes(file), file);
  }
  const readmes = [
    ["README.md", "**简体中文** | [English](./README.en.md)", "设置 → x86 微机助教"],
    ["README.en.md", "[简体中文](./README.md) | **English**", "Settings → x86 Tutor"]
  ];
  for (const [file, languageLinks, settingsPath] of readmes) {
    const content = await readFile(join(root, file), "utf8");
    assert.equal(content.split(/\r?\n/)[1], languageLinks);
    assert.ok(content.includes(settingsPath), file);
  }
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
      assert.doesNotMatch(entry.name, /^(?:node_modules|coverage|__pycache__|scripts)$|\.(?:log|tgz|tmp|bak|pptx?|pdf|docx?|xlsx?)$/i);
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
