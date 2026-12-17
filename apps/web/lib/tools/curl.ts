/**
 * cURL command parsing and conversion to JavaScript fetch / Python requests.
 * Pure functions: no I/O, no network. Relative imports only (runs under tsx in scripts/).
 */

export class CurlSyntaxError extends Error {}

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

/** True when the input looks like a Windows cmd.exe command (caret escapes / caret line continuations). */
export function looksLikeCmd(input: string): boolean {
  return /\^\r?\n/.test(input) || /\^"/.test(input);
}

/**
 * Split a shell command into arguments.
 * POSIX rules: whitespace separates; '…' is literal; "…" allows \" \\ \$ \` escapes; $'…' supports ANSI-C escapes;
 * backslash outside quotes escapes the next character; backslash-newline is a line continuation.
 * Windows cmd rules (auto-detected): ^ escapes the next character and ^-newline continues the line; only "…" quotes.
 */
export function tokenizeShell(input: string): string[] {
  let src = input.replace(/\r\n?/g, "\n");
  const cmd = looksLikeCmd(src);
  if (cmd) {
    // Resolve caret escapes first: ^<newline> → space, ^x → x.
    let out = "";
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === "^" && i + 1 < src.length) {
        const n = src[i + 1];
        out += n === "\n" ? " " : n;
        i++;
      } else out += c;
    }
    src = out;
  }

  const tokens: string[] = [];
  let cur = "";
  let has = false; // distinguishes an empty quoted argument ('') from no argument
  let i = 0;
  const push = () => {
    if (has) tokens.push(cur);
    cur = "";
    has = false;
  };

  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n") {
      push();
      i++;
      continue;
    }
    if (c === "\\") {
      const n = src[i + 1];
      if (n === undefined) {
        i++;
        continue;
      }
      if (n === "\n") {
        i += 2; // line continuation
        continue;
      }
      if (cmd) {
        // In cmd, a backslash is literal unless it escapes a quote (MSVCRT argument rules).
        if (n === '"') {
          cur += '"';
          has = true;
          i += 2;
        } else {
          cur += "\\";
          has = true;
          i++;
        }
        continue;
      }
      cur += n;
      has = true;
      i += 2;
      continue;
    }
    if (c === "'" && !cmd) {
      const end = src.indexOf("'", i + 1);
      if (end === -1) throw new CurlSyntaxError("Unterminated single quote ('). Every opening quote needs a closing quote.");
      cur += src.slice(i + 1, end);
      has = true;
      i = end + 1;
      continue;
    }
    if (c === "$" && src[i + 1] === "'" && !cmd) {
      // ANSI-C quoting
      let j = i + 2;
      let val = "";
      let closed = false;
      while (j < src.length) {
        const d = src[j];
        if (d === "'") {
          closed = true;
          break;
        }
        if (d === "\\" && j + 1 < src.length) {
          const e = src[j + 1];
          const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v", "?": "?" };
          if (e in simple) {
            val += simple[e];
            j += 2;
            continue;
          }
          if (e === "x") {
            const m = /^[0-9a-fA-F]{1,2}/.exec(src.slice(j + 2));
            if (m) {
              val += String.fromCharCode(parseInt(m[0], 16));
              j += 2 + m[0].length;
              continue;
            }
          }
          if (e === "u" || e === "U") {
            const m = (e === "u" ? /^[0-9a-fA-F]{1,4}/ : /^[0-9a-fA-F]{1,8}/).exec(src.slice(j + 2));
            if (m) {
              const cp = parseInt(m[0], 16);
              val += cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
              j += 2 + m[0].length;
              continue;
            }
          }
          if (/[0-7]/.test(e)) {
            const m = /^[0-7]{1,3}/.exec(src.slice(j + 1))!;
            val += String.fromCharCode(parseInt(m[0], 8) & 0xff);
            j += 1 + m[0].length;
            continue;
          }
          val += "\\" + e;
          j += 2;
          continue;
        }
        val += d;
        j++;
      }
      if (!closed) throw new CurlSyntaxError("Unterminated $'…' quote.");
      cur += val;
      has = true;
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let closed = false;
      while (j < src.length) {
        const d = src[j];
        if (d === '"') {
          closed = true;
          break;
        }
        if (d === "\\" && j + 1 < src.length) {
          const e = src[j + 1];
          if (cmd) {
            if (e === '"' || e === "\\") {
              cur += e;
              j += 2;
              continue;
            }
          } else {
            if (e === "\n") {
              j += 2;
              continue;
            }
            if (e === '"' || e === "\\" || e === "$" || e === "`") {
              cur += e;
              j += 2;
              continue;
            }
          }
        }
        cur += d;
        j++;
      }
      if (!closed) throw new CurlSyntaxError('Unterminated double quote ("). Every opening quote needs a closing quote.');
      has = true;
      i = j + 1;
      continue;
    }
    cur += c;
    has = true;
    i++;
  }
  push();
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

