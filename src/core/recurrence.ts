/**
 * Recurring todos (docs/specs/recurring-todos.md).
 *
 * A todo repeats when its text carries an `every @ <rule>` token, recognized in
 * place like `due @`: the token stays in `displayText`, nothing goes in the
 * capsule, and `types.ts` is untouched. Without MarkTodo the line still reads
 * as words.
 *
 *   every @ <rule> [after done]
 *   rule := [N] day|week|month|year     every @ 2 weeks
 *         | [N] month on <1..31|last>   every @ month on 15
 *         | weekday                     mon to fri
 *         | <day>[,<day>...]            every @ mon,thu
 *
 This module is the rule: parsing, canonical form, editing the token, the date
 * math and the copy id. `repeat.ts` applies it to a completed todo. Split so the
 * serializer can use `canonicalRecurrence` without an import cycle.
 *
 * PURE — no Obsidian, no IO. Shared with the companion app.
 */
import { type Todo } from "./types";
import { ID_ALPHABET, generateUniqueId } from "./id";

// ────────────────────────────────────────────────────────────────────────────
// The rule
// ────────────────────────────────────────────────────────────────────────────

export type RepeatUnit = "day" | "week" | "month" | "year";

export type Recurrence =
  | {
      kind: "interval";
      /** Every `n` units; at least 1. */
      n: number;
      unit: RepeatUnit;
      /** Month rules only: the day of the month to land on (clamped to the month's end). */
      monthDay: number | "last" | null;
      /** Count from the completion date instead of the due date. */
      afterDone: boolean;
    }
  | {
      kind: "days";
      /** Days of the week, 0 = Sunday … 6 = Saturday, ascending, no repeats. */
      days: readonly number[];
      afterDone: boolean;
    };

/** The rule in a piece of text, and where its token sits. */
export interface RecurrenceMatch {
  rule: Recurrence;
  /** Index of `every`. */
  start: number;
  /** Index just past the token. */
  end: number;
}

const B = "(?![A-Za-z0-9])";
const DAY_WORDS: readonly (readonly string[])[] = [
  ["sunday", "sun"],
  ["monday", "mon"],
  ["tuesday", "tue"],
  ["wednesday", "wed"],
  ["thursday", "thu"],
  ["friday", "fri"],
  ["saturday", "sat"],
];
const DAY_SRC = `(?:${DAY_WORDS.flat().join("|")})${B}`;
const DAY_INDEX = new Map<string, number>(DAY_WORDS.flatMap((words, i) => words.map((w) => [w, i] as const)));
/** Canonical output order: the week starting on Monday. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];

const HEAD_RE = /(^|\s)every\s*@\s*/gi;
const WEEKDAY_RE = /weekdays?(?![A-Za-z0-9])/iy;
const INTERVAL_RE = new RegExp(`(?:(\\d{1,3})\\s+)?(day|week|month|year)s?${B}`, "iy");
const DAYS_RE = new RegExp(`${DAY_SRC}(?:\\s*,\\s*${DAY_SRC})*`, "iy");
const ON_RE = new RegExp(`\\s+on\\s+(\\d{1,2}|last)${B}`, "iy");
const AFTER_RE = new RegExp(`\\s+after\\s+done${B}`, "iy");

function stickyAt(re: RegExp, text: string, pos: number): RegExpExecArray | null {
  re.lastIndex = pos;
  return re.exec(text);
}

/** The rule at `pos` (just past `every @`), or null when none starts there. */
function ruleAt(text: string, pos: number): { rule: Recurrence; end: number } | null {
  let end: number;
  let rule: Recurrence;

  const weekday = stickyAt(WEEKDAY_RE, text, pos);
  const interval = weekday ? null : stickyAt(INTERVAL_RE, text, pos);
  const days = weekday || interval ? null : stickyAt(DAYS_RE, text, pos);
  if (weekday) {
    rule = { kind: "days", days: WEEKDAYS, afterDone: false };
    end = pos + weekday[0].length;
  } else if (interval) {
    const n = interval[1] === undefined ? 1 : Number(interval[1]);
    if (n < 1) return null;
    const unit = interval[2].toLowerCase() as RepeatUnit;
    end = pos + interval[0].length;
    let monthDay: number | "last" | null = null;
    if (unit === "month") {
      // `on` is only part of the rule when it names a real day; otherwise it is
      // the person's own text, left exactly where it is.
      const on = stickyAt(ON_RE, text, end);
      if (on) {
        const v = on[1].toLowerCase();
        const day = v === "last" ? "last" : Number(v);
        if (day === "last" || (day >= 1 && day <= 31)) {
          monthDay = day;
          end += on[0].length;
        }
      }
    }
    rule = { kind: "interval", n, unit, monthDay, afterDone: false };
  } else if (days) {
    const set = new Set(days[0].split(",").map((w) => DAY_INDEX.get(w.trim().toLowerCase())!));
    rule = { kind: "days", days: [...set].sort((a, b) => a - b), afterDone: false };
    end = pos + days[0].length;
  } else {
    return null;
  }

  const after = stickyAt(AFTER_RE, text, end);
  if (after) {
    rule = { ...rule, afterDone: true };
    end += after[0].length;
  }
  return { rule, end };
}

