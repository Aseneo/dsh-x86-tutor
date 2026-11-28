import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdtemp, open, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { promisify } from "node:util";
import { enumOf, hex, objectSchema, success } from "../utils/parse.js";
import { resolveRuntimeConfig } from "../config.js";

const executeFile = promisify(execFile);
const windows = process.platform === "win32";
const captureLimit = 65536;
const decoderNames = ["objdump", "llvm-objdump", "ndisasm"];
const installGuide = [
  "### 找不到 NASM",
  "- Debian/Ubuntu（包括 WSL Ubuntu）：\x60sudo apt install nasm binutils\x60。",
  "- macOS：\x60brew install nasm\x60。ELF32 反汇编可安装 LLVM 并将 \x60llvm-objdump\x60 加入 PATH。",
  "- Windows：\x60winget install NASM.NASM\x60 并确认 PATH，或在 WSL Ubuntu 安装 NASM 与 binutils。",
  "检查 \x60preferredToolchain\x60 是否与安装位置一致（WSL 后端仅限 Windows）。"
].join("\n");

async function probeNativeTools() {
  const pathEntries = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const names = ["nasm", ...decoderNames, "ld", "readelf"];
  const entries = await Promise.all(names.map(async (name) => {
    for (const entry of pathEntries) {
      const file = resolve(entry.replace(/^"(.*)"$/, "$1"), name + (windows ? ".exe" : ""));
      try {
        await access(file, constants.X_OK);
        if ((await stat(file)).isFile()) return [name, file];
      } catch { /* Continue searching PATH. */ }
    }
    return [name, null];
  }));
  return Object.fromEntries(entries);
}

