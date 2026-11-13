/**
 * mythcraft-essence-sheet | src/utils/security.mjs
 *
 * Shared security helpers:
 * - safeEvalMath: zero-eval recursive-descent arithmetic evaluator supporting +, -, *, /,
 *   parentheses, and max/min/floor/ceil/abs/round.
 * - escapeHTML / sanitizeHTML: XSS neutralization for DOM and chat card rendering.
 * - escapeRegExp: safe literal escaping for dynamic RegExp construction.
 */

const ALLOWED_MATH_FUNCS = {
  max: (...args) => (args.length ? Math.max(...args) : NaN),
  min: (...args) => (args.length ? Math.min(...args) : NaN),
  floor: (x) => (x === undefined ? NaN : Math.floor(x)),
  ceil: (x) => (x === undefined ? NaN : Math.ceil(x)),
  abs: (x) => (x === undefined ? NaN : Math.abs(x)),
  round: (x) => (x === undefined ? NaN : Math.round(x)),
};

function tokenizeMath(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let start = i;
      let seenDot = false;
      while (i < expr.length) {
        const c = expr[i];
        if (c >= "0" && c <= "9") i++;
        else if (c === "." && !seenDot) {
          seenDot = true;
          i++;
        } else break;
      }
      const numStr = expr.slice(start, i);
      const val = Number(numStr);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "num", value: val });
      continue;
    }
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      let start = i;
      while (i < expr.length && /[a-zA-Z.]/.test(expr[i])) i++;
      const rawIdent = expr.slice(start, i);
      const cleanIdent = rawIdent.replace(/^Math\./i, "").toLowerCase();
      if (!(cleanIdent in ALLOWED_MATH_FUNCS)) return null;
      tokens.push({ type: "fn", value: cleanIdent });
      continue;
    }
    if ("+-*/(),".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

/**
 * Safely evaluates a mathematical expression string without eval or new Function.
 * Supports +, -, *, /, unary +/-, parentheses, and max/min/floor/ceil/abs/round.
 *
 * @param {string|number} expr
 * @param {number} [fallback=0]
 * @returns {number}
 */
export function safeEvalMath(expr, fallback = 0) {
  if (typeof expr === "number") return Number.isFinite(expr) ? expr : fallback;
  const str = String(expr ?? "").trim();
  if (!str) return fallback;

  const tokens = tokenizeMath(str);
  if (!tokens || tokens.length === 0) return fallback;

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpression() {
    let left = parseTerm();
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (peek()?.type === "op" && (peek().value === "*" || peek().value === "/")) {
      const op = consume().value;
      const right = parseUnary();
      if (op === "*") left = left * right;
      else left = right === 0 ? NaN : left / right;
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const val = parseUnary();
      return op === "-" ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) return NaN;

    if (tok.type === "num") {
      consume();
      return tok.value;
    }

    if (tok.type === "fn") {
      const fnName = consume().value;
      if (peek()?.type !== "op" || peek().value !== "(") return NaN;
      consume(); // '('
      const args = [];
      if (!(peek()?.type === "op" && peek().value === ")")) {
        args.push(parseExpression());
        while (peek()?.type === "op" && peek().value === ",") {
          consume();
          args.push(parseExpression());
        }
      }
      if (peek()?.type !== "op" || peek().value !== ")") return NaN;
      consume(); // ')'
      return ALLOWED_MATH_FUNCS[fnName](...args);
    }

    if (tok.type === "op" && tok.value === "(") {
      consume();
      const val = parseExpression();
      if (peek()?.type !== "op" || peek().value !== ")") return NaN;
      consume();
      return val;
    }

    return NaN;
  }

  const result = parseExpression();
  if (pos !== tokens.length || typeof result !== "number" || !Number.isFinite(result)) {
    return fallback;
  }
  return result;
}

/**
 * Escapes HTML special characters for safe interpolation into HTML strings.
 * @param {any} value
 * @returns {string}
 */
export function escapeHTML(value) {
  const str = String(value ?? "");
  if (globalThis.foundry?.utils?.escapeHTML) {
    return globalThis.foundry.utils.escapeHTML(str);
  }
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Sanitizes rich HTML strings (e.g. item descriptions) before rendering.
 * @param {any} html
 * @returns {string}
 */
export function sanitizeHTML(html) {
  const str = String(html ?? "");
  if (!str) return "";
  if (globalThis.foundry?.utils?.cleanHTML) {
    return globalThis.foundry.utils.cleanHTML(str);
  }
  return str
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
}

/**
 * Escapes RegExp metacharacters in a literal string.
 * @param {any} value
 * @returns {string}
 */
export function escapeRegExp(value) {
  return String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
