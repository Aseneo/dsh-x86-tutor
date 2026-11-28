import { bits, byte, choose, enumOf, number, objectSchema, success } from "../utils/parse.js";
import { resolveRuntimeConfig } from "../config.js";

const chips = ["8255A", "8253", "8259A", "8251A", "8254"];
const defaults = ["60H", "40H", "20H", "300H"];
const io = (value, port) => [
  "mov al, " + byte(value),
  ...(port <= 255 ? ["out " + byte(port) + ", al"] : ["mov dx, " + byte(port), "out dx, al"])
];
const asByte = (value, label) => number(value, 0, 255, label, { defaultHex: true });
const bit = (value, i) => Boolean((value >> i) & 1);
const direction = (value) => value ? "in" : "out";
const flag = (value, label, fallback = false) => {
  const chosen = value === undefined ? fallback : value;
  if (typeof chosen !== "boolean") throw new Error(label + " 需要布尔值");
  return Number(chosen);
};
const optionsObject = (options) => {
  if (options === undefined) return {};
  if (typeof options !== "object" || options === null || Array.isArray(options)) throw new Error("options 需要对象");
  return options;
};
const word = (name, value, port, fields) => ({ name, value, port, fields });

function ppi(o, control, ports) {
  const modeType = control === null ? choose(o.modeType ?? "mode_set", ["mode_set", "bsr"], "modeType")
    : bit(control, 7) ? "mode_set" : "bsr";
  const notes = [];
  let fields;
  let value = control;
  if (modeType === "bsr") {
    if (value === null) value = number(o.pcBit, 0, 7, "pcBit") << 1 | flag(o.set, "set");
    fields = { modeType, pcBit: (value >> 1) & 7, set: bit(value, 0) };
    notes.push("BSR 只选择一个 PC 位，保持 I/O 模式设置。若该位接管为握手中的 INTE，BSR 操作改变相应中断允许锁存器。");
    notes.push("PC4 对应 A 组输入 INTE，PC6 对应 A 组输出 INTE，PC2 对应 B 组 INTE。结合当前模式与方向判断。");
  } else {
    if (value === null) {
      const groupA = number(o.groupAMode ?? 0, 0, 2, "groupAMode");
      const groupB = number(o.groupBMode ?? 0, 0, 1, "groupBMode");
      const input = (key) => Number(choose(o[key] ?? "out", ["in", "out"], key) === "in");
      value = 0x80 | groupA << 5 | (groupA === 2 ? 0 : input("portADir")) << 4 |
        input("portCUpperDir") << 3 | groupB << 2 | input("portBDir") << 1 | input("portCLowerDir");
    }
    const groupAMode = Math.min(2, value >> 5 & 3);
    const groupBMode = value >> 2 & 1;
    fields = {
      modeType, groupAMode, portADir: groupAMode === 2 ? "bidirectional" : direction(bit(value, 4)),
      portCUpperDir: direction(bit(value, 3)), groupBMode,
      portBDir: direction(bit(value, 1)), portCLowerDir: direction(bit(value, 0))
    };
    if (groupAMode === 2) notes.push("D6D5=1x，A 口双向，D4 不影响 A 口，PC3–PC7 用于握手。");
    if (groupAMode || groupBMode) notes.push("C 口方向字段只适用于仍作为通用 I/O 的引脚，握手信号由工作模式决定。");
  }
  return { words: [word("8255A " + modeType, value, ports.control, fields)], fields, notes };
}

const rwModes = ["latch", "lsb", "msb", "lsb_msb"];
const timerControl = (channel, rw, mode, bcd) => channel << 6 | rwModes.indexOf(rw) << 4 | mode << 1 | Number(bcd);

function cascadeFactors(n, min, max) {
  const root = Math.floor(Math.sqrt(n));
  const round = 10 ** Math.floor(Math.log10(root));
  if (round >= min && n % round === 0 && n / round <= max) return [n / round, round];
  for (let b = Math.min(max, root); b >= Math.max(min, Math.ceil(n / max)); b--) {
    if (n % b === 0) return [n / b, b];
  }
  throw new Error("目标分频数 " + n + " 无法精确分解为两个计数通道的乘积。");
}

