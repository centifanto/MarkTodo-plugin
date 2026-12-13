/**
 * Repeating a completed todo (docs/specs/recurring-todos.md).
 *
 * Repeats happen only when a todo is completed: `repeatTodo` turns the lines of
 * a completed todo into the repeated lines in one pure step, which the writer
 * (or the app) applies inside the write that completed it. The result depends
 * only on the lines and the completion date, so two devices that repeat the
 * same line write the same bytes.
 *
 * PURE — no Obsidian, no IO. Shared with the companion app.
 */
import { type Todo, statusOf } from "./types";
import { parseTodoLine } from "./parse";
import { serializeTodoLine } from "./serialize";
import { setStatus } from "./status";
import { DATE_SRC, TIME_SRC, canonicalDate, doneAtOf, setDue, syncDoneAt } from "./dates";
import { completeStepsOf, itemEndOf, parentLineOf } from "./span";
import { generateUniqueId } from "./id";
import { addDays, anchoredRule, daysBetween, findRecurrence, nextOccurrence, seriesId, setRecurrence } from "./recurrence";

/** Reuse the todo (the default), or keep the completed one and add a new one. */
export type RepeatMode = "reuse" | "copy";

export interface RepeatOptions {
  mode: RepeatMode;
  /** Local `YYYY-MM-DD`: the completion date when the line has no `done @` stamp. */
  today: string;
  /** Copy mode: is this id used by a todo outside these lines? */
  isTaken?: (id: string) => boolean;
}

export interface RepeatResult {
  lines: string[];
  /** Index of the open (repeated) todo in `lines`. */
  openLine: number;
  /** Index just past the open todo's block (its note and steps). */
  openEnd: number;
  /** The open todo's new due date. */
  due: string;
  /** Copy mode: the new todo's id. Reuse: null. */
  newId: string | null;
}

const NOTIFY_RE = new RegExp(`(^|\\s)notify(\\s*@\\s*)(${DATE_SRC})(\\s+${TIME_SRC})`);

/** Move a `notify @` reminder by `days`, keeping its time. */
function shiftNotify(todo: Todo, days: number): Todo {
  if (days === 0 || todo.displayText.indexOf("notify") === -1) return todo;
  const text = todo.displayText.replace(
    NOTIFY_RE,
    (_m, lead: string, at: string, date: string, time: string) =>
      `${lead}notify${at}${addDays(canonicalDate(date), days)}${time}`,
  );
  return text === todo.displayText ? todo : { ...todo, displayText: text };
}

/** Uncheck a step line, keeping every other byte. */
function uncheckStep(line: string): string {
  return parseTodoLine(line) ? line.replace(/^(\s*[-*+] \[).(\])/, "$1 $2") : line;
}

/**
 * Repeat the completed todo at `idx`: the lines after the repeat, or null when
 * the line is not a completed, top-level todo with a valid rule.
 *
 * The completion date is the line's `done @` date, else `opts.today`. Then:
 *
 * - **reuse**: the same line goes back to Backlog, its `done @` stamp removed,
 *   `due @` set to the next date, `notify @` moved by as many days as the due
 *   date moved, and its steps unchecked. The id and the rule stay.
 * - **copy**: the completed todo stays Done (steps checked) and loses its rule,
 *   so it can never repeat twice; a new block like the reused one, with a
 *   `seriesId`, goes directly above it.
 *
 * Section placement in a project is the caller's job (`openLine`/`openEnd`).
 * Either way no Done line keeps a rule, so a Done line WITH one always means
 * "not repeated yet" — which is what lets a backstop find missed repeats.
 */
export function repeatTodo(lines: readonly string[], idx: number, opts: RepeatOptions): RepeatResult | null {
  const todo = parseTodoLine(lines[idx] ?? "");
  if (!todo || statusOf(todo) !== "DONE") return null;
  const found = findRecurrence(todo.displayText);
  if (!found || parentLineOf(lines, idx) !== null) return null;

  const completedAt = doneAtOf(todo)?.slice(0, 10) ?? opts.today;
  const from = found.rule.afterDone || todo.due === null ? completedAt : todo.due;
  const rule = anchoredRule(found.rule, from);
  const due = nextOccurrence(rule, todo.due, completedAt);

  // A stamp is only written for a DONE glyph, so this one is never used.
  let open = syncDoneAt(setStatus(todo, "BACKLOG"), "");
  open = shiftNotify(setDue(setRecurrence(open, rule), due), daysBetween(from, due));

  const end = itemEndOf(lines, idx);
  const body = lines.slice(idx + 1, end);
  const openBody = body.map(uncheckStep);
  const before = lines.slice(0, idx);
  const after = lines.slice(end);

  if (opts.mode === "reuse") {
    const out = [...before, serializeTodoLine(open), ...openBody, ...after];
    return { lines: out, openLine: idx, openEnd: idx + 1 + openBody.length, due, newId: null };
  }

  const inNote = new Set<string>();
  for (const line of lines) {
    const id = parseTodoLine(line)?.id;
    if (id) inNote.add(id);
  }
  const isTaken = (id: string): boolean => inNote.has(id) || (opts.isTaken?.(id) ?? false);
  const newId = todo.id === null ? generateUniqueId(isTaken) : seriesId(todo.id, due, isTaken);

  const done = setRecurrence(todo, null);
  const doneBlock = completeStepsOf([serializeTodoLine(done), ...body], 0);
  const out = [...before, serializeTodoLine({ ...open, id: newId }), ...openBody, ...doneBlock, ...after];
  return { lines: out, openLine: idx, openEnd: idx + 1 + openBody.length, due, newId };
}
