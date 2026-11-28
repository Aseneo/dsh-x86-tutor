import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRuntimeConfig } from "./config.js";

const skillDir = fileURLToPath(new URL("../skills/x86-micro-tutor", import.meta.url));
const locator = join(skillDir, "SKILL.md");
const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

const diagramGuidance = {
  auto: "Use Mermaid in WebUI/Desktop and concise ASCII box or waveform diagrams when a text terminal/TUI is requested.",
  mermaid: "Always use Mermaid for diagrams.",
  ascii: "Always use pure ASCII box or waveform diagrams, suitable for dsh-tui and headless output.",
  off: "Use plain Markdown tables in place of diagrams."
};

function runtimeSection(config) {
  return [
    "## Live plugin settings",
    "- **Strict Tool-First Mode** (`strictToolFirst: " + config.strictToolFirst + "`) — " +
      (config.strictToolFirst ? "Call the relevant tool before answering covered questions." : "Tool calls are optional for comparison experiments."),
    "- **Preferred Assembly Dialect** (`" + config.defaultFlavor + "`) — Follow explicit requests or recognized source dialect. For new or ambiguous examples with auto, use MASM for DOS coursework and NASM for assembly verification.",
    "- **Asm Verification Sandbox** (`enableAsmSandbox: " + config.enableAsmSandbox +
      "`, `preferredToolchain: " + config.preferredToolchain + "`) — " +
      (config.enableAsmSandbox ? "Verify self-contained NASM code when claiming an assembled result." : "Describe syntax checks as static and report that assembly verification is disabled."),
    "- **Default Chip Port Stride** (`" + config.defaultPortStep + "`) — Use this default unless the hardware address map supplies a stride.",
    "- **Socratic Quiz Mode** (`socraticQuizMode: " + config.socraticQuizMode + "`) — " +
      (config.socraticQuizMode ? "Silently pre-compute the ground truth with tools, ask one targeted sub-question at a time, and grade the student's answer bit by bit." : "Explain the result directly unless the student requests a quiz."),
    "- **Diagram Output Style** (`" + config.diagramStyle + "`) — " + diagramGuidance[config.diagramStyle]
  ].join("\n");
}

export function createSkillProvider(getConfig = () => resolveRuntimeConfig({})) {
  // The bundled skill uses a single unquoted YAML description scalar.
  const raw = readFileSync(locator, "utf8");
  const description = frontmatter.exec(raw)?.[1].match(/^description:[ \t]*(.+)$/m)?.[1].trim();
  if (!description || description.length > 420) throw new Error("Invalid skill description");
  const candidate = {
    name: "x86-micro-tutor",
    description,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: "dsh-x86-tutor",
    source: "bundled",
    rank: 600,
    resourceBase: { kind: "directory", path: skillDir },
    locator
  };
  return {
    name: candidate.provider,
    list: () => Promise.resolve([candidate]),
    async get() {
      const { name, invocation, provider, source, resourceBase } = candidate;
      const text = await readFile(locator, "utf8");
      const content = text.replace(frontmatter, "").trim() + "\n\n" + runtimeSection(getConfig());
      return { name, description, invocation, provider, source, resourceBase, content };
    }
  };
}