function divider(o, bcd, mode, rw) {
  if (o.inputFreqHz === undefined && o.outputFreqHz === undefined && o.periodMs === undefined) return null;
  if (o.outputFreqHz !== undefined && o.periodMs !== undefined) throw new Error("outputFreqHz 和 periodMs 二选一");
  const inputFreqHz = o.inputFreqHz;
  const outputFreqHz = o.outputFreqHz ?? (typeof o.periodMs === "number" ? 1000 / o.periodMs : null);
  if (![inputFreqHz, outputFreqHz].every((n) => Number.isFinite(n) && n > 0)) throw new Error("请输入正数频率与目标频率或周期");
  const N = Math.round(inputFreqHz / outputFreqHz);
  if (![2, 3].includes(mode) || rw === "latch") throw new Error("连续硬件分频使用 Mode 2/3 和写入计数的 RW 模式");
  const maxSingle = bcd ? 10000 : 65536;
  const singleCapacity = rw === "lsb_msb" ? maxSingle : bcd ? (rw === "lsb" ? 99 : 9900) : rw === "lsb" ? 255 : 65280;
  if (!Number.isSafeInteger(N) || N < 2 || N > maxSingle ** 2) throw new Error("目标分频数超出 Mode 2/3 的单通道或双通道范围");
  const factors = N > maxSingle ? cascadeFactors(N, 2, maxSingle) : [N];
  const actualOutputFreqHz = inputFreqHz / N;
  const actualPeriodMs = 1000 / actualOutputFreqHz;
  if (!Number.isFinite(actualPeriodMs)) throw new Error("实际周期超出可表示范围");
  return { N, maxSingle, factors, inputFreqHz, outputFreqHz, actualOutputFreqHz, actualPeriodMs, singleCapacity };
}

function pit(o, control, ports) {
  const notes = [];
  const words = [];
  const rawChannel = control === null ? o.channel ?? 0 : control >> 6;
  if (rawChannel === "read_back" || rawChannel === 3) {
    if (o.variant !== undefined) choose(o.variant, ["8253", "8254"], "variant");
    const variant = o.variant ?? "8254";
    if (variant === "8253") throw new Error("8253 的 SC=11 保留，Read-back 需要 8254");
    const counters = o.counters ?? [0, 1, 2];
    if (control === null && (!Array.isArray(counters) || !counters.length)) throw new Error("counters 需要至少一个计数器编号");
    const controlWord = control ?? (0xC0 | (flag(o.latchCount, "latchCount", true) ? 0 : 0x20) |
      (flag(o.latchStatus, "latchStatus", true) ? 0 : 0x10) |
      counters.reduce((mask, ch) => mask | 1 << (number(ch, 0, 2, "counter") + 1), 0));
    const fields = {
      channel: "read_back", variant, latchCount: !bit(controlWord, 5), latchStatus: !bit(controlWord, 4),
      counters: [0, 1, 2].filter((ch) => bit(controlWord, ch + 1))
    };
    if (!fields.counters.length || (!fields.latchCount && !fields.latchStatus) || bit(controlWord, 0)) {
      throw new Error("Read-back 需要选中计数器及锁存项，D0 必须为 0");
    }
    notes.push("此控制字采用 8254 Read-back，8253 的 SC=11 保留。CNT/STATUS 为低有效，计数器选择位为高有效。");
    return { words: [word("8254 Read-back", controlWord, ports.control, fields)], fields, notes };
  }
  const channel = number(rawChannel, 0, 2, "channel");
  const rwMode = control === null ? choose(o.rwMode ?? "lsb_msb", rwModes, "rwMode") : rwModes[control >> 4 & 3];
  const modeBits = control === null ? number(o.mode ?? 3, 0, 5, "mode") : control >> 1 & 7;
  const mode = modeBits >= 6 ? modeBits - 4 : modeBits;
  const bcd = control === null ? Boolean(flag(o.bcd, "bcd")) : bit(control, 0);
  if (o.variant !== undefined) choose(o.variant, ["8253", "8254"], "variant");
  const fields = { channel, rwMode, mode: rwMode === "latch" ? null : mode, bcd: rwMode === "latch" ? null : bcd };
  if (rwMode === "latch") notes.push("锁存当前计数后按之前配置的字节顺序读取。锁存字的低四位不改变工作模式。");
  if (modeBits >= 6 && rwMode !== "latch") notes.push("模式位 110/111 分别是 Mode 2/3 的别名。");
  const frequency = divider(o, bcd, mode, rwMode);
  if (!frequency) {
    words.push(word("计数器控制字", control ?? timerControl(channel, rwMode, rwMode === "latch" ? 0 : mode, bcd), ports.control, fields));
    return { words, fields, notes };
  }
  const { factors, maxSingle } = frequency;
  const cascaded = factors.length === 2;
  const second = cascaded ? number(o.cascadeChannel ?? (channel + 1) % 3, 0, 2, "cascadeChannel") : null;
  if (second === channel) throw new Error("级联需要两个不同的通道");
  const toCounter = (n) => n === maxSingle ? 0 : bcd ? Number.parseInt(String(n), 16) : n;
  for (const [i, n] of factors.entries()) {
    const ch = i ? second : channel;
    const rw = cascaded ? "lsb_msb" : rwMode;
    if (rw === "lsb" && n > frequency.singleCapacity && n !== maxSingle ||
        rw === "msb" && (n > frequency.singleCapacity && n !== maxSingle || toCounter(n) & 255)) {
      throw new Error("该分频数无法只用所选的一个计数字节写入，请选择 lsb_msb");
    }
    const counter = toCounter(n);
    words.push(word("Ch" + ch + " 控制字", i || cascaded || control === null ? timerControl(ch, rw, mode, bcd) : control, ports.control,
      { channel: ch, rwMode: rw, mode, bcd }));
    if (rw !== "msb") words.push(word("Ch" + ch + " LSB", counter & 255, ports["ch" + ch], { count: n }));
    if (rw !== "lsb") words.push(word("Ch" + ch + " MSB", counter >> 8, ports["ch" + ch], { count: n }));
  }
  if (cascaded) notes.push("将 OUT" + channel + " 接 CLK" + second + "，两级 GATE 置高。分频数 " + factors.join(" × ") + " = " + frequency.N + "。");
  notes.push("实际频率约 " + frequency.actualOutputFreqHz.toPrecision(8) + " Hz，周期约 " + frequency.actualPeriodMs.toPrecision(8) + " ms。最大计数的编码为 0000H。");
  return { words, fields, notes, frequency };
}