export type FormPart = { name: string; value: string; file?: string; fromFile?: string; contentType?: string; filename?: string };

export type CurlBody =
  | { kind: "json"; raw: string; value: unknown }
  | { kind: "form"; raw: string; fields: [string, string][] | null }
  | { kind: "raw"; raw: string }
  | { kind: "file"; path: string; stripNewlines: boolean }
  | { kind: "multipart"; parts: FormPart[] };

export type CurlRequest = {
  url: string;
  method: string;
  /** Header name/value pairs in input order (later duplicates kept). */
  headers: [string, string][];
  body: CurlBody | null;
  auth: { user: string; password: string } | null;
  followRedirects: boolean;
  insecure: boolean;
  timeoutSeconds: number | null;
  compressed: boolean;
  /** Options that change the request but cannot be converted. */
  unsupported: string[];
  /** Output/display options that do not affect the request (e.g. -s, -v, -o). */
  ignored: string[];
  warnings: string[];
};

export type CurlParseResult = { ok: true; request: CurlRequest } | { ok: false; error: string };

type OptSpec = { name: string; arg: boolean; kind: "supported" | "ignored" | "unsupported" };

const SHORT: Record<string, OptSpec> = {
  X: { name: "request", arg: true, kind: "supported" },
  H: { name: "header", arg: true, kind: "supported" },
  d: { name: "data", arg: true, kind: "supported" },
  F: { name: "form", arg: true, kind: "supported" },
  u: { name: "user", arg: true, kind: "supported" },
  A: { name: "user-agent", arg: true, kind: "supported" },
  e: { name: "referer", arg: true, kind: "supported" },
  b: { name: "cookie", arg: true, kind: "supported" },
  L: { name: "location", arg: false, kind: "supported" },
  k: { name: "insecure", arg: false, kind: "supported" },
  I: { name: "head", arg: false, kind: "supported" },
  G: { name: "get", arg: false, kind: "supported" },
  m: { name: "max-time", arg: true, kind: "supported" },
  s: { name: "silent", arg: false, kind: "ignored" },
  S: { name: "show-error", arg: false, kind: "ignored" },
  v: { name: "verbose", arg: false, kind: "ignored" },
  i: { name: "include", arg: false, kind: "ignored" },
  f: { name: "fail", arg: false, kind: "ignored" },
  o: { name: "output", arg: true, kind: "ignored" },
  O: { name: "remote-name", arg: false, kind: "ignored" },
  w: { name: "write-out", arg: true, kind: "ignored" },
  D: { name: "dump-header", arg: true, kind: "ignored" },
  "#": { name: "progress-bar", arg: false, kind: "ignored" },
  N: { name: "no-buffer", arg: false, kind: "ignored" },
  x: { name: "proxy", arg: true, kind: "unsupported" },
  U: { name: "proxy-user", arg: true, kind: "unsupported" },
  E: { name: "cert", arg: true, kind: "unsupported" },
  T: { name: "upload-file", arg: true, kind: "unsupported" },
  c: { name: "cookie-jar", arg: true, kind: "unsupported" },
  r: { name: "range", arg: true, kind: "unsupported" },
  K: { name: "config", arg: true, kind: "unsupported" },
  "0": { name: "http1.0", arg: false, kind: "unsupported" },
  "4": { name: "ipv4", arg: false, kind: "unsupported" },
  "6": { name: "ipv6", arg: false, kind: "unsupported" },
  n: { name: "netrc", arg: false, kind: "unsupported" },
  j: { name: "junk-session-cookies", arg: false, kind: "unsupported" },
  z: { name: "time-cond", arg: true, kind: "unsupported" },
  Y: { name: "speed-limit", arg: true, kind: "unsupported" },
  y: { name: "speed-time", arg: true, kind: "unsupported" },
};

