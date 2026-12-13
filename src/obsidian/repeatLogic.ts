/**
 * PURE repeat planning for the writer (no Obsidian / IO): `repeatTodo` from
 * core, plus the project's status sections. The writer runs it inside
 * `Vault.process`, in the same write that completed the todo.
 */
import { parseTodoLine } from "../core/parse";
import { type TodoRecord, statusOf } from "../core/types";
import { recurrenceOf } from "../core/recurrence";
import { type RepeatMode, repeatTodo } from "../core/repeat";
import { placeTodoInProject } from "./writeLogic";

export interface RepeatPlan {
  lines: string[];
  /** The open todo's new due date. */
  due: string;
  /** Copy mode: the new todo's id. Reuse: null. */
  newId: string | null;
}

export interface RepeatPlanOptions {
  mode: RepeatMode;
  /** Local `YYYY-MM-DD`, for a line with no `done @` stamp. */
  today: string;
  /** Is this id used by an indexed todo? (Copy mode's id check.) */
  isTaken?: (id: string) => boolean;
  /** Keep status sections in step: the open todo goes under Backlog, a kept copy under Done. */
  useSections: boolean;
}

/**
 * Repeat the completed todo at `idx`, or null when it doesn't repeat (not
 * Done, no valid rule, a step). Without sections the lines stay where they are:
 * reused in place, or the new todo directly above the completed one.
 */
export function planRepeat(lines: readonly string[], idx: number, opts: RepeatPlanOptions): RepeatPlan | null {
  const r = repeatTodo(lines, idx, { mode: opts.mode, today: opts.today, isTaken: opts.isTaken });
  if (!r) return null;
  if (!opts.useSections) return { lines: r.lines, due: r.due, newId: r.newId };

  let out = r.lines;
  if (r.newId !== null) {
    // The completed copy first: it follows the open block, so moving it can't
    // shift the open todo's line until the open todo is found again by id.
    out = placeTodoInProject(out, r.openEnd, "DONE", out[r.openEnd]);
    const open = out.findIndex((l) => parseTodoLine(l)?.id === r.newId);
    out = placeTodoInProject(out, open, "BACKLOG", out[open]);
  } else {
    out = placeTodoInProject(out, r.openLine, "BACKLOG", out[r.openLine]);
  }
  return { lines: out, due: r.due, newId: r.newId };
}

/**
 * The write's own check, on top of the writer's "no todo vanished": the
 * repeated todo is open again (reuse), or the kept copy is Done and the new id
 * appears exactly once (copy).
 */
export function repeatLooksRight(lines: readonly string[], editedId: string, plan: RepeatPlan): boolean {
  let edited = 0;
  let editedOpen = false;
  let fresh = 0;
  let freshOpen = false;
  for (const line of lines) {
    const t = parseTodoLine(line);
    if (!t?.id) continue;
    if (t.id === editedId) {
      edited++;
      editedOpen = statusOf(t) !== "DONE";
    } else if (t.id === plan.newId) {
      fresh++;
      freshOpen = statusOf(t) !== "DONE";
    }
  }
  if (edited !== 1) return false;
  return plan.newId === null ? editedOpen : !editedOpen && fresh === 1 && freshOpen;
}

/**
 * The backstop's cheap test, over a note's records: a managed, top-level,
 * Done todo that still has a valid rule. MarkTodo's own repeats never leave
 * one (reuse reopens it; copy strips the rule from the Done copy), so one
 * means the box was ticked somewhere MarkTodo didn't see: by hand, by an older
 * app, or on another device. Unmanaged todos are left alone: the backstop
 * never adopts on its own (two devices would mint two ids).
 */
export function hasPendingRepeat(records: readonly TodoRecord[]): boolean {
  return records.some(
    (r) =>
      r.id !== null &&
      r.parentLine === null &&
      !r.archived &&
      statusOf(r) === "DONE" &&
      r.displayText.indexOf("@") !== -1 &&
      recurrenceOf(r) !== null,
  );
}

export interface PendingRepeatResult {
  lines: string[];
  /** How many todos were repeated. */
  count: number;
  /** The last repeated todo's new due date (for the notice); null when none. */
  due: string | null;
}

/**
 * Repeat every pending todo in a note's lines, one at a time on the current
 * lines (a copy shifts the ones below). Each repeat must pass
 * `repeatLooksRight`, or that todo is skipped and the note left as it was for it.
 */
export function planPendingRepeats(lines: readonly string[], opts: RepeatPlanOptions): PendingRepeatResult {
  let out = [...lines];
  let count = 0;
  let due: string | null = null;
  const skipped = new Set<string>();
  for (let guard = 0; guard <= lines.length; guard++) {
    const idx = out.findIndex((line) => {
      const t = parseTodoLine(line);
      return t !== null && t.id !== null && !skipped.has(t.id) && statusOf(t) === "DONE" && recurrenceOf(t) !== null;
    });
    if (idx === -1) break;
    const id = parseTodoLine(out[idx])!.id!;
    const plan = planRepeat(out, idx, opts);
    if (plan === null || !repeatLooksRight(plan.lines, id, plan)) {
      skipped.add(id); // a step, or a repeat that didn't check out: leave it
      continue;
    }
    out = plan.lines;
    count++;
    due = plan.due;
  }
  return { lines: out, count, due };
}
