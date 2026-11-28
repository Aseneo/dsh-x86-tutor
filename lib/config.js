import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

async function loadSchemastery() {
  try {
    return (await import("@deepseek-ai/schemastery")).default;
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND" || !process.argv[1]) return null;
    try {
      const req = createRequire(pathToFileURL(process.argv[1]));
      return (await import(pathToFileURL(req.resolve("@deepseek-ai/schemastery")).href)).default;
    } catch {
      return null;
    }
  }
}

const z = await loadSchemastery();

export const DEFAULT_CONFIG = Object.freeze({
  strictToolFirst: true,
  defaultFlavor: "auto",
  enableAsmSandbox: true,
  preferredToolchain: "auto",
  sandboxTimeoutMs: 15000,
  defaultPortStep: 1,
  socraticQuizMode: false,
  diagramStyle: "auto"
});

const flavors = ["auto", "masm", "nasm"];
const toolchains = ["auto", "native", "wsl"];
const strides = [1, 2, 4];
const diagrams = ["auto", "mermaid", "ascii", "off"];

const field = (schema, key, description) =>
  schema.default(DEFAULT_CONFIG[key]).extra("volatile", true).description(description);

export const Config = z ? z.object({
  strictToolFirst: field(z.boolean(), "strictToolFirst",
    "【重要度：高 · 防幻觉核心】强制模型在回答寻址、标志位、语法查错和外设控制字前先调用插件工具；仅在做“裸模型 vs 插件”对比实验时建议临时关闭。 High · Call tools before answering to ground bit-level results."),
  defaultFlavor: field(z.union(flavors), "defaultFlavor",
    "【重要度：高 · 语法基准】当代码方言特征不明显时的默认汇编方言，以及生成示例汇编时的默认目标方言（auto / masm / nasm）。 High · Resolve ambiguous dialects and guide new examples."),
  enableAsmSandbox: field(z.boolean(), "enableAsmSandbox",
    "【重要度：高 · 安全边界】是否允许 x86_asm_verify 调用外部汇编/反汇编器进行真机字节码验证（仅编译反汇编、绝不执行产物）；纯离线教学环境可按需关闭。 High · Controls external compiler access for byte verification."),
  preferredToolchain: field(z.union(toolchains), "preferredToolchain",
    "【重要度：中 · 跨平台工具链】auto 在 Linux/macOS/Windows 优先使用本机 PATH 原生工具，Windows 未装原生 NASM 时自动回退 WSL。 Medium · Select a backend explicitly or follow platform defaults."),
  sandboxTimeoutMs: field(z.number(), "sandboxTimeoutMs",
    "【重要度：中 · 运行稳定性】单次真机汇编与反汇编超时上限（毫秒，运行时钳制在 2000–60000 ms），防止复杂或异常环境挂起。 Medium · Bound the time spent on verification."),
  defaultPortStep: field(z.union(strides), "defaultPortStep",
    "【重要度：中 · 硬件译码适配】外设接口芯片默认端口地址步进（PC 连续端口取 1；16 位总线奇偶分体实验箱常取 2）。 Medium · Match the chip register map to bus decoding."),
  socraticQuizMode: field(z.boolean(), "socraticQuizMode",
    "【重要度：中 · 教学风格扩展】开启苏格拉底出题自测模式：模型出题前先在后台调工具算出标准答案，待学生作答后再逐位批改。 Medium · Let students reason before revealing checked results."),
  diagramStyle: field(z.union(diagrams), "diagramStyle",
    "【重要度：中 · 多端 UI 适配】硬件连线与内存布局图输出格式：WebUI/Desktop 推荐 auto/mermaid；终端 TUI 建议改为 ascii 框图以保证可读性。 Medium · Keep diagrams readable across clients.")
}) : undefined;

const unwrap = (v) => (v !== null && typeof v === "object" && typeof v.get === "function" ? v.get() : v);

export function resolveRuntimeConfig(raw) {
  const read = (key, valid) => {
    const value = unwrap(raw?.[key]);
    return valid(value) ? value : DEFAULT_CONFIG[key];
  };
  const boolean = (value) => typeof value === "boolean";
  return {
    strictToolFirst: read("strictToolFirst", boolean),
    defaultFlavor: read("defaultFlavor", (value) => flavors.includes(value)),
    enableAsmSandbox: read("enableAsmSandbox", boolean),
    preferredToolchain: read("preferredToolchain", (value) => toolchains.includes(value)),
    sandboxTimeoutMs: Math.max(2000, Math.min(60000, read("sandboxTimeoutMs", Number.isFinite))),
    defaultPortStep: read("defaultPortStep", (value) => strides.includes(value)),
    socraticQuizMode: read("socraticQuizMode", boolean),
    diagramStyle: read("diagramStyle", (value) => diagrams.includes(value))
  };
}