/**
 * The first valid `every @` rule in `text`, or null. The longest valid rule is
 * taken and the rest is left as text: `every @ week call mom` is `week`.
 * Matching ignores case. An invalid rule (`every @ banana`) is not a repeat.
 */
export function findRecurrence(text: string): RecurrenceMatch | null {
  HEAD_RE.lastIndex = 0;
  for (let m = HEAD_RE.exec(text); m !== null; m = HEAD_RE.exec(text)) {
    const start = m.index + m[1].length;
    const found = ruleAt(text, m.index + m[0].length);
    if (found) return { rule: found.rule, start, end: found.end };
  }
  return null;
}

/** A todo's repeat rule, or null when it doesn't repeat. */
export function recurrenceOf(todo: Todo): Recurrence | null {
  // Cheap reject first: the lists ask this of every todo in the vault.
  if (todo.displayText.indexOf("@") === -1) return null;
  return findRecurrence(todo.displayText)?.rule ?? null;
}

/** The rule as written after `every @ `, in canonical form (`2 weeks`, `mon,thu after done`). */
export function formatRecurrence(rule: Recurrence): string {
  let body: string;
  if (rule.kind === "interval") {
    body = rule.n === 1 ? rule.unit : `${rule.n} ${rule.unit}s`;
    if (rule.monthDay !== null) body += ` on ${rule.monthDay}`;
  } else if (rule.days.length === WEEKDAYS.length && WEEKDAYS.every((d, i) => rule.days[i] === d)) {
    body = "weekday";
  } else {
    body = WEEK_ORDER.filter((d) => rule.days.includes(d))
      .map((d) => DAY_WORDS[d][1])
      .join(",");
  }
  return rule.afterDone ? `${body} after done` : body;
}

/** The whole token: `every @ <rule>`. */
export function recurrenceToken(rule: Recurrence): string {
  return `every @ ${formatRecurrence(rule)}`;
}

/**
 * Rewrite the `every @` token in canonical form, leaving every other byte as
 * it was (`every @ 1 Week` → `every @ week`). Idempotent; text with no valid
 * token comes back unchanged. The serializer runs this.
 */
export function canonicalRecurrence(text: string): string {
  if (text.indexOf("@") === -1) return text;
  const m = findRecurrence(text);
  if (!m) return text;
  return text.slice(0, m.start) + recurrenceToken(m.rule) + text.slice(m.end);
}

/** Set, replace, or (rule === null) remove the `every @` token in a todo's text. */
export function setRecurrence(todo: Todo, rule: Recurrence | null): Todo {
  const text = todo.displayText;
  const m = findRecurrence(text);
  let next: string;
  if (rule === null) {
    if (!m) return todo;
    next = (text.slice(0, m.start) + text.slice(m.end)).replace(/\s{2,}/g, " ").trim();
  } else if (m) {
    next = text.slice(0, m.start) + recurrenceToken(rule) + text.slice(m.end);
  } else {
    const trimmed = text.trimEnd();
    next = trimmed.length > 0 ? `${trimmed} ${recurrenceToken(rule)}` : recurrenceToken(rule);
  }
  return next === text ? todo : { ...todo, displayText: next };
}

