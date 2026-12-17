/**
 * Standard 5-field cron: validation, plain-English description and next run times.
 * Validation and description are our own code; run times come from cron-parser v5.
 * Relative imports only (runs under tsx in scripts/).
 */
// Deep import avoids cron-parser's index, which also exports a file parser that requires "fs".
import { CronExpressionParser } from "cron-parser/dist/CronExpressionParser.js";

export type FieldName = "minute" | "hour" | "dayOfMonth" | "month" | "dayOfWeek";

type FieldDef = { name: FieldName; label: string; min: number; max: number; names?: string[] };

export const FIELDS: FieldDef[] = [
  { name: "minute", label: "Minute", min: 0, max: 59 },
  { name: "hour", label: "Hour", min: 0, max: 23 },
  { name: "dayOfMonth", label: "Day-of-month", min: 1, max: 31 },
  { name: "month", label: "Month", min: 1, max: 12, names: ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] },
  { name: "dayOfWeek", label: "Day-of-week", min: 0, max: 7, names: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] },
];

export const MACROS: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** One comma-separated item of a field. */
export type CronItem =
  | { type: "all"; step: number } // * or */n
  | { type: "value"; value: number }
  | { type: "range"; from: number; to: number; step: number } // a-b or a-b/n
  | { type: "from"; from: number; step: number }; // a/n (a through max, every n)

export type ParsedField = {
  name: FieldName;
  raw: string;
  items: CronItem[];
  /** Sorted, de-duplicated values (day-of-week 7 normalised to 0). */
  values: number[];
  /** True when the field is exactly "*" or "?" (every value, step 1). */
  wildcard: boolean;
};

export type CronParseResult =
  | { ok: true; expression: string; normalized: string; macro: string | null; fields: Record<FieldName, ParsedField> }
  | { ok: false; error: string; field?: FieldName };

class FieldError extends Error {
  constructor(
    message: string,
    public field: FieldName,
  ) {
    super(message);
  }
}

