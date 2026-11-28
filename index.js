import { createSkillProvider } from "./lib/skill-provider.js";
import { resolveRuntimeConfig } from "./lib/config.js";
import { createArchCalc } from "./lib/tools/arch-calc.js";
import { createSyntaxLinter } from "./lib/tools/syntax-linter.js";
import { createAsmSandbox } from "./lib/tools/asm-sandbox.js";
import { createChipWizard } from "./lib/tools/chip-wizard.js";

export { Config } from "./lib/config.js";

export const name = "x86-tutor";
export const inject = ["tools", "skills"];

export function apply(ctx, config = {}) {
  const getConfig = () => resolveRuntimeConfig(ctx?.fiber?.config ?? config);
  for (const factory of [createArchCalc, createSyntaxLinter, createAsmSandbox, createChipWizard]) {
    const tool = factory(getConfig);
    ctx.tools.register({
      ...tool,
      timeoutMs: tool.timeoutMs ?? 5000,
      isConcurrencySafe: () => true,
      presentCall: (args) => ({ card: "generic", title: tool.title, kind: "other", rawInput: args }),
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "summaryMarkdown"],
          properties: {
            ok: { type: "boolean" },
            summaryMarkdown: { type: "string" },
            data: { type: "object", description: "Structured JSON payload for programmatic inspection" }
          }
        },
        render: (_args, value) => [{ type: "text", text: value.summaryMarkdown }]
      },
      async execute(args, exec) {
        try {
          return await tool.execute(args, exec);
        } catch (error) {
          return { ok: false, summaryMarkdown: "输入或工具错误：" + error.message };
        }
      }
    });
  }
  const provider = createSkillProvider(getConfig);
  ctx.skills.registerProvider(() => provider);
}
