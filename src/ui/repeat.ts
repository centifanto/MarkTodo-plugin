/**
 * How a repeat rule reads in the UI ("Every 2 weeks", "Mon, Thu", "Monthly on
 * the 15th"), and the editor's presets. PURE — display only; the note keeps
 * the `every @` token (`core/recurrence.ts`).
 */
import { type Recurrence, formatRecurrence } from "../core/recurrence";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const ADVERB: Record<string, string> = { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" };

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** A rule in plain words. */
export function describeRecurrence(rule: Recurrence): string {
  let text: string;
  if (rule.kind === "days") {
    const isWeekdays = rule.days.length === 5 && [1, 2, 3, 4, 5].every((d) => rule.days.includes(d));
    text = isWeekdays ? "Weekdays" : WEEK_ORDER.filter((d) => rule.days.includes(d)).map((d) => DAY_LABELS[d]).join(", ");
  } else {
    text = rule.n === 1 ? ADVERB[rule.unit] : `Every ${rule.n} ${rule.unit}s`;
    if (rule.monthDay !== null) text += ` on the ${rule.monthDay === "last" ? "last day" : ordinal(rule.monthDay)}`;
  }
  return rule.afterDone ? `${text}, after done` : text;
}

/** The editor's one-tap repeats. Anything else is Custom. */
export const REPEAT_PRESETS: ReadonlyArray<{ label: string; rule: Recurrence }> = [
  { label: "Daily", rule: { kind: "interval", n: 1, unit: "day", monthDay: null, afterDone: false } },
  { label: "Weekdays", rule: { kind: "days", days: [1, 2, 3, 4, 5], afterDone: false } },
  { label: "Weekly", rule: { kind: "interval", n: 1, unit: "week", monthDay: null, afterDone: false } },
  { label: "Monthly", rule: { kind: "interval", n: 1, unit: "month", monthDay: null, afterDone: false } },
  { label: "Yearly", rule: { kind: "interval", n: 1, unit: "year", monthDay: null, afterDone: false } },
];

/** The preset a rule is (ignoring `after done`), or -1 for a custom rule. */
export function presetIndexOf(rule: Recurrence | null): number {
  if (rule === null) return -1;
  const body = formatRecurrence({ ...rule, afterDone: false });
  return REPEAT_PRESETS.findIndex((p) => formatRecurrence(p.rule) === body);
}
