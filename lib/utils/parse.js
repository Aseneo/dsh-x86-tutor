export function number(value, min, max, label, options = {}) {
  const { defaultHex = false } = options;
  let n = value;
  if (typeof value === "string") {
    const match = /^([+-]?)(0x[\da-f]+|0b[01]+|[\da-f]+h|[01]+b|\d+d|[\da-f]+)$/i.exec(value.trim());
    if (!match) throw new Error(label + " 需要十进制、十六进制或二进制整数");
    const [, sign, token] = match;
    if (/^(?:0x[\da-f]+|0b[01]+)$/i.test(token)) n = Number(token);
    else if (/h$/i.test(token)) n = Number.parseInt(token.slice(0, -1), 16);
    else if (/^[01]+b$/i.test(token)) n = Number.parseInt(token.slice(0, -1), 2);
    else if (/^\d+d$/i.test(token)) n = Number.parseInt(token.slice(0, -1), 10);
    else if (/^\d+$/.test(token)) n = Number.parseInt(token, defaultHex ? 16 : 10);
    else n = Number.parseInt(token, 16);
    if (sign === "-") n = -n;
  }
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(label + " 必须是 " + min + " 至 " + max + " 的整数");
  }
  return n === 0 ? 0 : n;
}

export const hex = (n, digits = 2) => n.toString(16).toUpperCase().padStart(digits, "0");
export const bits = (n, width = 8) => n.toString(2).padStart(width, "0");
export const byte = (n) => "0" + hex(n) + "H";
export const choose = (value, choices, label) => {
  if (!choices.includes(value)) throw new Error(label + " 可选值：" + choices.join("、"));
  return value;
};
export const success = (summaryMarkdown, data) => ({ ok: true, summaryMarkdown, data });
export const enumOf = (...values) => ({ type: typeof values[0] === "number" ? "integer" : "string", enum: values });
export const objectSchema = (required, properties) => ({ type: "object", additionalProperties: false, required, properties });
export const numericInput = { oneOf: [{ type: "string" }, { type: "integer" }] };