// ────────────────────────────────────────────────────────────────────────────
// Date math — calendar days as `YYYY-MM-DD`, computed in UTC so no time zone
// or daylight-saving change can move a day.
// ────────────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(t: number): string {
  const d = new Date(t);
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${m}-${day}`;
}

/** `date` plus `n` calendar days (n may be negative). */
export function addDays(date: string, n: number): string {
  return fromUtc(toUtc(date) + n * DAY_MS);
}

/** Calendar days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

function dayOfMonth(date: string): number {
  return Number(date.slice(8, 10));
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** `date` plus `n` months, landing on `anchor` clamped to that month's last day. */
function addMonths(date: string, n: number, anchor: number | "last"): string {
  const [y, m] = date.split("-").map(Number);
  const total = m - 1 + n;
  const year = y + Math.floor(total / 12);
  const month0 = ((total % 12) + 12) % 12;
  const last = daysInMonth(year, month0);
  const day = anchor === "last" ? last : Math.min(anchor, last);
  return fromUtc(Date.UTC(year, month0, day));
}

function weekdayOf(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

/** Catch-up steps before giving up: only a broken rule could need this many. */
const MAX_STEPS = 100_000;

/**
 * One step of `rule`, for a series whose day of the month is fixed by `from`
 * (so Jan 31 → Feb 28 → Mar 31 when stepped from Jan 31).
 */
function stepper(rule: Recurrence, from: string): (date: string) => string {
  if (rule.kind === "days") {
    return (date) => {
      for (let i = 1; i <= 7; i++) {
        const next = addDays(date, i);
        if (rule.days.includes(weekdayOf(next))) return next;
      }
      return addDays(date, 7); // unreachable for a parsed rule (days is never empty)
    };
  }
  const { n, unit } = rule;
  if (unit === "day") return (date) => addDays(date, n);
  if (unit === "week") return (date) => addDays(date, 7 * n);
  const anchor = rule.monthDay ?? dayOfMonth(from);
  const months = unit === "month" ? n : 12 * n;
  return (date) => addMonths(date, months, anchor);
}

/**
 * The next due date.
 *
 * - `after done` counts one step from `completedAt`.
 * - Otherwise one step from `due` (or `completedAt` when there is none), then
 *   on until the date is after `completedAt`: a weekly todo finished three
 *   weeks late gets the next date after today, not a stack of overdue ones.
 */
export function nextOccurrence(rule: Recurrence, due: string | null, completedAt: string): string {
  const from = rule.afterDone || due === null ? completedAt : due;
  const step = stepper(rule, from);
  let next = step(from);
  for (let i = 0; !rule.afterDone && next <= completedAt && i < MAX_STEPS; i++) next = step(next);
  return next;
}

/**
 * A month rule stepped from the 29th–31st writes that day into the rule
 * (`month` → `month on 31`), so a short month's clamp can't pull every later
 * date back to the 28th.
 */
export function anchoredRule(rule: Recurrence, from: string): Recurrence {
  if (rule.kind !== "interval" || rule.unit !== "month" || rule.monthDay !== null) return rule;
  const day = dayOfMonth(from);
  return day > 28 ? { ...rule, monthDay: day } : rule;
}

// ────────────────────────────────────────────────────────────────────────────
// Ids
// ────────────────────────────────────────────────────────────────────────────

/** 53-bit string hash (cyrb53): enough for 8 base-62 chars. */
function hash53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * The id of the new todo a copy-mode repeat creates. Derived from the old id
 * and the next due date, so two devices that repeat the same line mint the
 * same id and write the same bytes. If `isTaken` says another todo already
 * uses it, a random unique id is drawn instead — astronomically rare.
 */
export function seriesId(id: string, nextDue: string, isTaken: (id: string) => boolean = () => false): string {
  let n = hash53(`${id}|${nextDue}`);
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += ID_ALPHABET[n % ID_ALPHABET.length];
    n = Math.floor(n / ID_ALPHABET.length);
  }
  return isTaken(out) ? generateUniqueId(isTaken) : out;
}

// ────────────────────────────────────────────────────────────────────────────
// Editing helpers
// ────────────────────────────────────────────────────────────────────────────

/**
 * A rule as typed after `every @` in an editor field (`2 weeks`, `mon,thu`),
 * or null unless the WHOLE text is one valid rule. `every @` itself is optional.
 */
export function parseRecurrenceRule(typed: string): Recurrence | null {
  const body = typed.trim().replace(/^every\s*@\s*/i, "");
  if (body === "") return null;
  const text = `every @ ${body}`;
  const m = findRecurrence(text);
  return m && m.start === 0 && m.end === text.length ? m.rule : null;
}

/**
 * The first due date for a todo that starts repeating with no due date: today
 * if the rule allows today, else the rule's next date. A day list waits for
 * its next day; a month rule with `on <day>` waits for that day.
 */
export function firstOccurrence(rule: Recurrence, today: string): string {
  if (rule.kind === "days") {
    return rule.days.includes(weekdayOf(today)) ? today : nextOccurrence({ ...rule, afterDone: true }, null, today);
  }
  if (rule.unit === "month" && rule.monthDay !== null) {
    const thisMonth = addMonths(today, 0, rule.monthDay);
    return thisMonth >= today ? thisMonth : addMonths(today, 1, rule.monthDay);
  }
  return today;
}

/** Text with its `every @` token removed and the spacing tidied, for display. */
export function stripRecurrence(text: string): string {
  if (text.indexOf("@") === -1) return text;
  const m = findRecurrence(text);
  if (!m) return text;
  return (text.slice(0, m.start) + text.slice(m.end)).replace(/\s{2,}/g, " ").trim();
}