const picTypes = ["init", "icw1", "icw2", "icw3", "icw4", "ocw1", "ocw2", "ocw3"];
const ocw2Actions = ["clear_rotate_aeoi", "non_specific_eoi", "nop", "specific_eoi", "set_rotate_aeoi", "rotate_non_specific_eoi", "set_priority", "rotate_specific_eoi"];

function picDecode(type, v, master, uPM) {
  switch (type) {
    case "icw1": return { trigger: bit(v, 3) ? "level" : "edge", cascade: !bit(v, 1), needIcw4: bit(v, 0), callInterval: bit(v, 2) ? 4 : 8, addressLowBits: v & 0xE0 };
    case "icw2": return uPM === "8086" ? { baseVector: v & 0xF8 } : { uPM, addressHighByte: v };
    case "icw3": return master ? { isMaster: true, slaveMask: v, slaveLines: Array.from({ length: 8 }, (_, i) => i).filter((i) => bit(v, i)) }
      : { isMaster: false, slaveId: v & 7 };
    case "icw4": return { sfnm: bit(v, 4), buffered: !bit(v, 3) ? "none" : bit(v, 2) ? "master" : "slave", aeoi: bit(v, 1), uPM: bit(v, 0) ? "8086" : "8080" };
    case "ocw1": return { imrMask: v, enabledIR: Array.from({ length: 8 }, (_, i) => i).filter((i) => !bit(v, i)) };
    case "ocw2": return { operation: ocw2Actions[v >> 5], rotate: bit(v, 7), specific: bit(v, 6), eoi: bit(v, 5), level: [3, 6, 7].includes(v >> 5) ? v & 7 : null };
    case "ocw3": return { specialMask: bit(v, 6) ? bit(v, 5) : null, poll: bit(v, 2), readRegister: bit(v, 1) ? bit(v, 0) ? "ISR" : "IRR" : null };
  }
}

