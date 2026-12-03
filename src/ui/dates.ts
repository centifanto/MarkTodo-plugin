/**
 * Pure calendar helpers: the Agenda view's date headers and the due-date quick
 * picks. Dates are plain `YYYY-MM-DD` strings on the LOCAL calendar (the
 * vault's `due @` format), so nothing here ever goes through UTC.
 *
 * Mirrors the app's date helpers (same names, same output) — the plugin
 * needs no month-grid picker; the browser's date input is its calendar.
 */
import { localIsoDate } from "../core/dates";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Local-midnight Date for a `YYYY-MM-DD` string. */
export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Shift a date by whole days (DST-safe: works on calendar fields). */
export function addDays(iso: string, days: number): string {
  const d = fromIso(iso);
  d.setDate(d.getDate() + days);
  return localIsoDate(d);
}

/** Human label for a date: Today / Tomorrow / Yesterday / "Mon, Sep 21" / "Sep 21, 2027". */
export function friendlyDate(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  if (iso === addDays(today, -1)) return "Yesterday";
  const d = fromIso(iso);
  const md = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === fromIso(today).getFullYear()
    ? `${WEEKDAYS[d.getDay()]}, ${md}`
    : `${md}, ${d.getFullYear()}`;
}

/**
 * What the "Next week" quick pick means — a setting, because people disagree:
 * `null` is the same weekday a week out (today + 7, the default); 0–6 (Sunday …
 * Saturday) is the first of that weekday AFTER today, i.e. the start of next
 * week for someone whose week starts on that day.
 */
export type NextWeekDay = number | null;

export const NEXT_WEEK_LABELS: ReadonlyArray<{ value: NextWeekDay; label: string }> = [
  { value: null, label: "Same day next week (in 7 days)" },
  { value: 1, label: "Next Monday" },
  { value: 2, label: "Next Tuesday" },
  { value: 3, label: "Next Wednesday" },
  { value: 4, label: "Next Thursday" },
  { value: 5, label: "Next Friday" },
  { value: 6, label: "Next Saturday" },
  { value: 0, label: "Next Sunday" },
];

/** A stored "next week" setting, with anything that is not a weekday 0–6 read as `null` (7 days). */
export function parseNextWeekDay(raw: unknown): NextWeekDay {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 6 ? raw : null;
}

/**
 * The date "Next week" lands on. With a weekday it is always 1–7 days ahead —
 * never today: on a Monday, "next Monday" is a week out, not this morning.
 */
export function nextWeekDate(today: string, day: NextWeekDay): string {
  if (day === null) return addDays(today, 7);
  const ahead = ((day - fromIso(today).getDay() + 6) % 7) + 1;
  return addDays(today, ahead);
}

/**
 * The due-date quick picks, in the app's order and with its labels: today,
 * tomorrow, and next week (as the setting defines it).
 */
export function quickDueChoices(today: string, nextWeek: NextWeekDay): Array<{ label: string; date: string }> {
  return [
    { label: "Today", date: today },
    { label: "Tomorrow", date: addDays(today, 1) },
    { label: "Next week", date: nextWeekDate(today, nextWeek) },
  ];
}