const LONG: Record<string, OptSpec> = {};
for (const s of Object.values(SHORT)) LONG[s.name] = s;
const extraLong: [string, boolean, OptSpec["kind"]][] = [
  ["data-raw", true, "supported"],
  ["data-binary", true, "supported"],
  ["data-ascii", true, "supported"],
  ["data-urlencode", true, "supported"],
  ["json", true, "supported"],
  ["form-string", true, "supported"],
  ["compressed", false, "supported"],
  ["url", true, "supported"],
  ["oauth2-bearer", true, "supported"],
  ["no-progress-meter", false, "ignored"],
  ["fail-with-body", false, "ignored"],
  ["remote-header-name", false, "ignored"],
  ["create-dirs", false, "ignored"],
  ["trace", true, "ignored"],
  ["trace-ascii", true, "ignored"],
  ["stderr", true, "ignored"],
  ["connect-timeout", true, "unsupported"],
  ["max-redirs", true, "unsupported"],
  ["retry", true, "unsupported"],
  ["retry-delay", true, "unsupported"],
  ["retry-max-time", true, "unsupported"],
  ["retry-all-errors", false, "unsupported"],
  ["resolve", true, "unsupported"],
  ["connect-to", true, "unsupported"],
  ["key", true, "unsupported"],
  ["cacert", true, "unsupported"],
  ["capath", true, "unsupported"],
  ["limit-rate", true, "unsupported"],
  ["interface", true, "unsupported"],
  ["aws-sigv4", true, "unsupported"],
  ["digest", false, "unsupported"],
  ["ntlm", false, "unsupported"],
  ["negotiate", false, "unsupported"],
  ["anyauth", false, "unsupported"],
  ["basic", false, "ignored"],
  ["http2", false, "unsupported"],
  ["http2-prior-knowledge", false, "unsupported"],
  ["http1.1", false, "unsupported"],
  ["http3", false, "unsupported"],
  ["tlsv1.2", false, "unsupported"],
  ["tlsv1.3", false, "unsupported"],
  ["unix-socket", true, "unsupported"],
  ["proxy-insecure", false, "unsupported"],
  ["path-as-is", false, "unsupported"],
  ["globoff", false, "ignored"],
  ["location-trusted", false, "unsupported"],
  ["post301", false, "unsupported"],
  ["post302", false, "unsupported"],
  ["post303", false, "unsupported"],
  ["raw", false, "unsupported"],
  ["tr-encoding", false, "unsupported"],
  ["variable", true, "unsupported"],
  ["expand-url", true, "unsupported"],
];
for (const [name, arg, kind] of extraLong) LONG[name] = { name, arg, kind };
// Aliases
LONG["referrer"] = LONG["referer"];
LONG["head"] = SHORT.I;
LONG["insecure"] = SHORT.k;

function hasHeader(headers: [string, string][], name: string): boolean {
  const n = name.toLowerCase();
  return headers.some(([k]) => k.toLowerCase() === n);
}
function getHeader(headers: [string, string][], name: string): string | undefined {
  const n = name.toLowerCase();
  for (let i = headers.length - 1; i >= 0; i--) if (headers[i][0].toLowerCase() === n) return headers[i][1];
  return undefined;
}

