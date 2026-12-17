/**
 * JSON parsing with precise error locations.
 * The success path uses the native JSON.parse; on failure our own scanner walks the text
 * (RFC 8259 grammar) to find the first offending character and explain it. This avoids
 * depending on engine-specific error message formats.
 */

export type JsonError = {
  message: string;
  /** 1-based line number. */
  line: number;
  /** 1-based column number (in UTF-16 code units). */
  column: number;
  /** 0-based offset into the input. */
  offset: number;
};

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: JsonError };

export function locate(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let col = 1;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text[i] === "\n") {
      line++;
      col = 1;
    } else if (text[i] === "\r") {
      if (text[i + 1] !== "\n") {
        line++;
        col = 1;
      }
    } else {
      col++;
    }
  }
  return { line, column: col };
}

class ScanError extends Error {
  constructor(
    message: string,
    public offset: number,
  ) {
    super(message);
  }
}

function describeChar(ch: string | undefined): string {
  if (ch === undefined) return "end of input";
  if (ch === "\n" || ch === "\r") return "a line break";
  if (ch === "\t") return "a tab";
  if (ch === " ") return "a space";
  return `"${ch}"`;
}

/** Validating scanner. Throws ScanError at the first problem. */
function scan(text: string): void {
  let i = 0;
  let lastComma = 0;
  const n = text.length;

  const isWs = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r";

  function skipWs() {
    for (;;) {
      while (i < n && isWs(text[i])) i++;
      if (text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
        throw new ScanError("Comments are not allowed in JSON. Remove the comment.", i);
      }
      if (text[i] === "﻿") {
        throw new ScanError("Unexpected byte order mark (BOM). Remove the invisible character at the start.", i);
      }
      return;
    }
  }

  function value(ctx: string): void {
    skipWs();
    const c = text[i];
    if (c === undefined) throw new ScanError(`Unexpected end of input: expected ${ctx}.`, i);
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "'") throw new ScanError("Strings must use double quotes (\"), not single quotes (').", i);
    if (c === "-" || (c >= "0" && c <= "9")) return number();
    if (text.startsWith("true", i)) return void (i += 4);
    if (text.startsWith("false", i)) return void (i += 5);
    if (text.startsWith("null", i)) return void (i += 4);
    if (c === "}" || c === "]") {
      throw new ScanError(`Unexpected "${c}": expected ${ctx}.`, i);
    }
    if (c === ",") throw new ScanError(`Unexpected ",": expected ${ctx}. Check for a missing value or a doubled comma.`, i);
    const word = /^[A-Za-z_$][\w$]*/.exec(text.slice(i, i + 40))?.[0];
    if (word) {
      if (word === "undefined" || word === "NaN" || word === "Infinity") {
        throw new ScanError(`"${word}" is not a valid JSON value. Use null or a number.`, i);
      }
      if (word === "True" || word === "False" || word === "None" || word === "TRUE" || word === "FALSE" || word === "NULL") {
        throw new ScanError(`"${word}" is not valid JSON. Literals are lowercase: true, false, null.`, i);
      }
      throw new ScanError(`Unexpected token "${word}": strings must be wrapped in double quotes.`, i);
    }
    throw new ScanError(`Unexpected character ${describeChar(c)}: expected ${ctx}.`, i);
  }

  function object() {
    i++; // {
    skipWs();
    if (text[i] === "}") {
      i++;
      return;
    }
    for (;;) {
      skipWs();
      const c = text[i];
      if (c === '"') string();
      else if (c === "'") throw new ScanError("Object keys must use double quotes (\"), not single quotes (').", i);
      else if (c === "}") throw new ScanError("Trailing comma before \"}\". Remove the last comma in the object.", lastComma);
      else if (c === undefined) throw new ScanError("Unexpected end of input: object is not closed with \"}\".", i);
      else if (/[A-Za-z_$]/.test(c)) {
        throw new ScanError("Object keys must be strings in double quotes (unquoted key).", i);
      } else throw new ScanError(`Unexpected character ${describeChar(c)}: expected a property name in double quotes.`, i);
      skipWs();
      if (text[i] !== ":") {
        if (text[i] === undefined) throw new ScanError("Unexpected end of input: expected \":\" after the property name.", i);
        if (text[i] === "=") throw new ScanError("Use \":\" between a property name and its value, not \"=\".", i);
        throw new ScanError(`Expected ":" after the property name but found ${describeChar(text[i])}.`, i);
      }
      i++;
      value("a value");
      skipWs();
      const d = text[i];
      if (d === ",") {
        lastComma = i;
        i++;
        continue;
      }
      if (d === "}") {
        i++;
        return;
      }
      if (d === undefined) throw new ScanError("Unexpected end of input: object is not closed with \"}\".", i);
      if (d === '"') throw new ScanError("Missing comma between object properties.", i);
      throw new ScanError(`Expected "," or "}" after a property value but found ${describeChar(d)}.`, i);
    }
  }

  function array() {
    i++; // [
    skipWs();
    if (text[i] === "]") {
      i++;
      return;
    }
    for (;;) {
      skipWs();
      if (text[i] === "]") throw new ScanError("Trailing comma before \"]\". Remove the last comma in the array.", lastComma);
      value("a value");
      skipWs();
      const d = text[i];
      if (d === ",") {
        lastComma = i;
        i++;
        continue;
      }
      if (d === "]") {
        i++;
        return;
      }
      if (d === undefined) throw new ScanError("Unexpected end of input: array is not closed with \"]\".", i);
      if (d === "}") throw new ScanError("Unexpected \"}\": the array was not closed with \"]\".", i);
      throw new ScanError(`Missing comma between array items (found ${describeChar(d)}).`, i);
    }
  }

  function string() {
    const start = i;
    i++; // "
    for (;;) {
      const c = text[i];
      if (c === undefined) throw new ScanError("Unterminated string: missing closing double quote.", start);
      if (c === '"') {
        i++;
        return;
      }
      if (c === "\\") {
        const e = text[i + 1];
        if (e === undefined) throw new ScanError("Unterminated string: missing closing double quote.", start);
        if ('"\\/bfnrt'.includes(e)) {
          i += 2;
          continue;
        }
        if (e === "u") {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new ScanError("Invalid unicode escape: \\u must be followed by 4 hex digits.", i);
          i += 6;
          continue;
        }
        throw new ScanError(`Invalid escape sequence "\\${e}" in string.`, i);
      }
      if (c === "\n" || c === "\r") throw new ScanError("Unescaped line break inside a string. Use \\n or close the string.", i);
      if (c < " ") throw new ScanError("Control characters must be escaped inside strings (e.g. \\t).", i);
      i++;
    }
  }

  function number() {
    const start = i;
    if (text[i] === "-") i++;
    if (text[i] === "0") {
      i++;
      if (text[i] >= "0" && text[i] <= "9") throw new ScanError("Numbers cannot have leading zeros.", start);
    } else if (text[i] >= "1" && text[i] <= "9") {
      while (text[i] >= "0" && text[i] <= "9") i++;
    } else {
      throw new ScanError("Invalid number: expected a digit after \"-\".", i);
    }
    if (text[i] === ".") {
      i++;
      if (!(text[i] >= "0" && text[i] <= "9")) throw new ScanError("Invalid number: expected a digit after the decimal point.", i);
      while (text[i] >= "0" && text[i] <= "9") i++;
    }
    if (text[i] === "e" || text[i] === "E") {
      i++;
      if (text[i] === "+" || text[i] === "-") i++;
      if (!(text[i] >= "0" && text[i] <= "9")) throw new ScanError("Invalid number: expected a digit in the exponent.", i);
      while (text[i] >= "0" && text[i] <= "9") i++;
    }
  }

  skipWs();
  if (i >= n) throw new ScanError("Input is empty. Paste a JSON value.", 0);
  value("a JSON value");
  skipWs();
  if (i < n) {
    const c = text[i];
    throw new ScanError(
      c === "," || c === "{" || c === "["
        ? `Unexpected ${describeChar(c)} after the end of the JSON value. Wrap multiple values in an array.`
        : `Unexpected ${describeChar(c)} after the end of the JSON value.`,
      i,
    );
  }
}