async function readPrefix(path) {
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(captureLimit);
    const { bytesRead } = await file.read(buffer);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

async function assembleNative(tools, source, arch, linking, signal) {
  const cwd = await mkdtemp(join(tmpdir(), "dsh-x86-"));
  const env = { ...process.env };
  delete env.NASMENV;
  const run = async (tool, args) => {
    signal.throwIfAborted();
    const options = { cwd, env, signal, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
    try {
      const { stdout, stderr } = await executeFile(tool, args, options);
      return { ok: true, stdout, stderr };
    } catch (error) {
      signal.throwIfAborted();
      if (typeof error.code !== "number") throw error;
      return { ok: false, stdout: error.stdout, stderr: error.stderr };
    }
  };
  try {
    const flat = arch === "bits16";
    const object = flat ? "out.bin" : "out.o";
    await writeFile(join(cwd, "source.asm"), source);
    const nasm = await run(tools.nasm, ["-a", "-f", flat ? "bin" : "elf32", "source.asm", "-o", object]);
    if (!nasm.ok) return { compiled: false, nasmErrors: nasm.stderr };
    const byteCount = (await stat(join(cwd, object))).size;
    const bytes = flat ? await readPrefix(join(cwd, object)) : Buffer.alloc(0);
    let linked = false;
    let linkErrors = "";
    let elfHeader = "";
    let artifact = object;
    if (linking) {
      if (process.platform === "linux" && tools.ld) {
        const link = await run(tools.ld, ["-m", "elf_i386", "-e", "_start", "-o", "out.elf", object]);
        linked = link.ok;
        linkErrors = link.stderr;
        if (linked) {
          artifact = "out.elf";
          if (tools.readelf) elfHeader = (await run(tools.readelf, ["-h", artifact])).stdout;
        }
      } else {
        linkErrors = "本机未启用 ELF32 链接器，以下提供目标文件反汇编。";
      }
    }
    const decoders = flat ? [
      [tools.objdump, ["-D", "-b", "binary", "-m", "i8086", "-M", "intel", artifact]],
      [tools.ndisasm, ["-b", "16", artifact]]
    ] : [
      [tools.objdump, ["-d", "-M", "intel", artifact]],
      [tools["llvm-objdump"], ["-d", "--x86-asm-syntax=intel", artifact]]
    ];
    let disassembly = "";
    let disassemblyErrors = "";
    for (const [tool, args] of decoders) {
      if (!tool) continue;
      const decoded = await run(tool, args);
      if (decoded.ok) {
        disassembly = decoded.stdout;
        disassemblyErrors = decoded.stderr;
        break;
      }
      disassemblyErrors = decoded.stderr;
    }
    if (!disassembly && !disassemblyErrors && byteCount) disassemblyErrors = "PATH 中缺少此产物格式可用的反汇编工具。";
    return { compiled: true, byteCount, linked, nasmErrors: nasm.stderr, linkErrors, elfHeader, disassembly, disassemblyErrors, bytes };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

const fence = (text) => {
  const length = Math.max(2, ...[...text.matchAll(/\x60+/g)].map((match) => match[0].length)) + 1;
  const delimiter = "\x60".repeat(length);
  return delimiter + "text\n" + text + "\n" + delimiter;
};

async function assembleInWsl(source, arch, linking, timeoutMs, signal) {
  const dir = "/tmp/dsh-x86-" + randomUUID();
  const obj = arch === "bits16" ? "out.bin" : "out.o";
  const build = arch === "bits16" ? [
    'if ! objdump -D -b binary -m i8086 -M intel out.bin > dis 2> diserr || ! test -s dis; then',
    '  ndisasm -b 16 out.bin > dis 2> diserr',
    'fi',
    'head -c 65536 out.bin > bytes'
  ] : [
    'artifact=out.o',
    ...(linking ? [
    'if ld -m elf_i386 -e _start -o out.elf out.o 2> linkerr; then',
      '  artifact=out.elf',
    '  if command -v readelf >/dev/null; then readelf -h out.elf > header; fi',
      'else status=link_failed; fi'
    ] : []),
    'objdump -d -M intel "$artifact" > dis 2> diserr || llvm-objdump -d --x86-asm-syntax=intel "$artifact" > dis 2> diserr'
  ];
  const script = [
    'set -u',
    'unset NASMENV',
    'umask 077',
    'ulimit -f 2048',
    'ulimit -v 262144',
    'mkdir -- ' + dir + ' || exit 70',
    "trap 'rm -rf -- " + dir + "' EXIT",
    "trap 'exit 124' HUP INT TERM",
    'cd -- ' + dir + ' || exit 70',
    'cat > source.asm || exit 70',
    'for file in dis diserr linkerr header bytes; do : > "$file"; done',
    'status=ok',
    'size=0',
    'if ! command -v nasm >/dev/null; then status=nasm_missing; : > nasmerr',
    'elif nasm -a -f ' + (arch === "bits16" ? "bin" : "elf32") + ' source.asm -o ' + obj + ' > nasmerr 2>&1; then',
    '  size=$(wc -c < ' + obj + ')',
    ...build,
    'else status=nasm_failed; fi',
    'printf "DSH-X86:%s:%s\\n" "$status" "$size"',
    'for file in nasmerr linkerr header dis diserr bytes; do',
    '  head -c 65536 "$file" | base64 -w0',
    '  printf "\\n"',
    'done'
  ].join("\n");
  const stdout = await new Promise((resolve, reject) => {
    // Only the fixed runner is encoded. Source reaches NASM through stdin.
    const payload = Buffer.from(script).toString("base64");
    const launcher = "timeout -k 1s " + (timeoutMs / 1000) + "s bash -c \"$(echo " + payload + " | base64 -d)\"";
    const child = execFile("wsl.exe", ["--exec", "bash", "-c", launcher],
      { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true, signal },
      (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin.on("error", () => {});
    child.stdin.end(source, "utf8");
  });
  const marker = /^DSH-X86:([a-z_]+):(\d+)\r?$/m.exec(stdout);
  if (!marker) throw new Error("WSL 未返回汇编结果");
  if (marker[1] === "nasm_missing") return null;
  const [nasmErrors, linkErrors, elfHeader, disassembly, disassemblyErrors, bytes] =
    stdout.slice(marker.index + marker[0].length + 1).split(/\r?\n/).slice(0, 6).map((line) => Buffer.from(line, "base64"));
  return {
    compiled: marker[1] !== "nasm_failed", byteCount: Number(marker[2]),
    linked: linking && marker[1] === "ok", nasmErrors: nasmErrors.toString(), linkErrors: linkErrors.toString(),
    elfHeader: elfHeader.toString(), disassembly: disassembly.toString(), disassemblyErrors: disassemblyErrors.toString(), bytes
  };
}

async function verify(getConfig, args, exec) {
  const cfg = getConfig();
  if (!cfg.enableAsmSandbox) {
    return success("### 汇编沙箱已禁用\n\n当前插件配置 \x60enableAsmSandbox = false\x60。可使用静态语法诊断。", { disabled: true, compiled: false });
  }
  const arch = args.arch ?? "bits16";
  if (!["bits16", "elf32"].includes(arch)) throw new Error("arch 可选值：bits16、elf32");
  let source = args.code.replace(/\r\n?/g, "\n");
  if (Buffer.byteLength(source) > 65536) throw new Error("汇编源码最多 64 KiB。");
  // NASM -a disables preprocessing. INCBIN is an assembler directive, so
  // exclude it separately to keep source input self-contained.
  const syntaxOnly = source.replace(/"(?:[^"\n])*"|'(?:[^'\n])*'|\x60(?:\\.|[^\x60\n])*\x60|;[^\n]*/g, "");
  if (/\bincbin\b|(?:^[ \t]*|\[[ \t]*)map\b|%|[\x00\x1a]|\\\s*$/im.test(syntaxOnly)) {
    throw new Error("仅接受自包含源码。请展开宏并移除预处理指令、INCBIN、MAP 和续行。");
  }
  const linking = arch === "elf32" && (args.link ?? true) && /^[ \t]*_start(?:[ \t]*:|[ \t]+[a-z]|[ \t]*$)/m.test(syntaxOnly);
  const prefix = arch === "bits16" && !/^[ \t]*\[?(?:bits\s+16|use16)\b/im.test(syntaxOnly);
  // NASM -a accepts primitive directives, so keep common user-level spellings usable.
  source = source.replace(/^[ \t]*(bits|cpu|org|section|segment|global|extern|common|absolute|use16|use32|use64)\b([^\n;]*)/gim,
    (line, directive, argument) => {
      if (/^\s*[:=]/.test(argument)) return line;
      if (/^use(?:16|32|64)$/i.test(directive)) return "[bits " + directive.slice(3) + "]";
      return "[" + directive + argument.trimEnd() + "]";
    });
  if (prefix) source = "[bits 16]\n" + source;
  const signal = AbortSignal.any([AbortSignal.timeout(Math.floor(cfg.sandboxTimeoutMs)), ...(exec?.signal ? [exec.signal] : [])]);
  let result;
  let backend;
  try {
    const native = cfg.preferredToolchain === "wsl" ? null : await probeNativeTools();
    signal.throwIfAborted();
    if (native?.nasm) {
      backend = "native";
      result = await assembleNative(native, source, arch, linking, signal);
    } else if (windows && cfg.preferredToolchain !== "native") {
      backend = "wsl";
      result = await assembleInWsl(source, arch, linking, cfg.sandboxTimeoutMs, signal);
    }
  } catch (error) {
    if (!signal.aborted && error.code === "ENOENT") {
      return { ok: false, summaryMarkdown: installGuide };
    }
    const reason = exec?.signal?.aborted ? "已取消" : signal.aborted || error.killed || error.code === 124 ? "超时" : error.code ?? "启动失败";
    const guidance = backend === "wsl" && !signal.aborted && reason !== "超时" ? "\n\n" + installGuide : "";
    return { ok: false, summaryMarkdown: "汇编验证过程未完成（" + reason + "）。请检查所选工具链。" + guidance };
  }
  if (!result) return { ok: false, summaryMarkdown: installGuide };
  const nasmErrors = result.nasmErrors.trim().replace(/source\.asm:(\d+):/g, (_, line) =>
    "source.asm:" + Math.max(1, Number(line) - Number(prefix)) + ":");
  if (!result.compiled) return success("### 汇编失败\n\n" + fence(nasmErrors || "NASM 未返回诊断，可能超时或超出资源限制。"), { compiled: false, backend, nasmErrors });
  const { byteCount, bytes, linked } = result;
  const hexDump = [];
  for (let i = 0; i < bytes.length; i += 16) {
    hexDump.push(hex(i, 4) + ": " + [...bytes.subarray(i, i + 16)].map((b) => hex(b)).join(" "));
  }
  const data = {
    compiled: true, arch, backend, linked, byteCount, nasmErrors, linkErrors: result.linkErrors.trim(),
    elfHeader: result.elfHeader.trim(), disassembly: result.disassembly.trim().slice(0, captureLimit),
    disassemblyErrors: result.disassemblyErrors.trim(), hexDump: hexDump.join("\n")
  };
  const sections = ["### 汇编成功 · " + arch, "后端 " + backend + "，汇编产物 " + byteCount + " 字节。"];
  if (linking) sections.push(linked ? "ELF32 链接成功。" : "ELF32 链接未完成，保留目标文件供反汇编。");
  for (const value of [data.nasmErrors, data.linkErrors, data.elfHeader, data.disassembly, data.disassemblyErrors, data.hexDump]) {
    if (value) sections.push(fence(value));
  }
  return success(sections.join("\n\n"), data);
}

const definition = {
  name: "x86_asm_verify",
  title: "NASM 汇编验证",
  description: "通过本机工具或 Windows WSL 汇编、可选链接并反汇编自包含的 NASM 源码，产物仅供检查。",
  timeoutMs: 62000,
  parameters: objectSchema(["code"], { code: { type: "string" }, arch: enumOf("bits16", "elf32"), link: { type: "boolean" } })
};

export function createAsmSandbox(getConfig = () => resolveRuntimeConfig({})) {
  return { ...definition, execute: (args, exec) => verify(getConfig, args, exec) };
}

export const asmSandbox = createAsmSandbox();
