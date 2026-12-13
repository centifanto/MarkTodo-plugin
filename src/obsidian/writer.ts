/**
 * Writer — every todo-line mutation goes through `Vault.process` (atomic
 * read-modify-write). The pure algorithms live in writeLogic.ts; this is the
 * thin Obsidian glue. The one exception is `setPinned`: a note-level
 * frontmatter flag, written the way Obsidian writes frontmatter.
 *
 * Safety net: every edit diffs the set of managed todo ids before/after and
 * ABORTS (no write) if any todo other than the one being edited would vanish —
 * a move-logic bug can at worst no-op, never eat a todo. `remember()` records
 * our own write hashes so the heal rule can distinguish plugin writes from
 * manual edits.
 *
 * Line endings: files are split on `\r?\n` and rejoined with the file's detected
 * EOL, so CRLF (Windows) vaults round-trip without being silently converted.
 */
import { type App, Notice, TFile, normalizePath } from "obsidian";
import { type Priority, type Status, type Todo, type TodoRecord, type TodoStep, statusOf } from "../core/types";
import { setStatus as coreSetStatus, setPriority as coreSetPriority } from "../core/status";
import { setDue as coreSetDue, syncDoneAt, localIsoStamp, localIsoDate } from "../core/dates";
import { type Recurrence, firstOccurrence, recurrenceOf, setRecurrence } from "../core/recurrence";
import { setTitle as coreSetTitle } from "../core/title";
import { serializeTodoLine } from "../core/serialize";
import { parseTodoLine } from "../core/parse";
import { isKnownId, newTodoId } from "./ids";
import { type RepeatPlan, planPendingRepeats, planRepeat, repeatLooksRight } from "./repeatLogic";
import { itemEndOf, setNoteBlock, parentLineOf, rootTodoBlock, todoHierarchy, editStepBlock, moveStepBlock, completeStepsOf, newStepLines } from "../core/span";
import { type MarkTodoSettings } from "./settings";
import {
  findTodoLine,
  placeTodoInProject,
  managedIds,
  reorderTodoLine,
  type HealOp,
} from "./writeLogic";
import { isProjectFrontmatter } from "./projects";
import { PINNED_FM_KEY, deletesOnComplete, readNoteMeta } from "../core/noteMeta";
import { buildCaptureLine } from "./inlineLogic";
import { planAdopt } from "./adoptLogic";
import { statusRefusal } from "./placement";
import { fnv1a } from "./hash";

/** A repeat the writer just made, with what it needs to undo it. */
export interface RepeatInfo {
  path: string;
  /** The whole note before the write, and after it. */
  before: string;
  after: string;
  /** The repeated todo's next due date. */
  due: string;
}

/** Split into lines (EOL-agnostic) and remember the file's line ending. */
function splitEol(data: string): { lines: string[]; eol: string } {
  return { lines: data.split(/\r?\n/), eol: data.includes("\r\n") ? "\r\n" : "\n" };
}

export class Writer {
  private selfWrites = new Set<string>();

  constructor(
    private app: App,
    private getSettings: () => MarkTodoSettings,
    /** Does a note other than `path` keep this id? (`TodoIndex.idKeptBefore`) */
    private idKeptElsewhere: (id: string, path: string) => boolean = () => false,
    /** Told after a completion repeated a todo (the plugin shows Undo). */
    private onRepeat?: (info: RepeatInfo) => void,
  ) {}

  /** Did we write this exact (path, content)? Used by the heal rule's guard. */
  wasSelfWrite(path: string, hash: string): boolean {
    return this.selfWrites.has(`${path}:${hash}`);
  }

  private remember(path: string, text: string): void {
    this.selfWrites.add(`${path}:${fnv1a(text)}`);
    if (this.selfWrites.size > 64) {
      const first = this.selfWrites.values().next().value;
      if (first !== undefined) this.selfWrites.delete(first);
    }
  }