/** Parse JSON; on failure return a precise, human message with 1-based line and column. */
export function parseJson(text: string): ParseResult {
  if (text.trim() === "") {
    return { ok: false, error: { message: "Input is empty. Paste a JSON value.", line: 1, column: 1, offset: 0 } };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (nativeErr) {
    try {
      scan(text);
    } catch (e) {
      if (e instanceof ScanError) {
        const { line, column } = locate(text, e.offset);
        return { ok: false, error: { message: e.message, line, column, offset: e.offset } };
      }
    }
    const msg = nativeErr instanceof Error ? nativeErr.message : "Invalid JSON.";
    return { ok: false, error: { message: msg, line: 1, column: 1, offset: 0 } };
  }
}

/** "Line 3, column 14: message" */
export function formatJsonError(e: JsonError): string {
  return `Line ${e.line}, column ${e.column}: ${e.message}`;
}

/** The source line containing the error plus a caret marker under the column. */
export function errorExcerpt(text: string, e: JsonError): { lineText: string; caret: string } {
  const lines = text.split(/\r\n|\r|\n/);
  const lineText = lines[e.line - 1] ?? "";
  const clipped = lineText.length > 200 ? lineText.slice(Math.max(0, e.column - 100), e.column + 100) : lineText;
  const caretCol = lineText.length > 200 ? Math.min(e.column - 1, 99) : e.column - 1;
  return { lineText: clipped, caret: " ".repeat(Math.max(0, caretCol)) + "^" };
}

export type JsonType = "object" | "array" | "string" | "integer" | "number" | "boolean" | "null";

export function jsonTypeOf(v: unknown): JsonType {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "boolean";
  return "object";
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Path helpers: segments → `user.items[2].id` (dot) and `/user/items/2/id` (JSON Pointer). */
export type PathSeg = string | number;

const IDENT = /^[A-Za-z_$][\w$]*$/;

export function toDotPath(segs: PathSeg[], root = "$"): string {
  let out = root;
  for (const s of segs) {
    if (typeof s === "number") out += `[${s}]`;
    else if (IDENT.test(s)) out += out === "" ? s : `.${s}`;
    else out += `[${JSON.stringify(s)}]`;
  }
  return out;
}

export function toPointer(segs: PathSeg[]): string {
  return segs.map((s) => "/" + String(s).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
}

export function pointerToSegs(ptr: string): PathSeg[] {
  if (!ptr) return [];
  return ptr
    .split("/")
    .slice(1)
    .map((s) => {
      const d = s.replace(/~1/g, "/").replace(/~0/g, "~");
      return /^(0|[1-9]\d*)$/.test(d) ? Number(d) : d;
    });
}

/** Short preview of a JSON value for reports. */
export function preview(v: unknown, max = 80): string {
  let s: string;
  try {
    s = v === undefined ? "undefined" : JSON.stringify(v);
  } catch {
    s = String(v);
  }
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}