/** curl's --data-urlencode escaping: everything except unreserved characters is percent-encoded. */
export function curlEscape(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

type DataItem = { kind: "data" | "raw" | "binary" | "urlencode" | "json"; value: string };

export function parseCurl(input: string): CurlParseResult {
  let text = input.trim();
  if (!text) return { ok: false, error: "Paste a cURL command to convert." };
  // Strip a leading shell prompt such as "$ " or "> ".
  text = text.replace(/^(?:\$|>|PS [^>]*>)\s+/, "");

  let tokens: string[];
  try {
    tokens = tokenizeShell(text);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!tokens.length) return { ok: false, error: "Paste a cURL command to convert." };
  const first = tokens[0].replace(/\\/g, "/").split("/").pop()!.toLowerCase();
  if (first !== "curl" && first !== "curl.exe") {
    return { ok: false, error: `The command must start with "curl" (found "${tokens[0]}").` };
  }

  const urls: string[] = [];
  const headers: [string, string][] = [];
  const data: DataItem[] = [];
  const form: FormPart[] = [];
  const unsupported = new Set<string>();
  const ignored = new Set<string>();
  const warnings: string[] = [];
  let method: string | null = null;
  let auth: CurlRequest["auth"] = null;
  let follow = false;
  let insecure = false;
  let head = false;
  let get = false;
  let timeout: number | null = null;
  let compressed = false;
  let usedJson = false;

  const apply = (spec: OptSpec, display: string, value: string | undefined): string | null => {
    if (spec.kind === "ignored") {
      ignored.add(display);
      return null;
    }
    if (spec.kind === "unsupported") {
      unsupported.add(display);
      return null;
    }
    const v = value ?? "";
    switch (spec.name) {
      case "request":
        method = v.toUpperCase();
        break;
      case "header": {
        if (v.startsWith("@")) {
          unsupported.add(`${display} @file`);
          break;
        }
        const semi = /^([^:;\s]+);\s*$/.exec(v);
        if (semi) {
          headers.push([semi[1], ""]);
          break;
        }
        const idx = v.indexOf(":");
        if (idx <= 0) return `Header "${v}" is not in "Name: value" form.`;
        const name = v.slice(0, idx).trim();
        const val = v.slice(idx + 1).trim();
        if (!val) {
          // curl: "Name:" removes an internal header.
          for (let i = headers.length - 1; i >= 0; i--) if (headers[i][0].toLowerCase() === name.toLowerCase()) headers.splice(i, 1);
          warnings.push(`"${name}:" with no value tells curl to remove that header; it was left out of the generated code.`);
          break;
        }
        headers.push([name, val]);
        break;
      }
      case "data":
      case "data-ascii":
        data.push({ kind: "data", value: v });
        break;
      case "data-raw":
        data.push({ kind: "raw", value: v });
        break;
      case "data-binary":
        data.push({ kind: "binary", value: v });
        break;
      case "data-urlencode":
        data.push({ kind: "urlencode", value: v });
        break;
      case "json":
        data.push({ kind: "json", value: v });
        usedJson = true;
        break;
      case "form":
      case "form-string": {
        const eq = v.indexOf("=");
        if (eq <= 0) return `Form field "${v}" must be in "name=value" form.`;
        const name = v.slice(0, eq);
        let rest = v.slice(eq + 1);
        const part: FormPart = { name, value: rest };
        if (spec.name === "form") {
          // Strip ;type= and ;filename= modifiers (only for -F).
          const mods = /;(type|filename)=([^;]*)/g;
          let m: RegExpExecArray | null;
          let cut = -1;
          while ((m = mods.exec(rest))) {
            if (cut === -1) cut = m.index;
            if (m[1] === "type") part.contentType = m[2];
            else part.filename = m[2].replace(/^"|"$/g, "");
          }
          if (cut !== -1) rest = rest.slice(0, cut);
          if (rest.startsWith("@")) {
            part.file = rest.slice(1);
            part.value = "";
          } else if (rest.startsWith("<")) {
            part.fromFile = rest.slice(1);
            part.value = "";
          } else part.value = rest;
        }
        form.push(part);
        break;
      }
      case "user": {
        const idx = v.indexOf(":");
        if (idx === -1) {
          auth = { user: v, password: "" };
          warnings.push("-u was given a user name without a password; curl would prompt for it. The generated code uses an empty password.");
        } else auth = { user: v.slice(0, idx), password: v.slice(idx + 1) };
        break;
      }
      case "oauth2-bearer":
        headers.push(["Authorization", `Bearer ${v}`]);
        break;
      case "user-agent":
        headers.push(["User-Agent", v]);
        break;
      case "referer":
        headers.push(["Referer", v.replace(/;auto$/, "")]);
        break;
      case "cookie":
        if (v.includes("=")) headers.push(["Cookie", v]);
        else unsupported.add(`${display} <file> (reading cookies from a file)`);
        break;
      case "location":
        follow = true;
        break;
      case "insecure":
        insecure = true;
        break;
      case "head":
        head = true;
        break;
      case "get":
        get = true;
        break;
      case "max-time": {
        const n = Number(v);
        if (!Number.isFinite(n) || n <= 0) return `--max-time expects a positive number of seconds (got "${v}").`;
        timeout = n;
        break;
      }
      case "compressed":
        compressed = true;
        break;
      case "url":
        urls.push(v);
        break;
    }
    return null;
  };

  let endOfOptions = false;
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!endOfOptions && tok === "--") {
      endOfOptions = true;
      continue;
    }
    if (endOfOptions || !tok.startsWith("-") || tok === "-") {
      urls.push(tok);
      continue;
    }
    if (tok.startsWith("--")) {
      let name = tok.slice(2);
      let inline: string | undefined;
      const eq = name.indexOf("=");
      if (eq !== -1 && !LONG[name]) {
        inline = name.slice(eq + 1);
        name = name.slice(0, eq);
      }
      let negated = false;
      if (!LONG[name] && name.startsWith("no-") && LONG[name.slice(3)] && !LONG[name.slice(3)].arg) {
        negated = true;
        name = name.slice(3);
      }
      const spec = LONG[name];
      if (!spec) {
        unsupported.add(`--${name}`);
        continue;
      }
      if (negated) {
        if (name === "location") follow = false;
        else if (name === "insecure") insecure = false;
        else if (name === "compressed") compressed = false;
        continue;
      }
      let value = inline;
      if (spec.arg && value === undefined) {
        if (i + 1 >= tokens.length) return { ok: false, error: `Option --${name} needs a value.` };
        value = tokens[++i];
      }
      const err = apply(spec, `--${name}`, value);
      if (err) return { ok: false, error: err };
      continue;
    }
    // Short option cluster, e.g. -sSL, -XPOST, -HAccept:x
    const cluster = tok.slice(1);
    for (let j = 0; j < cluster.length; j++) {
      const ch = cluster[j];
      const spec = SHORT[ch];
      if (!spec) {
        unsupported.add(`-${ch}`);
        continue;
      }
      if (spec.arg) {
        let value = cluster.slice(j + 1);
        if (!value) {
          if (i + 1 >= tokens.length) return { ok: false, error: `Option -${ch} (--${spec.name}) needs a value.` };
          value = tokens[++i];
        }
        const err = apply(spec, `-${ch}`, value);
        if (err) return { ok: false, error: err };
        break;
      }
      const err = apply(spec, `-${ch}`, undefined);
      if (err) return { ok: false, error: err };
    }
  }

  if (!urls.length) return { ok: false, error: "No URL found. Add the URL, for example curl https://api.example.com/health." };
  let url = urls[0];
  if (urls.length > 1) warnings.push(`curl was given ${urls.length} URLs; only the first one (${url}) was converted.`);
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    url = `http://${url}`;
    warnings.push(`The URL has no scheme, so curl assumes http://. Consider using https:// in your code.`);
  }
  if (/[[\]{}]/.test(url.replace(/^\w+:\/\/\[[^\]]*\]/, ""))) {
    warnings.push("The URL contains [ ] or { }, which curl treats as URL globbing patterns. The URL was converted literally.");
  }

  // Body assembly
  let body: CurlBody | null = null;
  if (form.length && data.length) return { ok: false, error: "curl cannot combine -F (multipart form) with -d/--data options in one request." };

  if (usedJson) {
    if (!hasHeader(headers, "Content-Type")) headers.push(["Content-Type", "application/json"]);
    if (!hasHeader(headers, "Accept")) headers.push(["Accept", "application/json"]);
  }

  if (form.length) {
    body = { kind: "multipart", parts: form };
  } else if (data.length) {
    const fileItem = data.find((d) => (d.kind === "data" || d.kind === "binary" || d.kind === "json") && d.value.startsWith("@"));
    if (fileItem && data.length === 1 && !get) {
      body = { kind: "file", path: fileItem.value.slice(1), stripNewlines: fileItem.kind === "data" };
    } else {
      if (fileItem) unsupported.add("@file data combined with other data options");
      const pieces = data.map((d) => {
        if (d.kind === "urlencode") {
          const v = d.value;
          if (v.startsWith("@") || /^[^=]+@/.test(v.split("=")[0] ?? "")) {
            unsupported.add("--data-urlencode with @file");
            return v;
          }
          const eq = v.indexOf("=");
          if (eq === -1) return curlEscape(v);
          if (eq === 0) return curlEscape(v.slice(1));
          return `${v.slice(0, eq)}=${curlEscape(v.slice(eq + 1))}`;
        }
        if (d.kind === "data") return d.value.replace(/[\r\n]/g, "");
        return d.value;
      });
      // --json pieces are concatenated without "&"; everything else is joined with "&" like curl.
      const raw = usedJson && data.every((d) => d.kind === "json") ? pieces.join("") : pieces.join("&");

      if (get) {
        url += (url.includes("?") ? "&" : "?") + raw;
      } else {
        const ct = getHeader(headers, "Content-Type");
        let parsed: unknown = undefined;
        let isJson = false;
        try {
          parsed = JSON.parse(raw);
          isJson = true;
        } catch {
          /* not JSON */
        }
        const ctIsJson = !!ct && /(^|\/|\+)json\b/i.test(ct);
        if (isJson && (ctIsJson || (!ct && parsed !== null && typeof parsed === "object"))) {
          if (!ct) {
            warnings.push(
              "The body is JSON but no Content-Type was set, so curl would send it as application/x-www-form-urlencoded. The generated code sends it as application/json, which is almost always what the API expects.",
            );
            headers.push(["Content-Type", "application/json"]);
          }
          body = { kind: "json", raw, value: parsed };
        } else if (ctIsJson) {
          warnings.push("Content-Type says JSON but the body is not valid JSON; it is sent as a plain string.");
          body = { kind: "raw", raw };
        } else if (!ct || /application\/x-www-form-urlencoded/i.test(ct)) {
          if (!ct) headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
          body = { kind: "form", raw, fields: parseFormFields(raw) };
        } else {
          body = { kind: "raw", raw };
        }
      }
    }
  }

  let m: string;
  if (method) m = method;
  else if (head) m = "HEAD";
  else if (get) m = "GET";
  else if (body) m = "POST";
  else m = "GET";
  if (head && method && method !== "HEAD") warnings.push(`-I asks for a HEAD request but -X ${method} overrides the method.`);
  if (body && (m === "GET" || m === "HEAD")) warnings.push(`A ${m} request with a body is unusual and fetch rejects it; consider -G to send data as query parameters.`);

  if (follow && m === "HEAD") {
    /* python needs allow_redirects=True for HEAD: handled by the generator */
  }

  return {
    ok: true,
    request: {
      url,
      method: m,
      headers,
      body,
      auth,
      followRedirects: follow,
      insecure,
      timeoutSeconds: timeout,
      compressed,
      unsupported: [...unsupported],
      ignored: [...ignored],
      warnings,
    },
  };
}