  private fileFor(todo: TodoRecord): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(todo.file);
    return f instanceof TFile ? f : null;
  }

  private async applyEdit(
    todo: TodoRecord,
    transform: (t: Todo) => Todo,
    move: { toStatus: Status } | null,
  ): Promise<boolean> {
    const file = this.fileFor(todo);
    if (!file) return false;
    // Project-hood is explicit — only the frontmatter key counts, and only
    // deliberate creation/conversion sets it.
    const fileIsProject = this.isProjectFile(file);
    // Status rules: every status in a project, check-off only in
    // any other note. This is the single choke point — menu, modal, board drag,
    // anything — so no UI path can bypass it.
    if (move !== null) {
      const refusal = statusRefusal(fileIsProject ? "project" : "loose", move.toStatus);
      if (refusal !== null) {
        new Notice(`MarkTodo: ${refusal}`);
        return false;
      }
    }
    let ok = false;
    let repeated: RepeatInfo | null = null;

    await this.app.vault.process(file, (data) => {
      const { lines: originalLines, eol } = splitEol(data);
      let lines = originalLines;
      const idx = findTodoLine(lines, todo);
      if (idx === -1) return data;

      const current = parseTodoLine(lines[idx]);
      if (!current || parentLineOf(lines, idx) !== null) return data;

      // Any action adopts the todo (stamps an id) if it doesn't have one.
      const withId: Todo = current.id ? current : { ...current, id: newTodoId(managedIds(data)) };
      const now = new Date();
      // A status change keeps the `done @` stamp in step with the glyph.
      const updated =
        move !== null
          ? syncDoneAt(transform(withId), localIsoStamp(now))
          : transform(withId);
      const newLine = serializeTodoLine(updated);
      // Completion and the status-section move share one atomic parent-block write.
      if (move?.toStatus === "DONE") lines = completeStepsOf(lines, idx);

      const settings = this.getSettings();
      const useSections =
        move !== null && settings.maintainStatusHeaders && fileIsProject;

      // Cleanup: completing a todo in a `marktodo-cleanup: delete` note
      // removes it, span and all. Note-scoped and opt-in, so a note without the
      // key never loses a line — and `deletesOnComplete` keeps an archived note
      // safe whatever its policy says. Checked independently of project-hood:
      // the throwaway todos live in daily notes, which are loose.
      const cleanupDelete =
        move !== null &&
        move.toStatus === "DONE" &&
        deletesOnComplete(readNoteMeta(this.app.metadataCache.getFileCache(file)?.frontmatter));

      // Repeat: completing an `every @` todo reuses it, or keeps it and adds a
      // new one — in this same write. A cleanup note always reuses: deleting
      // the line would end the series.
      let repeat: RepeatPlan | null = null;
      if (move?.toStatus === "DONE" && recurrenceOf(updated) !== null) {
        const completed = lines.slice();
        completed[idx] = newLine;
        repeat = planRepeat(completed, idx, {
          mode: cleanupDelete ? "reuse" : settings.repeatMode,
          today: localIsoDate(now),
          isTaken: isKnownId,
          useSections,
        });
      }
      const deleting = cleanupDelete && repeat === null;

      const removedIds = deleting ? managedIds(lines.slice(idx, itemEndOf(lines, idx)).join("\n")) : new Set<string>();
      let result: string;
      if (repeat) {
        result = repeat.lines.join(eol);
      } else if (deleting) {
        const work = lines.slice();
        work.splice(idx, itemEndOf(work, idx) - idx);
        result = work.join(eol);
      } else if (useSections && move) {
        result = placeTodoInProject(lines, idx, move.toStatus, newLine).join(eol);
      } else {
        lines[idx] = newLine;
        result = lines.join(eol);
      }

      // Safety invariant: no managed todo (other than the edited one) may vanish.
      const before = managedIds(data);
      const after = managedIds(result);
      const editedId = updated.id as string;
      for (const id of before) {
        if (id !== editedId && !removedIds.has(id) && !after.has(id)) {
          new Notice("MarkTodo: write aborted (safety check). No changes made.");
          return data;
        }
      }
      // A cleanup delete is the one case where the edited todo is MEANT to
      // disappear; every other write that loses it is a bug.
      if (!deleting && !after.has(editedId)) {
        new Notice("MarkTodo: write aborted (safety check). No changes made.");
        return data;
      }
      if (repeat && !repeatLooksRight(splitEol(result).lines, editedId, repeat)) {
        new Notice("MarkTodo: write aborted (safety check). No changes made.");
        return data;
      }
      if (deleting) {
        new Notice("MarkTodo: completed and removed (this note's cleanup is set to delete).");
      }

      ok = true;
      if (repeat) repeated = { path: file.path, before: data, after: result, due: repeat.due };
      this.remember(file.path, result);
      return result;
    });

    if (repeated) this.onRepeat?.(repeated);
    return ok;
  }

  /**
   * The backstop: repeat every todo in `file` that is Done but still has its
   * rule, i.e. one completed somewhere MarkTodo didn't see (a box ticked by
   * hand, an older app, another device). Managed todos only, and never in an
   * archived note. One atomic write, under the same "no todo vanishes" check as
   * every other. Returns how many repeated; `notify` offers Undo for them.
   */
  async repeatPending(file: TFile, notify: boolean): Promise<number> {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const meta = readNoteMeta(fm);
    if (meta.archived) return 0;
    const settings = this.getSettings();
    let count = 0;
    let repeated: RepeatInfo | null = null;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const plan = planPendingRepeats(lines, {
        // A cleanup note always reuses, as in `applyEdit`.
        mode: deletesOnComplete(meta) ? "reuse" : settings.repeatMode,
        today: localIsoDate(new Date()),
        isTaken: isKnownId,
        useSections: settings.maintainStatusHeaders && isProjectFrontmatter(fm),
      });
      if (plan.count === 0 || plan.due === null) return data;
      const result = plan.lines.join(eol);
      const after = managedIds(result);
      for (const id of managedIds(data)) {
        if (!after.has(id)) {
          new Notice("MarkTodo: repeating todos not updated (safety check). No changes made.");
          return data;
        }
      }
      count = plan.count;
      repeated = { path: file.path, before: data, after: result, due: plan.due };
      this.remember(file.path, result);
      return result;
    });
    if (notify && repeated) this.onRepeat?.(repeated);
    return count;
  }

  /**
   * Undo a repeat: put the note back exactly as it was before, but only while
   * it is still exactly what the repeat wrote. Any edit since, by MarkTodo or
   * by hand, refuses rather than lose it. True when undone.
   */
  async undoRepeat(info: RepeatInfo): Promise<boolean> {
    const f = this.app.vault.getAbstractFileByPath(info.path);
    if (!(f instanceof TFile)) return false;
    let ok = false;
    await this.app.vault.process(f, (data) => {
      if (data !== info.after) return data;
      ok = true;
      this.remember(f.path, info.before);
      return info.before;
    });
    return ok;
  }

  setStatus(todo: TodoRecord, status: Status): Promise<boolean> {
    return this.applyEdit(todo, (t) => coreSetStatus(t, status), { toStatus: status });
  }

  /**
   * Reconcile manual edits in a project file (the heal rule). Applies
   * the ops from `planHeal` in ONE atomic pass: `section-wins` rewrites the glyph
   * to match the section the user dropped the line under; `glyph-wins` moves the
   * line under the section matching the glyph the user typed. The result is
   * `remember()`-ed so the re-index it triggers is recognized as our own write
   * and doesn't heal again (no feedback loop). Same abort-on-id-loss
   * guard as every other write.
   */
  async applyHeal(file: TFile, ops: HealOp[]): Promise<void> {
    if (ops.length === 0) return;
    const settings = this.getSettings();
    if (!settings.maintainStatusHeaders) return;
    const stamp = localIsoStamp(new Date());
    await this.app.vault.process(file, (data) => {
      const before = managedIds(data);
      const { eol } = splitEol(data);
      let lines = splitEol(data).lines;

      // Id-less ops are found by line number, so run them before any
      // glyph-wins move shifts lines; section-wins edits a line in place.
      const ordered = [...ops.filter((op) => op.id === null), ...ops.filter((op) => op.id !== null)];
      for (const op of ordered) {
        const idx =
          op.id === null
            ? op.line
            : lines.findIndex((l) => l.includes(`id=${op.id}`) && parseTodoLine(l) !== null);
        if (idx < 0 || idx >= lines.length || parentLineOf(lines, idx) !== null) continue;
        const cur = parseTodoLine(lines[idx]);
        if (!cur) continue;
        // An id-less line must still be the same empty-box todo, or skip it.
        if (op.id === null && (cur.id !== null || cur.glyph !== " " || cur.displayText !== op.text)) continue;
        if (op.toStatus === "DONE") lines = completeStepsOf(lines, idx);
        if (op.action === "section-wins") {
          lines[idx] = serializeTodoLine(syncDoneAt(coreSetStatus(cur, op.toStatus), stamp));
        } else {
          // glyph-wins: the glyph is already what the user typed; move the line
          // under the section matching it — verbatim unless the `done @` stamp
          // must follow the new glyph (e.g. the box was ticked natively).
          const synced = syncDoneAt(cur, stamp);
          const line = synced === cur ? lines[idx] : serializeTodoLine(synced);
          lines = placeTodoInProject(lines, idx, op.toStatus, line);
        }
      }

      const result = lines.join(eol);
      const after = managedIds(result);
      for (const id of before) {
        if (!after.has(id)) {
          new Notice("MarkTodo: status headings not synced (safety check). No changes made.");
          return data;
        }
      }
      this.remember(file.path, result);
      return result;
    });
  }

  private isProjectFile(file: TFile): boolean {
    return isProjectFrontmatter(this.app.metadataCache.getFileCache(file)?.frontmatter);
  }

  /**
   * The note at `path`, created (with parent folders) when missing — for the
   * catch-all note. Null when something non-note sits at the path.
   */
  async ensureNote(path: string): Promise<TFile | null> {
    const normalized = normalizePath(path);
    const existing = this.app.vault.getAbstractFileByPath(normalized);
    if (existing instanceof TFile) return existing;
    if (existing !== null) {
      new Notice(`MarkTodo: "${normalized}" exists but isn't a note.`);
      return null;
    }
    const segments = normalized.split("/").slice(0, -1);
    let dir = "";
    for (const seg of segments) {
      dir = dir ? `${dir}/${seg}` : seg;
      if (this.app.vault.getAbstractFileByPath(dir) === null) {
        await this.app.vault.createFolder(dir);
      }
    }
    return this.app.vault.create(normalized, "");
  }

  /**
   * Pin or unpin a project note. The one frontmatter write here, so it doesn't
   * go through `vault.process` like the rest of the class: that one edits
   * LINES, and rewriting a YAML block by hand is how frontmatter gets mangled.
   * `processFrontMatter` is Obsidian's own parse-edit-reserialize.
   *
   * Clearing DELETES the key rather than writing `false`, matching every other
   * note-level flag — an unpinned note is left with no MarkTodo residue in it.
   *
   * No `remember()`: that exists so the heal rule can tell our own todo-line
   * writes from a person's, and this touches no todo line.
   */
  async setPinned(path: string, pinned: boolean): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      if (pinned) fm[PINNED_FM_KEY] = true;
      else delete fm[PINNED_FM_KEY];
    });
  }

  /**
   * Capture from the todo editor's create mode: a fresh managed
   * todo in `target` — under its status section when the note is a project,
   * else appended as a loose BACKLOG todo. Priority/due of `undefined` keep
   * what the title says. Returns the written line, or null.
   */
  async captureTodo(opts: {
    title: string;
    note?: string;
    target: TFile;
    status: Status;
    priority?: Priority;
    due?: string | null;
    /** Steps to create under the todo, in the order shown. */
    steps?: readonly { text: string; done: boolean }[];
  }): Promise<string | null> {
    const line = buildCaptureLine({
      title: opts.title,
      priority: opts.priority,
      due: opts.due,
      status: this.isProjectFile(opts.target) ? opts.status : "BACKLOG",
      id: newTodoId(),
    });
    if (line === null) {
      new Notice("MarkTodo: nothing to capture — give the todo a title.");
      return null;
    }
    let subLines: string[] = [];
    if (opts.note?.trim()) {
      const block = setNoteBlock([line], 0, opts.note);
      if (block === null) {
        new Notice("MarkTodo: note not saved — remove checkbox lines or HTML comments from the note.");
        return null;
      }
      subLines = block.slice(1);
    }
    // Steps follow the note: a checkbox line ends the note block.
    const parsed = parseTodoLine(line)!;
    const steps = newStepLines(parsed.indent, opts.steps ?? [], parsed.glyph === "x");
    if (steps === null) {
      new Notice("MarkTodo: steps not saved — give each step a single-line title.");
      return null;
    }
    return (await this.insertIntoTarget(opts.target, line, [...subLines, ...steps])) ? line : null;
  }

  /**
   * Insert a todo line into a note: under its status section when the note is
   * a project with header sync on, else appended snug after the last content
   * line. Shared by capture, send-to-note, and move.
   */
  async insertIntoTarget(
    target: TFile,
    line: string,
    subLines: readonly string[] = [],
  ): Promise<boolean> {
    let inserted = false;
    await this.app.vault.process(target, (data) => {
      const { lines, eol } = splitEol(data);
      const settings = this.getSettings();
      const todo = parseTodoLine(line);

      let result: string;
      if (this.isProjectFile(target) && settings.maintainStatusHeaders && todo) {
        result = placeTodoInProject(lines, -1, statusOf(todo), line, subLines).join(eol);
      } else {
        while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
        lines.push(line, ...subLines, "");
        result = lines.join(eol);
      }
      inserted = true;
      this.remember(target.path, result);
      return result;
    });
    return inserted;
  }

  /**
   * Rewrite the todo's note block. Not an `applyEdit`: the todo
   * LINE is untouched, so there is no transform, no `done @` sync and no status
   * move — only the lines under it change.
   */
  async setNote(todo: TodoRecord, note: string): Promise<boolean> {
    const file = this.fileFor(todo);
    if (!file) return false;
    let ok = false;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const idx = findTodoLine(lines, todo);
      if (idx === -1) return data;
      if (parentLineOf(lines, idx) !== null) return data;
      const next = setNoteBlock(lines, idx, note);
      if (next === null) {
        // Unchanged, or refused (a line that would become a step or forge a
        // capsule). Refusal is silent-safe: nothing is written either way.
        return data;
      }
      const result = next.join(eol);
      // The note carries no ids, so any id loss here means the span maths went
      // wrong — abort rather than write it.
      const after = managedIds(result);
      for (const id of managedIds(data)) {
        if (!after.has(id)) {
          new Notice("MarkTodo: note not saved (safety check). No changes made.");
          return data;
        }
      }
      ok = true;
      this.remember(file.path, result);
      return result;
    });
    return ok;
  }

  /** Append a step after the parent’s existing note and steps, atomically. */
  async addStep(todo: TodoRecord, title: string): Promise<boolean> {
    const file = this.fileFor(todo);
    if (!file || /[\r\n]|<!--/.test(title)) return false;
    const text = title.trim();
    if (!text) return false;
    const line = `- [ ] ${text}`;
    let ok = false;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const idx = findTodoLine(lines, todo);
      if (idx === -1) return data;
      const parent = parseTodoLine(lines[idx]);
      if (!parent || parentLineOf(lines, idx) !== null) return data;
      const child = [...todoHierarchy(lines)].find(([, h]) => h.parentLine === idx);
      const indent = child ? parseTodoLine(lines[child[0]])!.indent : parent.indent + "    ";
      lines.splice(itemEndOf(lines, idx), 0, indent + line);
      const result = lines.join(eol);
      ok = true;
      this.remember(file.path, result);
      return result;
    });
    return ok;
  }

  async editStep(
    parent: TodoRecord,
    step: TodoStep,
    edit: { done: boolean } | { text: string } | { delete: true },
  ): Promise<boolean> {
    const file = this.fileFor(parent);
    if (!file) return false;
    let ok = false;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const idx = findTodoLine(lines, parent);
      if (idx < 0 || parentLineOf(lines, idx) !== null) return data;
      const out = editStepBlock(lines, idx, step, edit);
      if (!out) return data;
      const removed = "delete" in edit
        ? managedIds(lines.slice(step.line, itemEndOf(lines, step.line)).join("\n"))
        : new Set<string>();
      const result = out.join(eol);
      const after = managedIds(result);
      if ([...managedIds(data)].some((id) => !removed.has(id) && !after.has(id))) return data;
      ok = true;
      this.remember(file.path, result);
      return result;
    });
    return ok;
  }

  /**
   * Reorder a step among its siblings. `toIndex` counts siblings with the step
   * removed; checked steps are kept below open ones whatever index is asked.
   */
  async moveStep(parent: TodoRecord, step: TodoStep, toIndex: number): Promise<boolean> {
    const file = this.fileFor(parent);
    if (!file) return false;
    let ok = false;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const idx = findTodoLine(lines, parent);
      if (idx < 0 || parentLineOf(lines, idx) !== null) return data;
      const out = moveStepBlock(lines, idx, step, toIndex);
      if (!out) return data;
      const result = out.join(eol);
      const after = managedIds(result);
      if ([...managedIds(data)].some((id) => !after.has(id))) return data;
      ok = true;
      this.remember(file.path, result);
      return result;
    });
    return ok;
  }

  setPriority(todo: TodoRecord, priority: Priority): Promise<boolean> {
    return this.applyEdit(todo, (t) => coreSetPriority(t, priority), null);
  }

  /** Rewrite the todo's title, keeping its priority/due/done tokens. */
  setTitle(todo: TodoRecord, title: string): Promise<boolean> {
    return this.applyEdit(todo, (t) => coreSetTitle(t, title), null);
  }

  setDue(todo: TodoRecord, date: string | null): Promise<boolean> {
    return this.applyEdit(todo, (t) => coreSetDue(t, date), null);
  }

  /**
   * Set, change or (rule === null) remove a todo's `every @` rule. A todo that
   * starts repeating with no due date gets the rule's first date, so the series
   * has somewhere to step from.
   */
  setRepeat(todo: TodoRecord, rule: Recurrence | null): Promise<boolean> {
    return this.applyEdit(
      todo,
      (t) => {
        const next = setRecurrence(t, rule);
        return rule !== null && next.due === null ? coreSetDue(next, firstOccurrence(rule, localIsoDate(new Date()))) : next;
      },
      null,
    );
  }

  /** End a series: remove the rule and complete the todo, in one write. */
  completeAndStopRepeating(todo: TodoRecord): Promise<boolean> {
    return this.applyEdit(todo, (t) => coreSetStatus(setRecurrence(t, null), "DONE"), { toStatus: "DONE" });
  }

  /**
   * Re-date a set of todos to `date` — what the overdue band's "Pull forward"
   * does. Returns how many were actually written.
   *
   * On the Writer rather than in the view so both programs run ONE behaviour:
   * per-todo it is exactly `setDue`, so every rule that governs a single re-date
   * governs this too — the same parse, the same safety check, the same write.
   * There is no bulk file rewrite to get wrong.
   *
   * Sequential, not `Promise.all`: two todos in one note would otherwise race
   * for the same `vault.process`. Re-dating never moves a line between status
   * sections, so each pass re-finds the rest by id exactly where they were.
   */
  async pullForward(todos: readonly TodoRecord[], date: string): Promise<number> {
    let moved = 0;
    for (const todo of todos) {
      if (await this.setDue(todo, date)) moved += 1;
    }
    return moved;
  }

  adopt(todo: TodoRecord): Promise<boolean> {
    return this.applyEdit(todo, (t) => t, null);
  }

  /**
   * Within-column reorder: move `todo` directly before/after
   * `anchor` in the same note, keeping status and section (pure
   * `reorderTodoLine`). Cards from different notes can't be ordered relative
   * to each other in any file, so that's a no-op with a notice.
   */
  async reorderTodo(
    todo: TodoRecord,
    anchor: TodoRecord,
    position: "before" | "after",
  ): Promise<boolean> {
    if (todo.file !== anchor.file) {
      new Notice("MarkTodo: todos from different notes keep their own order.");
      return false;
    }
    const file = this.fileFor(todo);
    if (!file) return false;
    let ok = false;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const from = findTodoLine(lines, todo);
      const at = findTodoLine(lines, anchor);
      if (from === -1 || at === -1) return data;
      const out = reorderTodoLine(lines, from, at, position);
      if (out === null) return data;
      const result = out.join(eol);
      const after = managedIds(result);
      for (const id of managedIds(data)) {
        if (!after.has(id)) {
          new Notice("MarkTodo: write aborted (safety check). No changes made.");
          return data;
        }
      }
      ok = true;
      this.remember(file.path, result);
      return result;
    });
    return ok;
  }

  /**
   * Delete a parent and its owned note/steps. IDs outside the explicitly
   * deleted span remain protected by the safety check.
   */
  async deleteTodo(todo: TodoRecord): Promise<boolean> {
    const file = this.fileFor(todo);
    if (!file) return false;
    let ok = false;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const idx = findTodoLine(lines, todo);
      if (idx === -1) return data;
      if (parentLineOf(lines, idx) !== null) return data;
      const removedIds = managedIds(lines.slice(idx, itemEndOf(lines, idx)).join("\n"));
      // The confirmation covers the parent and its steps; only this span may vanish.
      lines.splice(idx, itemEndOf(lines, idx) - idx);
      const result = lines.join(eol);
      const after = managedIds(result);
      for (const id of managedIds(data)) {
        if (!removedIds.has(id) && !after.has(id)) {
          new Notice("MarkTodo: delete aborted (safety check). No changes made.");
          return data;
        }
      }
      ok = true;
      this.remember(file.path, result);
      return result;
    });
    return ok;
  }

  /**
   * Adopt a note: stamp ids on its unmanaged top-level todos, and give a fresh
   * id to any todo whose id is a copy (`planAdopt`). Returns the counts.
   */
  async adoptNote(file: TFile): Promise<{ adopted: number; retagged: number }> {
    let adopted = 0;
    let retagged = 0;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const plan = planAdopt(
        lines,
        (id) => this.idKeptElsewhere(id, file.path),
        (taken) => newTodoId(taken),
      );
      adopted = plan.adopted;
      retagged = plan.retagged;
      if (adopted + retagged === 0) return data;
      const result = plan.lines.join(eol);
      this.remember(file.path, result);
      return result;
    });
    return { adopted, retagged };
  }

  /** Adopt every project note. Totals across notes; `notes` = notes changed. */
  async adoptProjects(files: readonly TFile[]): Promise<{ adopted: number; retagged: number; notes: number }> {
    const total = { adopted: 0, retagged: 0, notes: 0 };
    // One at a time: each write is its own `Vault.process`, and a note's
    // result never depends on another's, so there is nothing to gain racing them.
    for (const file of files) {
      const { adopted, retagged } = await this.adoptNote(file);
      total.adopted += adopted;
      total.retagged += retagged;
      if (adopted + retagged > 0) total.notes++;
    }
    return total;
  }

  /**
   * Move a todo's entire line verbatim into another file.
   * Ordered INSERT-then-DELETE: we read the source line, write it into the
   * target first, then remove it from the source. If the target write fails the
   * source is untouched; if the source cleanup fails the todo is duplicated
   * (recoverable) rather than lost.
   */
  async moveTodo(todo: TodoRecord, targetPath: string): Promise<boolean> {
    const source = this.fileFor(todo);
    const target = this.app.vault.getAbstractFileByPath(targetPath);
    if (!source || !(target instanceof TFile) || source.path === targetPath) return false;

    // Read the current source line WITHOUT removing it yet.
    const { lines: srcLines } = splitEol(await this.app.vault.read(source));
    const srcIdx = findTodoLine(srcLines, todo);
    if (srcIdx === -1) return false;
    const cur = parseTodoLine(srcLines[srcIdx]);
    if (!cur || parentLineOf(srcLines, srcIdx) !== null) return false;
    const withId: Todo = cur.id ? cur : { ...cur, id: newTodoId() };
    const sourceBlock = srcLines.slice(srcIdx, itemEndOf(srcLines, srcIdx));
    const block = rootTodoBlock([serializeTodoLine(withId), ...sourceBlock.slice(1)]);
    const movedLine = block[0];
    // The todo's note and sub-items travel with it to the new note.
    const carried = block.slice(1);
    const transferredIds = managedIds(block.join("\n"));

    // 1. Insert into the TARGET first.
    if (!(await this.insertIntoTarget(target, movedLine, carried))) return false;

    // 2. Remove from the SOURCE (re-find against current bytes).
    await this.app.vault.process(source, (data) => {
      const { lines, eol } = splitEol(data);
      const idx = findTodoLine(lines, todo);
      if (idx === -1) return data; // already gone; target has it
      if (lines.slice(idx, itemEndOf(lines, idx)).join("\n") !== sourceBlock.join("\n")) {
        new Notice("MarkTodo: move left a duplicate because the source changed. Both copies were kept.");
        return data;
      }
      const before = managedIds(data);
      lines.splice(idx, itemEndOf(lines, idx) - idx);
      const result = lines.join(eol);
      const after = managedIds(result);
      for (const id of before) {
        if (!transferredIds.has(id) && !after.has(id)) {
          new Notice("MarkTodo: move left a duplicate (source cleanup skipped for safety).");
          return data;
        }
      }
      this.remember(source.path, result);
      return result;
    });
    return true;
  }

  /**
   * Move every DONE todo line to the bottom of a file. Intended
   * for flat notes; in project files DONE already lives under its `### Done`
   * section. Returns how many were moved.
   */
  async moveCompletedToBottom(file: TFile): Promise<number> {
    let moved = 0;
    await this.app.vault.process(file, (data) => {
      const { lines, eol } = splitEol(data);
      const done: string[] = [];
      const kept: string[] = [];
      const hierarchy = todoHierarchy(lines);
      for (let i = 0; i < lines.length;) {
        const t = parseTodoLine(lines[i]);
        if (t && statusOf(t) === "DONE" && hierarchy.get(i)?.parentLine === null) {
          const end = itemEndOf(lines, i);
          done.push(...lines.slice(i, end));
          moved++;
          i = end;
        } else {
          kept.push(lines[i++]);
        }
      }
      if (moved === 0) return data;
      while (kept.length > 0 && kept[kept.length - 1].trim() === "") kept.pop();
      const result = [...kept, ...done].join(eol);
      this.remember(file.path, result);
      return result;
    });
    return moved;
  }
}
