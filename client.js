window.__ModuleLoader__.load({
  id: "dsh-x86-tutor",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const ns = "settings.x86Tutor";

    const dictionaries = {
      zh: {
        navTitle: "x86 微机助教",
        activeSummary: "当前生效设置",
        accuracy: "准确性与汇编方言",
        sandbox: "跨平台验证沙箱",
        teaching: "硬件、测验与多端图示",
        high: "高 · High",
        medium: "中 · Medium",
        strictToolFirst: "工具优先",
        strictToolFirstHint: "回答寻址、标志位、语法及控制字问题前先调用工具，减少逐位推算错误。",
        defaultFlavor: "默认汇编方言",
        defaultFlavorHint: "为方言不明确的代码提供诊断基准，并决定新示例使用的语法。",
        enableAsmSandbox: "汇编验证",
        enableAsmSandboxHint: "允许调用外部工具验证汇编字节与反汇编结果。生成的二进制文件不会被执行。",
        preferredToolchain: "首选工具链",
        preferredToolchainHint: "自动模式优先使用本机工具，仅在 Windows 找不到本机 NASM 时尝试 WSL。",
        sandboxTimeoutMs: "验证超时（毫秒）",
        sandboxTimeoutMsHint: "限制单次验证的耗时。可选预设，也可输入 2000–60000 毫秒内的自定义值。",
        defaultPortStep: "默认端口步进",
        defaultPortStepHint: "让寄存器地址匹配硬件译码。连续端口选 1，奇偶分体实验箱常用 2。",
        socraticQuizMode: "苏格拉底式测验",
        socraticQuizModeHint: "先让学生作答，再用工具核对的答案逐位讲评。",
        diagramStyle: "图示格式",
        diagramStyleHint: "浏览器和桌面端可用 Mermaid，纯文本终端可用 ASCII，也可仅输出表格。",
        auto: "自动",
        masm: "MASM",
        nasm: "NASM",
        native: "本机",
        wsl: "WSL",
        mermaid: "Mermaid",
        ascii: "ASCII",
        off: "关闭",
        on: "开启",
        save: "保存",
        reset: "恢复默认设置",
        loading: "正在加载设置…",
        unavailable: "当前连接未提供此插件的设置。",
        saving: "正在保存…",
        saved: "已保存",
        error: "保存失败，请重试。",
        readonly: "此连接的设置为只读。",
        invalidTimeout: "请输入有效的超时数值。"
      },
      en: {
        navTitle: "x86 Tutor",
        activeSummary: "Active settings",
        accuracy: "Accuracy & assembly dialect",
        sandbox: "Cross-platform verification sandbox",
        teaching: "Hardware, quizzes & diagrams",
        high: "高 · High",
        medium: "中 · Medium",
        strictToolFirst: "Tool-first answers",
        strictToolFirstHint: "Call tools before answering address, flag, syntax, and control-word questions to reduce bit-level errors.",
        defaultFlavor: "Default assembly dialect",
        defaultFlavorHint: "Resolve ambiguous syntax and set the dialect for new examples.",
        enableAsmSandbox: "Assembly verification",
        enableAsmSandboxHint: "Allow external tools to verify assembled bytes and disassembly. Generated binaries are never executed.",
        preferredToolchain: "Preferred toolchain",
        preferredToolchainHint: "Auto prefers native tools and tries WSL on Windows when native NASM is missing.",
        sandboxTimeoutMs: "Verification timeout (ms)",
        sandboxTimeoutMsHint: "Limit the time spent on one verification. Choose a preset or enter 2000–60000 ms.",
        defaultPortStep: "Default port stride",
        defaultPortStepHint: "Match register addresses to hardware decoding. Use 1 for consecutive ports or typically 2 for split even/odd lab boards.",
        socraticQuizMode: "Socratic quiz mode",
        socraticQuizModeHint: "Let students answer before revealing the tool-checked solution and grading it bit by bit.",
        diagramStyle: "Diagram style",
        diagramStyleHint: "Use Mermaid in graphical clients, ASCII in text terminals, or turn diagrams off for tables.",
        auto: "Auto",
        masm: "MASM",
        nasm: "NASM",
        native: "Native",
        wsl: "WSL",
        mermaid: "Mermaid",
        ascii: "ASCII",
        off: "Off",
        on: "On",
        save: "Save",
        reset: "Reset Defaults",
        loading: "Loading settings…",
        unavailable: "This connection does not expose the plugin settings.",
        saving: "Saving…",
        saved: "Saved",
        error: "Could not save settings. Try again.",
        readonly: "Settings are read-only on this connection.",
        invalidTimeout: "Enter a valid timeout number."
      }
    };

    // Keep standalone browser defaults aligned with lib/config.js.
    const defaults = {
      strictToolFirst: true,
      defaultFlavor: "auto",
      enableAsmSandbox: true,
      preferredToolchain: "auto",
      sandboxTimeoutMs: 15000,
      defaultPortStep: 1,
      socraticQuizMode: false,
      diagramStyle: "auto"
    };
    const CONFIG_KEYS = Object.keys(defaults);
    const summaryKeys = ["strictToolFirst", "defaultFlavor", "enableAsmSandbox", "diagramStyle", "socraticQuizMode"];

    const primary = "var(--dsw-alias-label-primary)";
    const secondary = "var(--dsw-alias-label-secondary)";
    const layer1 = "var(--dsw-alias-bg-layer-1)";
    const layer2 = "var(--dsw-alias-bg-layer-2)";
    const border1 = "var(--dsw-alias-border-l1)";
    const border2 = "var(--dsw-alias-border-l2)";
    const brand = "var(--dsw-alias-brand-primary)";
    const error = "var(--dsw-alias-state-error-primary)";
    const warning = "var(--dsw-alias-state-warning-primary)";

    const panel = { display: "grid", gap: 14, color: primary };
    const card = { background: layer1, border: `1px solid ${border1}`, borderRadius: 12, padding: "4px 16px" };
    const title = { fontSize: 15, fontWeight: 650, margin: "12px 0 6px" };
    const wrap = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 };
    const control = {
      border: `1px solid ${border2}`, background: layer1, color: primary,
      borderRadius: 7, font: "inherit", padding: "5px 10px", minHeight: 30, boxSizing: "border-box"
    };

    function X86TutorSettings({ form, t }) {
      const state = React.useSyncExternalStore(
        (listener) => form.subscribe(listener),
        () => form.getSnapshot(),
        () => form.getSnapshot()
      );
      const [status, setStatus] = React.useState("");
      const [timeoutDraft, setTimeoutDraft] = React.useState(null);
      const pending = React.useRef(false);
      const disabled = !state.writable || status === "saving";

      if (state.status !== "ready") {
        return h("p", { role: "status", style: { color: secondary } },
          t(state.status === "loading" ? "loading" : "unavailable"));
      }

      const values = { ...defaults, ...state.value };
      const display = (value) => typeof value === "number" ? String(value)
        : t(typeof value === "boolean" ? (value ? "on" : "off") : value);

      async function write(action) {
        const current = form.getSnapshot();
        if (pending.current || current.status !== "ready" || !current.writable) return false;
        pending.current = true;
        setStatus("saving");
        try {
          const accepted = (await action(current)) !== false;
          setStatus(accepted ? "saved" : "error");
          return accepted;
        } catch {
          setStatus("error");
          return false;
        } finally {
          pending.current = false;
        }
      }

      const set = (key, value) => write(() => form.set(key, value));

      async function setTimeoutValue(value) {
        if (await set("sandboxTimeoutMs", value)) setTimeoutDraft(null);
      }

      function saveTimeout() {
        if (disabled || pending.current || timeoutDraft === null) return;
        const number = Number(timeoutDraft);
        if (!timeoutDraft.trim() || !Number.isFinite(number)) {
          setStatus("invalidTimeout");
          return;
        }
        const value = Math.max(2000, Math.min(60000, number));
        if (value === values.sandboxTimeoutMs) {
          setTimeoutDraft(null);
          setStatus("");
          return;
        }
        return setTimeoutValue(value);
      }

      async function reset() {
        const accepted = await write(async ({ base }) => {
          if (typeof form.mutate === "function") {
            return form.mutate(CONFIG_KEYS.map((key) => ({ op: "unset", path: [key] })));
          }
          for (const key of CONFIG_KEYS) {
            if (await form.set(key, base?.[key] ?? defaults[key]) === false) return false;
          }
          return true;
        });
        if (accepted) setTimeoutDraft(null);
      }

      function button(label, onClick, props = {}, selected = false) {
        const inactive = disabled || props.disabled;
        return h("button", {
          ...props, type: "button", disabled: Boolean(inactive), onClick,
          style: {
            ...control, borderColor: selected ? brand : border2,
            color: selected ? brand : primary, background: selected ? layer2 : layer1,
            cursor: inactive ? "default" : "pointer", opacity: inactive ? 0.6 : 1
          }
        }, label);
      }

      const fieldLabel = (key) => `x86-tutor-${key}`;
      function field(key, importance, editor) {
        const high = importance === "high";
        return h("div", {
          key, style: { padding: "12px 0", borderTop: `1px solid ${border1}`, display: "grid", gap: 7 }
        },
        h("div", { style: wrap },
          h("span", { id: fieldLabel(key), style: { fontWeight: 600 } }, t(key)),
          h("span", { style: {
            color: high ? warning : secondary, background: layer2,
            border: `1px solid ${high ? warning : border2}`, borderRadius: 999,
            fontSize: 11, lineHeight: 1.4, padding: "1px 7px"
          } }, t(importance))
        ),
        h("p", { id: `${fieldLabel(key)}-hint`, style: { color: secondary, fontSize: 13, margin: 0 } }, t(`${key}Hint`)),
        editor);
      }

      function switchField(key, importance) {
        const value = values[key];
        return field(key, importance, h("div", null, button(display(value), () => set(key, !value), {
          role: "switch", "aria-checked": value, "aria-label": t(key),
          "aria-describedby": `${fieldLabel(key)}-hint`
        }, value)));
      }

      function segments(key, options, select) {
        return h("div", { role: "group", "aria-labelledby": fieldLabel(key), style: wrap },
          ...options.map((option) => button(display(option), () => select(option), {
            key: option, "aria-pressed": values[key] === option,
            ...(key === "sandboxTimeoutMs" && { "data-x86-timeout-action": "preset" })
          }, values[key] === option)));
      }

      const choices = (key, importance, options) =>
        field(key, importance, segments(key, options, (value) => set(key, value)));

      const timeout = field("sandboxTimeoutMs", "medium", h("div", { style: { display: "grid", gap: 7 } },
        segments("sandboxTimeoutMs", [5000, 15000, 30000, 60000], setTimeoutValue),
        h("div", { style: wrap },
          h("input", {
            type: "number", inputMode: "decimal", min: 2000, max: 60000, step: "any",
            value: timeoutDraft ?? String(values.sandboxTimeoutMs), disabled,
            "aria-labelledby": fieldLabel("sandboxTimeoutMs"),
            "aria-describedby": `${fieldLabel("sandboxTimeoutMs")}-hint`,
            "aria-invalid": status === "invalidTimeout",
            style: { ...control, width: 112, background: layer2 },
            onChange: (event) => {
              setTimeoutDraft(event.target.value);
              if (status === "invalidTimeout") setStatus("");
            },
            onBlur: (event) => {
              if (!event.relatedTarget?.dataset?.x86TimeoutAction) return saveTimeout();
            },
            onKeyDown: (event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                return saveTimeout();
              }
            }
          }),
          button(t("save"), saveTimeout, { disabled: timeoutDraft === null, "data-x86-timeout-action": "save" })
        )
      ));

      const section = (heading, ...fields) =>
        h("section", { style: card }, h("h3", { style: title }, t(heading)), ...fields);
      const footerStatus = state.writable ? status : "readonly";
      const statusColor = footerStatus === "error" || footerStatus === "invalidTimeout" ? error : secondary;

      return h("div", { style: panel },
        h("div", { style: { ...card, background: layer2 } },
          h("h3", { style: title }, t("activeSummary")),
          h("dl", { style: { ...wrap, gap: "8px 18px", margin: "8px 0 12px" } },
            ...summaryKeys.map((key) => h("div", { key },
              h("dt", { style: { color: secondary, fontSize: 12 } }, t(key)),
              h("dd", { style: { margin: 0, fontWeight: 600 } }, display(values[key]))
            ))
          )
        ),
        section("accuracy",
          switchField("strictToolFirst", "high"),
          choices("defaultFlavor", "high", ["auto", "masm", "nasm"])
        ),
        section("sandbox",
          switchField("enableAsmSandbox", "high"),
          choices("preferredToolchain", "medium", ["auto", "native", "wsl"]),
          timeout
        ),
        section("teaching",
          choices("defaultPortStep", "medium", [1, 2, 4]),
          switchField("socraticQuizMode", "medium"),
          choices("diagramStyle", "medium", ["auto", "mermaid", "ascii", "off"])
        ),
        h("footer", { style: { ...wrap, justifyContent: "space-between" } },
          h("span", { role: "status", style: { color: statusColor, fontSize: 13 } },
            footerStatus ? t(footerStatus) : ""),
          button(t("reset"), reset, { "data-x86-timeout-action": "reset" })
        )
      );
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(ns, dictionaries), "x86-tutor: settings locale");
      const form = ctx.configForms.get("x86-tutor");
      ctx.effect(() => ctx.configForms.whileServed(["x86-tutor"], () =>
        ctx.slots.inject("settings.section", () => ctx.slots.register({
          name: "settings.section",
          id: "x86-tutor",
          order: 42,
          label: () => ctx.locale.bind(ns)("navTitle"),
          locale: ns,
          inject: () => ({ form })
        }, X86TutorSettings))
      ), "x86-tutor: settings section");
    }

    return { inject: ["slots", "locale", "configForms"], apply };
  }
});