function parseFormFields(raw: string): [string, string][] | null {
  if (!raw) return null;
  const out: [string, string][] = [];
  for (const part of raw.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq <= 0) return null;
    try {
      out.push([decodeURIComponent(part.slice(0, eq).replace(/\+/g, " ")), decodeURIComponent(part.slice(eq + 1).replace(/\+/g, " "))]);
    } catch {
      return null;
    }
  }
  return out.length ? out : null;
}

/* ------------------------------------------------------------------ */
/* Generators                                                          */
/* ------------------------------------------------------------------ */

export type ConversionResult =
  | { ok: true; code: string; request: CurlRequest; unsupported: string[]; ignored: string[]; warnings: string[] }
  | { ok: false; error: string };

/** JavaScript string literal (double-quoted). JSON.stringify output is a valid JS string literal. */
export function jsString(s: string): string {
  return JSON.stringify(s);
}

/** Python string literal (double-quoted, escapes control characters). */
export function pyString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (cp < 0x20 || cp === 0x7f) out += "\\x" + cp.toString(16).padStart(2, "0");
    else if (cp === 0x2028 || cp === 0x2029) out += "\\u" + cp.toString(16);
    else out += ch;
  }
  return out + '"';
}

/** Render a JSON value as a Python literal (dict/list/str/int/float/True/False/None). */
export function pyLiteral(value: unknown, indent = 0, step = 4): string {
  const pad = " ".repeat(indent + step);
  const end = " ".repeat(indent);
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "None";
    return Number.isInteger(value) && Math.abs(value) < 1e21 ? String(value) : String(value).replace(/^(-?\d+)e/, "$1.0e");
  }
  if (typeof value === "string") return pyString(value);
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    return `[\n${value.map((v) => pad + pyLiteral(v, indent + step, step)).join(",\n")},\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return "{}";
  return `{\n${entries.map(([k, v]) => `${pad}${pyString(k)}: ${pyLiteral(v, indent + step, step)}`).join(",\n")},\n${end}}`;
}

function indentRest(s: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return s.split("\n").map((l, i) => (i === 0 ? l : pad + l)).join("\n");
}

/** Merge duplicate header names (case-insensitive) the way HTTP allows: comma-joined. */
function mergedHeaders(req: CurlRequest, warnings: string[], drop: (name: string) => boolean): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of req.headers) {
    if (drop(k)) continue;
    const existing = out.find(([n]) => n.toLowerCase() === k.toLowerCase());
    if (existing) {
      if (k.toLowerCase() === "cookie") existing[1] += `; ${v}`;
      else existing[1] += `, ${v}`;
      warnings.push(`The ${k} header was given more than once; the values were combined into one header.`);
    } else out.push([k, v]);
  }
  return out;
}

const FORBIDDEN_BROWSER = ["cookie", "referer", "host", "content-length", "accept-encoding", "connection", "origin"];

function commonWarnings(req: CurlRequest): string[] {
  const w = [...req.warnings];
  if (!req.followRedirects && req.method !== "HEAD")
    w.push("Without -L curl does not follow redirects, but fetch and requests follow them by default.");
  return w;
}

export function curlToFetch(input: string): ConversionResult {
  const parsed = parseCurl(input);
  if (!parsed.ok) return parsed;
  const req = parsed.request;
  const warnings = commonWarnings(req);
  const pre: string[] = [];
  const opts: string[] = [];

  const isMultipart = req.body?.kind === "multipart";
  const headers = mergedHeaders(req, warnings, (n) => {
    if (isMultipart && n.toLowerCase() === "content-type") {
      warnings.push("The multipart Content-Type header was removed: fetch sets it (with the boundary) automatically for FormData bodies.");
      return true;
    }
    return false;
  });

  if (req.method !== "GET") opts.push(`method: ${jsString(req.method)},`);

  const headerLines = headers.map(([k, v]) => `    ${jsString(k)}: ${jsString(v)},`);
  if (req.auth) {
    const cred = `${req.auth.user}:${req.auth.password}`;
    headerLines.push(`    // Basic auth from -u. btoa() only accepts Latin-1 text; in Node.js you can use Buffer.from(...).toString("base64").`);
    headerLines.push(`    "Authorization": "Basic " + btoa(${jsString(cred)}),`);
  }
  if (headerLines.length) opts.push(`headers: {\n${headerLines.join("\n")}\n  },`);

  const forbidden = headers.map(([k]) => k).filter((k) => FORBIDDEN_BROWSER.includes(k.toLowerCase()));
  if (forbidden.length)
    warnings.push(
      `Browsers do not let scripts set ${forbidden.join(", ")}: fetch silently drops ${forbidden.length > 1 ? "these headers" : "this header"} in a browser. Node.js sends ${forbidden.length > 1 ? "them" : "it"}.`,
    );

  const b = req.body;
  if (b) {
    if (b.kind === "json") {
      opts.push(`body: JSON.stringify(${indentRest(JSON.stringify(b.value, null, 2), 2)}),`);
    } else if (b.kind === "form") {
      if (b.fields) {
        const lines = b.fields.map(([k, v]) => `    ${jsString(k)}: ${jsString(v)},`);
        opts.push(`body: new URLSearchParams({\n${lines.join("\n")}\n  }),`);
        if (new Set(b.fields.map(([k]) => k)).size !== b.fields.length) {
          opts.pop();
          opts.push(`body: ${jsString(b.raw)},`);
        }
      } else opts.push(`body: ${jsString(b.raw)},`);
    } else if (b.kind === "raw") {
      opts.push(`body: ${jsString(b.raw)},`);
    } else if (b.kind === "file") {
      pre.push(`// curl read the request body from the file ${jsString(b.path)}. Node.js shown; in a browser pass a File or Blob instead.`);
      pre.push(`import { readFile } from "node:fs/promises";`);
      pre.push(`const body = await readFile(${jsString(b.path)}${b.stripNewlines ? ', "utf8"' : ""});`);
      pre.push("");
      opts.push(b.stripNewlines ? `body: body.replace(/[\\r\\n]/g, ""), // -d strips newlines from file data` : "body,");
    } else if (b.kind === "multipart") {
      pre.push("const form = new FormData();");
      for (const p of b.parts) {
        if (p.file !== undefined) {
          const fname = p.filename ?? p.file.split(/[\\/]/).pop() ?? p.file;
          const type = p.contentType ? `, { type: ${jsString(p.contentType)} }` : "";
          pre.push(`// ${jsString(p.name)} was uploaded from the local file ${jsString(p.file)}: replace the Blob with real file contents.`);
          pre.push(`form.append(${jsString(p.name)}, new Blob([/* contents of ${p.file.replace(/\*\//g, "* /")} */]${type}), ${jsString(fname)});`);
        } else if (p.fromFile !== undefined) {
          pre.push(`// curl read the value of ${jsString(p.name)} from the file ${jsString(p.fromFile)}.`);
          pre.push(`form.append(${jsString(p.name)}, "" /* contents of ${p.fromFile.replace(/\*\//g, "* /")} */);`);
        } else {
          pre.push(`form.append(${jsString(p.name)}, ${jsString(p.value)});`);
        }
      }
      pre.push("");
      opts.push("body: form,");
    }
  }

  if (req.timeoutSeconds !== null) opts.push(`signal: AbortSignal.timeout(${Math.round(req.timeoutSeconds * 1000)}),`);
  if (req.followRedirects) warnings.push("-L: fetch follows redirects by default, so no extra option is needed.");
  if (req.insecure)
    warnings.push(
      "-k/--insecure has no fetch equivalent: browsers always verify TLS certificates. In Node.js, a custom undici Agent with connect: { rejectUnauthorized: false } can disable it for local testing only.",
    );
  if (req.compressed) warnings.push("--compressed: fetch negotiates and decompresses gzip/deflate/br automatically.");

  const acceptsJson = /json/i.test(headers.find(([k]) => k.toLowerCase() === "accept")?.[1] ?? "");
  const lines: string[] = [...pre];
  const call = opts.length
    ? `const response = await fetch(${jsString(req.url)}, {\n${opts.map((o) => "  " + o).join("\n")}\n});`
    : `const response = await fetch(${jsString(req.url)});`;
  lines.push(call, "");
  if (req.method === "HEAD") {
    lines.push("console.log(response.status, Object.fromEntries(response.headers));");
  } else if (acceptsJson) {
    lines.push("if (!response.ok) {", "  throw new Error(`Request failed with HTTP ${response.status}`);", "}", "const data = await response.json();", "console.log(data);");
  } else {
    lines.push("const text = await response.text();", "console.log(response.status, text);");
  }

  return { ok: true, code: lines.join("\n") + "\n", request: req, unsupported: req.unsupported, ignored: req.ignored, warnings };
}