function picEncode(type, o, master, uPM) {
  switch (type) {
    case "icw1": {
      const trigger = choose(o.trigger ?? "edge", ["edge", "level"], "trigger");
      const interval = choose(o.callInterval ?? 8, [4, 8], "callInterval");
      const low = uPM === "8080" ? asByte(o.addressLowBits ?? 0, "addressLowBits") : 0;
      if (low & 0x1F) throw new Error("addressLowBits 只使用 D7..D5");
      return 0x10 | low | Number(trigger === "level") << 3 | Number(uPM === "8080" && interval === 4) << 2 |
        (1 - flag(o.cascade, "cascade")) << 1 | flag(o.needIcw4, "needIcw4", true);
    }
    case "icw2": {
      if (uPM === "8080") return asByte(o.addressHighByte ?? o.baseVector ?? 8, "addressHighByte");
      const vector = asByte(o.baseVector ?? 8, "baseVector");
      if (vector & 7) throw new Error("8259A 8086 向量基址的低三位必须为 000");
      return vector;
    }
    case "icw3": return number(o.slaveMaskOrId ?? 0, 0, master ? 255 : 7, "slaveMaskOrId");
    case "icw4": {
      const buffered = choose(o.buffered ?? "none", ["none", "slave", "master"], "buffered");
      return flag(o.sfnm, "sfnm") << 4 | (buffered === "master" ? 12 : buffered === "slave" ? 8 : 0) |
        flag(o.aeoi, "aeoi") << 1 | Number(uPM === "8086");
    }
    case "ocw1": return asByte(o.imrMask ?? (o.includeIsrTemplate ? 0xFE : 0xFF), "imrMask");
    case "ocw2": {
      const operation = o.operation ?? o.ocw2Action;
      const code = operation === undefined
        ? flag(o.rotate, "rotate") << 2 | flag(o.specific, "specific") << 1 | flag(o.eoi, "eoi", true)
        : ocw2Actions.indexOf(choose(operation, ocw2Actions, "operation"));
      const level = number(o.level ?? 0, 0, 7, "level");
      return code << 5 | ([3, 6, 7].includes(code) ? level : 0);
    }
    case "ocw3": {
      const register = choose(o.readRegister ?? "none", ["none", "IRR", "ISR"], "readRegister");
      const specialMask = o.specialMask === undefined ? 0 : 0x40 | flag(o.specialMask, "specialMask") << 5;
      return 8 | specialMask | flag(o.poll, "poll") << 2 | (register === "none" ? 0 : register === "IRR" ? 2 : 3);
    }
  }
}

function isrTemplate(vector, commandPort, aoei, init) {
  const end = aoei ? ["; AEOI 已在应答周期清除 ISR 位"] : io(0x20, commandPort);
  return [
    "; NASM bits 16，独立实验板/模拟器。调用前设置 SS:SP。",
    "install_timer_irq0:", "    cli", "    push ax", "    push dx", "    push es", "    xor ax, ax", "    mov es, ax",
    "    mov word [es:" + byte(vector * 4) + "], timer_isr",
    "    mov ax, cs", "    mov [es:" + byte(vector * 4 + 2) + "], ax",
    ...init.map((line) => "    " + line),
    "    pop es", "    pop dx", "    pop ax", "    sti", "    ret", "",
    "timer_isr:", "    push ax", "    push dx", "    inc byte [cs:timer_ticks]",
    ...end.map((line) => "    " + line),
    "    pop dx", "    pop ax", "    iret", "timer_ticks: db 0"
  ].join("\n");
}