function parseValue(token: string, def: FieldDef): number {
  if (/^\d+$/.test(token)) {
    const n = parseInt(token, 10);
    if (n < def.min || n > def.max) {
      throw new FieldError(`${def.label} value ${n} is out of range ${def.min}–${def.max}.`, def.name);
    }
    return n;
  }
  if (def.names) {
    const idx = def.names.indexOf(token.toUpperCase());
    if (idx !== -1) return def.name === "month" ? idx + 1 : idx;
    throw new FieldError(
      `"${token}" is not a valid ${def.label.toLowerCase()} value. Use ${def.min}–${def.max} or ${def.names[0]}–${def.names[def.names.length - 1]}.`,
      def.name,
    );
  }
  if (/^[LW#]|[LW#]$|#/.test(token.toUpperCase())) {
    throw new FieldError(`"${token}" uses L, W or #. These are non-standard extensions (last day, nearest weekday, nth weekday) that standard 5-field cron does not support.`, def.name);
  }
  throw new FieldError(`"${token}" is not a valid ${def.label.toLowerCase()} value. Use a number from ${def.min} to ${def.max}.`, def.name);
}

function parseStep(token: string, def: FieldDef): number {
  if (!/^\d+$/.test(token)) throw new FieldError(`${def.label} step "/${token}" must be a whole number.`, def.name);
  const n = parseInt(token, 10);
  if (n === 0) throw new FieldError(`${def.label} step cannot be 0.`, def.name);
  if (n > def.max - def.min + 1 && def.name !== "dayOfWeek")
    throw new FieldError(`${def.label} step ${n} is larger than the field's range (${def.min}–${def.max}).`, def.name);
  return n;
}

function expandItem(item: CronItem, def: FieldDef): number[] {
  const out: number[] = [];
  const max = def.name === "dayOfWeek" ? 6 : def.max;
  if (item.type === "value") return [item.value];
  if (item.type === "all") for (let v = def.min; v <= max; v += item.step) out.push(v);
  else if (item.type === "range") for (let v = item.from; v <= item.to; v += item.step) out.push(v);
  else for (let v = item.from; v <= max; v += item.step) out.push(v);
  return out;
}

export function parseField(raw: string, def: FieldDef): ParsedField {
  if (raw === "") throw new FieldError(`${def.label} field is empty.`, def.name);
  const items: CronItem[] = [];
  for (const part of raw.split(",")) {
    if (part === "") throw new FieldError(`${def.label} field "${raw}" has an empty item in its list (check for doubled or trailing commas).`, def.name);
    const [base, stepTok, extra] = part.split("/");
    if (extra !== undefined) throw new FieldError(`${def.label} item "${part}" has more than one "/".`, def.name);
    const step = stepTok === undefined ? 1 : parseStep(stepTok, def);
    if (base === "*" || (base === "?" && (def.name === "dayOfMonth" || def.name === "dayOfWeek"))) {
      items.push({ type: "all", step });
      continue;
    }
    if (base === "?") throw new FieldError(`"?" is only allowed in the day-of-month and day-of-week fields.`, def.name);
    if (base === "") throw new FieldError(`${def.label} item "${part}" is missing a value before "/".`, def.name);
    const dash = base.indexOf("-");
    if (dash !== -1) {
      const a = base.slice(0, dash);
      const b = base.slice(dash + 1);
      if (!a || !b) throw new FieldError(`${def.label} range "${base}" needs a start and an end, like 1-5.`, def.name);
      const from = parseValue(a, def);
      let to = parseValue(b, def);
      if (def.name === "dayOfWeek" && to === 7 && from > 0) to = 7;
      if (from > to) throw new FieldError(`${def.label} range ${a}-${b} is reversed: the start must not be after the end.`, def.name);
      items.push({ type: "range", from, to, step });
      continue;
    }
    const v = parseValue(base, def);
    items.push(stepTok === undefined ? { type: "value", value: v } : { type: "from", from: v, step });
  }
  const set = new Set<number>();
  for (const it of items) for (const v of expandItem(it, def)) set.add(def.name === "dayOfWeek" && v === 7 ? 0 : v);
  // A dow range ending at 7 (e.g. 5-7) includes Sunday.
  if (def.name === "dayOfWeek") for (const it of items) if (it.type === "range" && it.to === 7) set.add(0);
  const values = [...set].sort((x, y) => x - y);
  const wildcard = items.length === 1 && items[0].type === "all" && items[0].step === 1;
  return { name: def.name, raw, items, values, wildcard };
}

export function parseCron(expression: string): CronParseResult {
  const expr = expression.trim().replace(/\s+/g, " ");
  if (!expr) return { ok: false, error: "Enter a cron expression, for example */5 * * * *." };
  let normalized = expr;
  let macro: string | null = null;
  if (expr.startsWith("@")) {
    const m = MACROS[expr.toLowerCase()];
    if (!m) {
      if (expr.toLowerCase() === "@reboot") return { ok: false, error: "@reboot runs once at system start-up; it is not a time schedule, so there are no run times to show." };
      return { ok: false, error: `Unknown macro "${expr}". Supported: @hourly, @daily, @midnight, @weekly, @monthly, @yearly, @annually.` };
    }
    macro = expr.toLowerCase();
    normalized = m;
  }
  const parts = normalized.split(" ");
  if (parts.length !== 5) {
    return {
      ok: false,
      error:
        parts.length === 6 || parts.length === 7
          ? `Expected 5 fields (minute hour day-of-month month day-of-week) but found ${parts.length}. Seconds and year fields are not part of standard cron.`
          : `Expected 5 fields (minute hour day-of-month month day-of-week) but found ${parts.length}.`,
    };
  }
  try {
    const fields = {} as Record<FieldName, ParsedField>;
    FIELDS.forEach((def, i) => {
      fields[def.name] = parseField(parts[i], def);
    });
    // Impossible dates, e.g. 30 or 31 February.
    const dom = fields.dayOfMonth;
    const mon = fields.month;
    if (!dom.wildcard && !mon.wildcard && fields.dayOfWeek.wildcard) {
      const maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      const possible = mon.values.some((m) => dom.values.some((d) => d <= maxDays[m - 1]));
      if (!possible) return { ok: false, error: "This schedule can never run: none of the selected months has the selected day-of-month.", field: "dayOfMonth" };
    }
    return { ok: true, expression: expr, normalized, macro, fields };
  } catch (e) {
    if (e instanceof FieldError) return { ok: false, error: e.message, field: e.field };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/* ------------------------------------------------------------------ */
/* Description                                                         */
/* ------------------------------------------------------------------ */

const pad2 = (n: number) => String(n).padStart(2, "0");
const hhmm = (h: number, m: number) => `${pad2(h)}:${pad2(m)}`;

export function joinList(items: string[], conj = "and"): string {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} ${conj} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} ${conj} ${items[items.length - 1]}`;
}

export function ordinal(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** True if every item is a plain value (no ranges or steps). */
const onlyValues = (f: ParsedField) => f.items.every((i) => i.type === "value");

function describeMinutes(f: ParsedField): string {
  if (f.wildcard) return "Every minute";
  if (f.items.length === 1) {
    const it = f.items[0];
    if (it.type === "all") return `Every ${it.step} minutes`;
    if (it.type === "range")
      return it.step === 1 ? `Every minute from minute ${it.from} through ${it.to}` : `Every ${it.step} minutes from minute ${it.from} through ${it.to}`;
    if (it.type === "from") return `Every ${it.step} minutes starting at minute ${it.from}`;
  }
  return `At minute${f.values.length > 1 ? "s" : ""} ${joinList(f.values.map(String))}`;
}

function describeHours(f: ParsedField): string {
  if (f.wildcard) return "";
  if (f.items.length === 1) {
    const it = f.items[0];
    if (it.type === "all") return `every ${it.step} hours`;
    if (it.type === "range")
      return it.step === 1
        ? `between ${hhmm(it.from, 0)} and ${hhmm(it.to, 59)}`
        : `every ${it.step} hours from ${hhmm(it.from, 0)} through ${hhmm(it.to, 59)}`;
    if (it.type === "from") return `every ${it.step} hours starting at ${hhmm(it.from, 0)}`;
    if (it.type === "value") return `between ${hhmm(it.value, 0)} and ${hhmm(it.value, 59)}`;
  }
  return `during the ${joinList(f.values.map((h) => hhmm(h, 0)))} hours`;
}

function describeTime(min: ParsedField, hour: ParsedField): { text: string; isAt: boolean } {
  // Specific times: plain values in both fields and few combinations.
  if (onlyValues(min) && onlyValues(hour) && min.values.length * hour.values.length <= 8) {
    const times: string[] = [];
    for (const h of hour.values) for (const m of min.values) times.push(hhmm(h, m));
    return { text: `At ${joinList(times)}`, isAt: true };
  }
  const m = describeMinutes(min);
  if (hour.wildcard) {
    if (m.startsWith("At minute")) return { text: `${m} past every hour`, isAt: false };
    return { text: m, isAt: false };
  }
  return { text: `${m}, ${describeHours(hour)}`, isAt: false };
}

function describeDom(f: ParsedField): string {
  if (f.items.length === 1) {
    const it = f.items[0];
    if (it.type === "all") return `on every ${ordinal(it.step)} day of the month`;
    if (it.type === "range")
      return it.step === 1
        ? `on days ${it.from} through ${it.to} of the month`
        : `on every ${ordinal(it.step)} day of the month from day ${it.from} through ${it.to}`;
    if (it.type === "from") return `on every ${ordinal(it.step)} day of the month starting on day ${it.from}`;
  }
  return `on day${f.values.length > 1 ? "s" : ""} ${joinList(f.values.map(String))} of the month`;
}

function describeDow(f: ParsedField): string {
  if (f.items.length === 1 && f.items[0].type === "range" && f.items[0].step === 1) {
    const it = f.items[0];
    return `${DAYS[it.from % 7]} through ${DAYS[it.to % 7]}`;
  }
  return `on ${joinList(f.values.map((d) => DAYS[d]))}`;
}

function describeMonth(f: ParsedField): string {
  if (f.items.length === 1 && f.items[0].type === "range" && f.items[0].step === 1) {
    const it = f.items[0];
    return `from ${MONTHS[it.from - 1]} through ${MONTHS[it.to - 1]}`;
  }
  return `in ${joinList(f.values.map((m) => MONTHS[m - 1]))}`;
}

export type CronDescription = { text: string; notes: string[] };

export function describeCron(parsed: Extract<CronParseResult, { ok: true }>): CronDescription {
  const { minute, hour, dayOfMonth, month, dayOfWeek } = parsed.fields;
  const notes: string[] = [];
  const time = describeTime(minute, hour);
  let text = time.text;

  const domSet = !dayOfMonth.wildcard;
  const dowSet = !dayOfWeek.wildcard;
  if (domSet && dowSet) {
    const dow = describeDow(dayOfWeek);
    text += ` ${describeDom(dayOfMonth)}, or ${dow.startsWith("on ") ? dow : `on ${dow}`}`;
    notes.push(
      "Both day-of-month and day-of-week are restricted, so cron runs when either one matches (not only when both match).",
    );
  } else if (domSet) {
    text += ` ${describeDom(dayOfMonth)}`;
  } else if (dowSet) {
    const dow = describeDow(dayOfWeek);
    text += dow.startsWith("on ") ? ` ${dow}` : `, ${dow}`;
  } else if (month.wildcard && time.isAt) {
    text += " every day";
  }
  if (!month.wildcard) text += `, ${describeMonth(month)}`;

  if (domSet && dayOfMonth.items.every((i) => i.type !== "all") && dayOfMonth.values.some((d) => d >= 29))
    notes.push("Months without the selected day (for example 31 in April, or 30 in February) are skipped, not moved to the last day.");
  if (parsed.macro) notes.push(`${parsed.macro} is shorthand for "${parsed.normalized}".`);
  return { text, notes };
}

/* ------------------------------------------------------------------ */
/* Next runs                                                           */
/* ------------------------------------------------------------------ */

/**
 * Next `count` run times after `from`, interpreting the schedule in time zone `tz` (IANA name, e.g. "UTC").
 * Returns instants; format them in any zone for display.
 */
export function nextRuns(normalized: string, opts: { from: Date; tz: string; count?: number }): Date[] {
  const it = CronExpressionParser.parse(normalized, { currentDate: opts.from, tz: opts.tz });
  return it.take(opts.count ?? 10).map((d) => d.toDate());
}
