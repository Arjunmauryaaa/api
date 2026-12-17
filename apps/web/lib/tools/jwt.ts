/**
 * JWT decoding (no signature verification). Pure functions; runs in the browser and under tsx.
 */

export type JwtTimeClaim = {
  claim: "exp" | "iat" | "nbf";
  label: string;
  value: number;
  date: Date;
};

export type JwtStatus =
  | { kind: "expired"; text: string }
  | { kind: "not-yet-valid"; text: string }
  | { kind: "valid"; text: string }
  | { kind: "no-expiry"; text: string };

export type DecodedJwt = {
  parts: { header: string; payload: string; signature: string };
  header: Record<string, unknown>;
  payload: unknown;
  times: JwtTimeClaim[];
  status: JwtStatus;
  warnings: string[];
};

export type JwtResult = { ok: true; jwt: DecodedJwt } | { ok: false; error: string };

export class Base64UrlError extends Error {}

/** Decode base64url (also accepts standard base64 and missing padding) to bytes. */
export function base64UrlToBytes(input: string): Uint8Array {
  const s = input.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(s)) {
    const bad = s.match(/[^A-Za-z0-9+/]/)?.[0] ?? "";
    throw new Base64UrlError(`contains "${bad}", which is not a base64url character`);
  }
  if (s.length % 4 === 1) throw new Base64UrlError("has an impossible length for base64url (one character too many or too few)");
  const padded = s + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function base64UrlDecodeUtf8(input: string): string {
  const bytes = base64UrlToBytes(input);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Base64UrlError("does not decode to valid UTF-8 text");
  }
}

/** Human duration such as "2 h 14 min", "3 days 4 h", "45 s". */
export function formatDuration(ms: number): string {
  const sec = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return h ? `${d} day${d > 1 ? "s" : ""} ${h} h` : `${d} day${d > 1 ? "s" : ""}`;
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return `${m} min`;
  return `${s} s`;
}

const TIME_LABELS: Record<JwtTimeClaim["claim"], string> = {
  exp: "Expires (exp)",
  iat: "Issued at (iat)",
  nbf: "Not before (nbf)",
};

export function decodeJwt(token: string, now: Date = new Date()): JwtResult {
  let t = token.trim();
  if (!t) return { ok: false, error: "Paste a JSON Web Token to decode." };
  t = t.replace(/^Bearer\s+/i, "").replace(/\s+/g, "");
  const parts = t.split(".");
  if (parts.length === 5)
    return { ok: false, error: "This token has 5 parts, so it is an encrypted JWE, not a signed JWT. Its payload cannot be read without the decryption key." };
  if (parts.length !== 3)
    return { ok: false, error: `A JWT has 3 parts separated by dots (header.payload.signature); this input has ${parts.length}.` };
  const [h, p, sig] = parts;
  if (!h) return { ok: false, error: "The header part (before the first dot) is empty." };
  if (!p) return { ok: false, error: "The payload part (between the dots) is empty." };

  let headerText: string;
  try {
    headerText = base64UrlDecodeUtf8(h);
  } catch (e) {
    return { ok: false, error: `The header ${(e as Error).message}.` };
  }
  let header: unknown;
  try {
    header = JSON.parse(headerText);
  } catch {
    return { ok: false, error: "The header decodes, but it is not valid JSON." };
  }
  if (!header || typeof header !== "object" || Array.isArray(header))
    return { ok: false, error: "The header must be a JSON object." };

  let payloadText: string;
  try {
    payloadText = base64UrlDecodeUtf8(p);
  } catch (e) {
    return { ok: false, error: `The payload ${(e as Error).message}.` };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    return { ok: false, error: "The payload decodes, but it is not valid JSON. (Some tokens carry non-JSON payloads; this tool only reads JWT claim sets.)" };
  }

  const warnings: string[] = [];
  const hdr = header as Record<string, unknown>;
  if (typeof hdr.alg === "string" && hdr.alg.toLowerCase() === "none")
    warnings.push('The header says alg "none": the token is unsigned. Servers must never accept unsigned tokens.');
  if (!sig && hdr.alg && String(hdr.alg).toLowerCase() !== "none") warnings.push("The signature part is empty.");

  const times: JwtTimeClaim[] = [];
  const claims = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  for (const c of ["exp", "nbf", "iat"] as const) {
    const v = claims[c];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      warnings.push(`"${c}" should be a number of seconds since 1970-01-01 UTC, but it is ${JSON.stringify(v)}.`);
      continue;
    }
    if (v > 1e11) warnings.push(`"${c}" looks like milliseconds; JWT times must be in seconds, so the date below may be far in the future.`);
    times.push({ claim: c, label: TIME_LABELS[c], value: v, date: new Date(v * 1000) });
  }

  const nowMs = now.getTime();
  const exp = times.find((x) => x.claim === "exp");
  const nbf = times.find((x) => x.claim === "nbf");
  let status: JwtStatus;
  if (exp && exp.date.getTime() <= nowMs) status = { kind: "expired", text: `Expired ${formatDuration(nowMs - exp.date.getTime())} ago` };
  else if (nbf && nbf.date.getTime() > nowMs) status = { kind: "not-yet-valid", text: `Not valid yet: becomes valid in ${formatDuration(nbf.date.getTime() - nowMs)}` };
  else if (exp) status = { kind: "valid", text: `Not expired: valid for ${formatDuration(exp.date.getTime() - nowMs)}` };
  else status = { kind: "no-expiry", text: "No exp claim: this token does not expire by itself" };

  return {
    ok: true,
    jwt: { parts: { header: h, payload: p, signature: sig }, header: hdr, payload, times, status, warnings },
  };
}

/** Registered claims with a short explanation, used to annotate the payload. */
export const REGISTERED_CLAIMS: Record<string, string> = {
  iss: "Issuer: who created and signed the token",
  sub: "Subject: who the token is about (usually a user ID)",
  aud: "Audience: who the token is intended for",
  exp: "Expiration time (seconds since 1970-01-01 UTC)",
  nbf: "Not valid before (seconds since 1970-01-01 UTC)",
  iat: "Issued at (seconds since 1970-01-01 UTC)",
  jti: "JWT ID: unique identifier for this token",
};