function pic(o, control, ports) {
  const requested = o.commandType ?? (control === null ? "init" : null);
  const auto = control === null ? null : bit(control, 4) ? "icw1" : bit(control, 3) ? "ocw3" : "ocw2";
  const type = choose(requested ?? auto, picTypes, "commandType");
  const master = Boolean(flag(o.isMaster, "isMaster", true));
  const uPM = choose(o.uPM ?? "8086", ["8086", "8080"], "uPM");
  const notes = ["A0=0 为命令口，A0=1 为数据口。初始化与运行控制的解释依赖写入顺序。"];
  if (control !== null && type === "init") throw new Error("单字节解码请指定一个 ICW/OCW 类型");
  if (control !== null && ["icw1", "ocw2", "ocw3"].includes(type) && type !== auto) throw new Error("该字节的命令口标记与所选类型不一致");
  const types = type === "init" ? ["icw1", "icw2",
    ...(flag(o.cascade, "cascade") ? ["icw3"] : []),
    ...(flag(o.needIcw4, "needIcw4", true) ? ["icw4"] : []), "ocw1"] : [type];
  if (type === "init" && uPM === "8086" && !types.includes("icw4")) throw new Error("8086 初始化须写 ICW4 来选择 8086 模式");
  if (types.includes("icw3")) notes.push("每片 PIC 均需初始化。对主片设置连接从片的 IR 位，对从片设置其连接的主片 IR 编号。");
  const words = types.map((name) => {
    const value = control ?? picEncode(name, o, master, uPM);
    const dataPort = ["icw2", "icw3", "icw4", "ocw1"].includes(name);
    return word(name.toUpperCase(), value, dataPort ? ports.data : ports.command, picDecode(name, value, master, uPM));
  });
  const fields = type === "init" ? Object.fromEntries(words.map((w) => [w.name, w.fields])) : words[0].fields;
  let isr = null;
  if (o.includeIsrTemplate && type === "init") {
    if (uPM !== "8086" || !master || (fields.ICW3?.slaveMask & 1) || (fields.OCW1.imrMask & 1)) {
      throw new Error("IR0 模板需要 8086 主片、IR0 未屏蔽且 IR0 未用于级联");
    }
    isr = isrTemplate(fields.ICW2.baseVector, ports.command, fields.ICW4.aeoi, words.flatMap((w) => io(w.value, w.port)));
    notes.push("定时器 OUT 接 IR0 可建立约 55 ms 的节拍。模板直接写 IVT、累加节拍，并在手动 EOI 模式下发 20H。DOS 环境需安装并恢复原向量。");
  }
  if (control !== null && !o.commandType) {
    const OCW1 = picDecode("ocw1", control, master, uPM);
    const ICW4 = picDecode("icw4", control, master, uPM);
    const ICW2 = picDecode("icw2", control, master, uPM);
    const enabled = OCW1.enabledIR.map((i) => "IR" + i).join("、") || "无";
    const vector = uPM === "8086" ? "baseVector=" + byte(ICW2.baseVector) : "addressHighByte=" + byte(ICW2.addressHighByte);
    notes.push("若将 " + byte(control) + " 写入 A0=1 数据口，OCW1 的屏蔽位为 " + byte(OCW1.imrMask) + "，启用 " + enabled +
      "；ICW4 为 uPM=" + ICW4.uPM + "、aeoi=" + ICW4.aeoi + "、buffered=" + ICW4.buffered + "；ICW2 为 " + vector +
      "。可通过 options.commandType（icw1–icw4 或 ocw1–ocw3）直接解码指定寄存器。");
    return { words, fields, notes, isr, dataPortInterpretations: { OCW1, ICW4, ICW2 } };
  }
  return { words, fields, notes, isr };
}

const commandBits = ["txEnable", "dtr", "rxEnable", "sendBreak", "errorReset", "rts", "internalReset", "huntMode"];
const baud = ["sync", 1, 16, 64];
const stops = [null, 1, 1.5, 2];

function serialModeDecode(value) {
  const baudFactor = baud[value & 3];
  return {
    baudFactor, charBits: (value >> 2 & 3) + 5, parity: !bit(value, 4) ? "none" : bit(value, 5) ? "even" : "odd",
    stopBits: baudFactor === "sync" ? null : stops[value >> 6],
    ...(baudFactor === "sync" ? { externalSync: bit(value, 6), singleSync: bit(value, 7) } : {})
  };
}

function usart(o, control, ports) {
  const notes = [];
  const words = [];
  const commandFields = (value) => Object.fromEntries(commandBits.map((key, i) => [key, bit(value, i)]));
  if (control !== null) {
    const type = choose(o.commandType ?? (o.commandWord ? "command" : "mode"), ["mode", "command"], "commandType");
    const fields = type === "command" ? commandFields(control) : serialModeDecode(control);
    if (type === "mode" && fields.baudFactor !== "sync" && fields.stopBits === null) notes.push("异步模式 D7D6=00 保留。");
    return { words: [word(type === "command" ? "Command" : "Mode", control, ports.control, fields)], fields, notes };
  }
  const modeOptions = optionsObject(o.modeWord);
  const cmdOptions = optionsObject(o.commandWord);
  const baudFactor = choose(modeOptions.baudFactor ?? 16, baud, "baudFactor");
  const charBits = number(modeOptions.charBits ?? 8, 5, 8, "charBits");
  const parity = choose(modeOptions.parity ?? "none", ["none", "odd", "even"], "parity");
  const sync = baudFactor === "sync";
  const modeHigh = sync ? flag(modeOptions.singleSync, "singleSync") << 7 | flag(modeOptions.externalSync, "externalSync") << 6
    : stops.indexOf(choose(modeOptions.stopBits ?? 1, [1, 1.5, 2], "stopBits")) << 6;
  const modeValue = modeHigh | (parity === "even" ? 0x30 : parity === "odd" ? 0x10 : 0) | (charBits - 5) << 2 | baud.indexOf(baudFactor);
  const commandValue = commandBits.reduce((v, key, i) => v | flag(cmdOptions[key], key) << i, 0);
  const fields = { mode: serialModeDecode(modeValue), command: commandFields(commandValue) };
  for (const [i, value] of [0, 0, 0, 0x40].entries()) words.push(word("复位步骤 " + (i + 1), value, ports.control, {}));
  words.push(word("Mode", modeValue, ports.control, fields.mode));
  if (sync) {
    const count = fields.mode.singleSync ? 1 : 2;
    const chars = modeOptions.syncChars ?? Array(count).fill(0x16);
    if (!Array.isArray(chars) || chars.length !== count) throw new Error("syncChars 的长度需要匹配同步字符数");
    for (let i = 0; i < count; i++) {
      words.push(word("SYN" + (i + 1), number(chars[i], 0, (1 << charBits) - 1, "syncChar", { defaultHex: true }), ports.control, {}));
    }
  }
  words.push(word("Command", commandValue, ports.control, fields.command));
  notes.push("控制口连续写 00H、00H、00H、40H 使器件回到等待模式字的状态，再写 Mode" + (sync ? "、同步字符" : "") + "、Command。");
  if (commandValue & 0x40) notes.push("最终 Command 的内部复位位为 1，写入后器件会再次等待 Mode。");
  return { words, fields, notes };
}