const PY_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export function curlToPython(input: string): ConversionResult {
  const parsed = parseCurl(input);
  if (!parsed.ok) return parsed;
  const req = parsed.request;
  const warnings = commonWarnings(req);
  const lines: string[] = ["import requests", ""];
  const args: string[] = ["url"];

  const isMultipart = req.body?.kind === "multipart";
  const headers = mergedHeaders(req, warnings, (n) => {
    const l = n.toLowerCase();
    if (isMultipart && l === "content-type") {
      warnings.push("The multipart Content-Type header was removed: requests sets it (with the boundary) automatically when files= or multipart data is used.");
      return true;
    }
    if (req.body?.kind === "json" && l === "content-type" && /^application\/json\s*$/i.test(req.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "")) {
      return true; // json= sets this exact header
    }
    return false;
  });

  lines.push(`url = ${pyString(req.url)}`);
  if (headers.length) {
    lines.push(`headers = {\n${headers.map(([k, v]) => `    ${pyString(k)}: ${pyString(v)},`).join("\n")}\n}`);
    args.push("headers=headers");
  }

  const b = req.body;
  if (b) {
    if (b.kind === "json") {
      lines.push(`payload = ${pyLiteral(b.value)}`);
      args.push("json=payload");
    } else if (b.kind === "form") {
      if (b.fields && new Set(b.fields.map(([k]) => k)).size === b.fields.length) {
        lines.push(`data = {\n${b.fields.map(([k, v]) => `    ${pyString(k)}: ${pyString(v)},`).join("\n")}\n}`);
      } else if (b.fields) {
        lines.push(`data = [\n${b.fields.map(([k, v]) => `    (${pyString(k)}, ${pyString(v)}),`).join("\n")}\n]`);
      } else {
        lines.push(`data = ${pyString(b.raw)}`);
      }
      args.push("data=data");
    } else if (b.kind === "raw") {
      lines.push(`data = ${pyString(b.raw)}`);
      args.push(`data=data${/[^\x00-\x7f]/.test(b.raw) ? '.encode("utf-8")' : ""}`);
    } else if (b.kind === "file") {
      lines.push(`# curl read the request body from the file ${pyString(b.path)}`);
      lines.push(`with open(${pyString(b.path)}, "rb") as f:`);
      lines.push(b.stripNewlines ? `    data = f.read().replace(b"\\r", b"").replace(b"\\n", b"")  # -d strips newlines` : "    data = f.read()");
      args.push("data=data");
    } else if (b.kind === "multipart") {
      // Every -F field goes into files= so requests sends multipart/form-data like curl.
      // Plain fields use (None, value): no filename, just a form field.
      const entries = b.parts.map((p) => {
        if (p.file !== undefined) {
          const fname = p.filename ?? p.file.split(/[\\/]/).pop() ?? p.file;
          const open = `open(${pyString(p.file)}, "rb")`;
          return p.contentType || p.filename
            ? `    ${pyString(p.name)}: (${pyString(fname)}, ${open}${p.contentType ? `, ${pyString(p.contentType)}` : ""}),`
            : `    ${pyString(p.name)}: ${open},`;
        }
        const value = p.fromFile !== undefined ? `open(${pyString(p.fromFile)}).read()` : pyString(p.value);
        return `    ${pyString(p.name)}: (None, ${value}${p.contentType ? `, ${pyString(p.contentType)}` : ""}),`;
      });
      if (new Set(b.parts.map((p) => p.name)).size !== b.parts.length) {
        lines.push(`files = [\n${entries.map((e) => e.replace(/^(\s+)("(?:[^"\\]|\\.)*"): (.*),$/, "$1($2, $3),")).join("\n")}\n]`);
      } else {
        lines.push(`files = {\n${entries.join("\n")}\n}`);
      }
      args.push("files=files");
    }
  }

  if (req.auth) args.push(`auth=(${pyString(req.auth.user)}, ${pyString(req.auth.password)})`);
  if (req.timeoutSeconds !== null) args.push(`timeout=${req.timeoutSeconds}`);
  else warnings.push("requests has no default timeout; the generated code uses timeout=30 so a stalled server cannot hang your program.");
  if (req.timeoutSeconds === null) args.push("timeout=30");
  if (req.followRedirects && req.method === "HEAD") args.push("allow_redirects=True");
  else if (req.followRedirects) warnings.push("-L: requests follows redirects by default (except for HEAD), so no extra option is needed.");
  if (req.insecure) {
    args.push("verify=False");
    warnings.push("-k/--insecure became verify=False, which disables TLS certificate checks. Use it for local testing only.");
  }
  if (req.compressed) warnings.push("--compressed: requests sends Accept-Encoding: gzip, deflate and decompresses responses automatically.");

  lines.push("");
  const fn = PY_METHODS.has(req.method) ? `requests.${req.method.toLowerCase()}(` : `requests.request(${pyString(req.method)}, `;
  const oneLine = `response = ${fn}${args.join(", ")})`;
  if (oneLine.length <= 88) lines.push(oneLine);
  else lines.push(`response = ${fn}\n${args.map((a) => `    ${a},`).join("\n")}\n)`);
  lines.push("");
  lines.push("print(response.status_code)");
  if (req.method === "HEAD") lines.push("print(dict(response.headers))");
  else lines.push("print(response.text)");

  return { ok: true, code: lines.join("\n") + "\n", request: req, unsupported: req.unsupported, ignored: req.ignored, warnings };
}