function wizard(args, config) {
  const chip = choose(args.chip, chips, "chip");
  const action = choose(args.action, ["encode", "decode"], "action");
  if (action === "encode" && args.controlWord !== undefined) {
    throw new Error("action 为 encode 时请使用 options 指定配置字段；若要按位解析已有 controlWord，请将 action 设为 decode。");
  }
  if (action === "decode" && args.controlWord === undefined) {
    throw new Error("action 为 decode 时必须提供 controlWord。");
  }
  const o = optionsObject(args.options);
  const index = chip === "8254" ? 1 : chips.indexOf(chip);
  const names = [["portA", "portB", "portC", "control"], ["ch0", "ch1", "ch2", "control"],
    ["command", "data"], ["data", "control"]][index];
  const step = choose(args.portStep ?? config.defaultPortStep, [1, 2, 4], "portStep");
  const base = number(args.basePort ?? defaults[index], 0, 65535 - (names.length - 1) * step, "basePort", { defaultHex: true });
  const ports = Object.fromEntries(names.map((key, i) => [key, base + i * step]));
  const control = action === "decode" ? asByte(args.controlWord, "controlWord") : null;
  const options = chip === "8254" ? { ...o, variant: "8254" } : o;
  const result = [ppi, pit, pic, usart][index](options, control, ports);
  const { words, notes, ...details } = result;
  const asm = words.flatMap(({ name, value, port }) => ["; " + name, ...io(value, port)]).join("\n");
  const rows = words.map(({ name, value, port, fields }) =>
    "| " + name + " | " + byte(value) + " | " + bits(value) + " | " + byte(port) + " | " +
    Object.entries(fields).map(([key, val]) => key + "=" + (val === null ? "—" : String(val))).join("，") + " |");
  const sections = [
    "### " + chip + " · " + (control === null ? "编码" : "解码"),
    "端口映射 " + Object.entries(ports).map(([key, value]) => key + "=" + byte(value)).join("，") + "。",
    "| 命令/数据 | 值 | D7…D0 | 端口 | 字段 |\n|---|---|---|---|---|\n" + rows.join("\n"),
    ...notes
  ];
  if (control === null) sections.push("```asm\n" + asm + "\n```");
  if (result.isr) sections.push("IR0 向量安装与服务程序\n\n```asm\n" + result.isr + "\n```");
  return success(sections.join("\n\n"), { chip, ports, words, ...details, ...(control === null ? { asm } : {}) });
}

const definition = {
  name: "x86_chip_wizard",
  title: "接口芯片控制字",
  description: "编解码 8255A、8253/8254、8259A、8251A 控制字，建立端口映射并生成初始化汇编。",
  parameters: objectSchema(["chip", "action"], {
    chip: enumOf(...chips), action: enumOf("encode", "decode"), controlWord: { type: "string" },
    basePort: { type: "string" }, portStep: enumOf(1, 2, 4),
    options: { type: "object", description: "芯片配置。commandType：8259A 使用 icw1–icw4 或 ocw1–ocw3，8251A 使用 mode 或 command。" }
  })
};

export function createChipWizard(getConfig = () => resolveRuntimeConfig({})) {
  return { ...definition, execute: (args) => wizard(args, getConfig()) };
}

export const chipWizard = createChipWizard();
