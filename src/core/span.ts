/**
 * Todo spans and note blocks.
 *
 * A todo on a line owns the lines indented under it. Two views of that:
 *
 * - **item span** — the todo line plus EVERY deeper-indented line under it, nested
 *   todo lines included. This is what a *move* carries: relocating a todo must
 *   take its note and any sub-items with it, or they are stranded under whatever
 *   heading the todo used to live in (silently — no parser would complain).
 * - **note block** — the deeper-indented NON-todo lines at the head of the span.
 *   A nested `- [ ]` ends it: steps have their own hierarchy and are never part of
 *   the note.
 *
 * A blank line ends both. That is the pre-existing reorder rule, and
 * keeping it means one span rule in the codebase rather than two that mostly agree.
 *
 * There is no marker and no capsule key for a note: the block IS the note. A
 * cached "has note" flag would desync the moment someone edited the block in a
 * note editor, so presence is always recomputed from the bytes.
 *
 * PURE — no Obsidian, no IO. Copied byte-identically by the companion app.
 */
import { parseTodoLine } from "./parse";

function indentOf(line: string): number {
  return /^\s*/.exec(line)![0].length;
}

/**
 * Index just past the todo item at `idx`: its line plus any following lines
 * indented deeper (note lines, sub-items). `idx` itself is assumed to be a todo
 * line; a blank line or a line at or left of the todo's indent ends the item.
 */
export function itemEndOf(lines: readonly string[], idx: number): number {
  if (idx < 0 || idx >= lines.length) return Math.max(idx, 0);
  const indent = indentOf(lines[idx]);
  let end = idx + 1;
  while (end < lines.length && lines[end].trim() !== "" && indentOf(lines[end]) > indent) {
    end++;
  }
  return end;
}

/**
 * The raw note lines under the todo at `idx` — the head of its item span, up to
 * the first nested todo line. Empty when the todo has no note.
 */
export function noteLinesOf(lines: readonly string[], idx: number): string[] {
  const end = itemEndOf(lines, idx);
  const out: string[] = [];
  for (let i = idx + 1; i < end; i++) {
    if (parseTodoLine(lines[i])) break; // a nested todo ends the note
    out.push(lines[i]);
  }
  return out;
}

/**
 * The todo's note as display text: its lines with the block's own base indent
 * removed, joined with `\n`. `""` when there is no note.
 *
 * Dedent is by the FIRST note line's indent, and only where a line actually
 * carries that prefix — so a deeper-indented continuation inside the note keeps
 * its relative shape, and a ragged block is never corrupted by over-trimming.
 */
export function noteOf(lines: readonly string[], idx: number): string {
  const raw = noteLinesOf(lines, idx);
  if (raw.length === 0) return "";
  const base = /^\s*/.exec(raw[0])![0];
  return raw
    .map((l) => (base !== "" && l.startsWith(base) ? l.slice(base.length) : l.trimStart()))
    .join("\n")
    .trimEnd();
}

/** Default indent for a new note block: the todo's own indent plus four spaces. */
const NOTE_INDENT = "    ";

/**
 * Rewrite the note block under the todo at `idx`. Returns a NEW lines array, or
 * `null` when nothing would change (so callers can skip the write entirely).
 *
 * `note` is display text — the dedented form `noteOf` returns. It is re-indented
 * under the todo, reusing the existing block's indent when there is one so a
 * hand-indented note keeps its shape, and otherwise the todo's indent + 4.
 *
 * REFUSED (returns null, writes nothing):
 *  - a line that would parse as a todo — it would silently end the note block
 *    and become a step the person never asked for;
 *  - a line containing `<!--` — it could forge a capsule.
 * Same spirit as `setTitle`, which refuses `<!--` for the same reason.
 */
export function setNoteBlock(
  lines: readonly string[],
  idx: number,
  note: string,
): string[] | null {
  if (idx < 0 || idx >= lines.length) return null;

  const existing = noteLinesOf(lines, idx);
  const body = note.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  // Blank lines are DROPPED, not preserved: a blank ends the block, so a
  // note carrying one could not round-trip — the lines after it would be read
  // as loose text belonging to no todo. Better to normalize on write than to
  // hand back something the next index would disagree with.
  const parts = body === "" ? [] : body.split("\n").filter((p) => p.trim() !== "");

  for (const part of parts) {
    if (part.includes("<!--")) return null;
    if (parseTodoLine(part)) return null;
  }

  const indent =
    existing.length > 0
      ? (/^\s*/.exec(existing[0])![0] ?? NOTE_INDENT)
      : indentOf(lines[idx]) === 0
        ? NOTE_INDENT
        : /^\s*/.exec(lines[idx])![0] + NOTE_INDENT;

  const rendered = parts.map((part) => indent + part.trim());

  const out = [
    ...lines.slice(0, idx + 1),
    ...rendered,
    ...lines.slice(idx + 1 + existing.length),
  ];
  return out.join("\n") === lines.join("\n") ? null : out;
}


export interface TodoAncestry {
  parentLine: number | null;
  depth: number;
  parentText: string | null;
}

/** Derive hierarchy using the exact blank/dedent boundaries of itemEndOf. */
export function todoHierarchy(lines: readonly string[]): Map<number, TodoAncestry> {
  const result = new Map<number, TodoAncestry>();
  const stack: { line: number; indent: number; text: string }[] = [];
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    const indent = indentOf(text);
    while (stack.length && (text.trim() === "" || indent <= stack[stack.length - 1].indent)) stack.pop();
    const todo = parseTodoLine(text);
    if (!todo) continue;
    const parent = stack.at(-1);
    result.set(line, { parentLine: parent?.line ?? null, depth: stack.length, parentText: parent?.text ?? null });
    stack.push({ line, indent, text: todo.displayText });
  }
  return result;
}

/** Recompute against current bytes, never a stale indexed parent line. */
export function parentLineOf(lines: readonly string[], idx: number): number | null {
  return todoHierarchy(lines).get(idx)?.parentLine ?? null;
}

/** Detach an item for placement at the root, preserving relative child/note indent. */
export function rootTodoBlock(block: readonly string[]): string[] {
  const prefix = /^\s*/.exec(block[0] ?? "")![0];
  return block.map((line) => line.startsWith(prefix) ? line.slice(prefix.length) : line);
}

/** One step and the lines it owns: [start, end). */
interface StepBlock { start: number; end: number; done: boolean }

const isChecked = (line: string): boolean => parseTodoLine(line)?.glyph === "x";

/**
 * The step at `stepLine` and its siblings (the other steps under the same
 * immediate parent), as contiguous blocks. `null` when anything other than
 * those blocks sits between the first and last sibling: such a stray line has
 * no owner to travel with, so reordering around it is refused.
 */
function siblingStepBlocks(lines: readonly string[], stepLine: number): { blocks: StepBlock[]; at: number } | null {
  const hierarchy = todoHierarchy(lines);
  const owner = hierarchy.get(stepLine)?.parentLine;
  if (owner == null) return null;
  const blocks: StepBlock[] = [];
  for (const [line, h] of hierarchy) {
    if (h.parentLine !== owner) continue;
    const start = line;
    if (blocks.length && blocks[blocks.length - 1].end !== start) return null;
    blocks.push({ start, end: itemEndOf(lines, start), done: isChecked(lines[start]) });
  }
  const at = blocks.findIndex((b) => b.start === stepLine);
  return at < 0 ? null : { blocks, at };
}

/** Rewrite the sibling run in `order`, leaving every line outside it alone. */
function arrange(lines: readonly string[], blocks: StepBlock[], order: StepBlock[]): string[] {
  return [
    ...lines.slice(0, blocks[0].start),
    ...order.flatMap((b) => lines.slice(b.start, b.end)),
    ...lines.slice(blocks[blocks.length - 1].end),
  ];
}

/**
 * Move the step at `stepLine` to `toIndex` among its siblings (an index into the
 * list with the step removed), clamped so open steps stay above checked ones.
 */
function placeStep(lines: readonly string[], stepLine: number, toIndex: number): string[] {
  const found = siblingStepBlocks(lines, stepLine);
  if (!found) return [...lines];
  const { blocks, at } = found;
  const moving = blocks[at];
  const rest = blocks.filter((_, i) => i !== at);
  const open = rest.filter((b) => !b.done).length;
  const [lo, hi] = moving.done ? [open, rest.length] : [0, open];
  const index = Math.min(Math.max(toIndex, lo), hi);
  return arrange(lines, blocks, [...rest.slice(0, index), moving, ...rest.slice(index)]);
}

/**
 * Keep a just-toggled step in its place in the order: a checked step goes to
 * the bottom of its siblings, a reopened one to the end of the open steps.
 */
function settleStep(lines: readonly string[], stepLine: number): string[] {
  // The end of its group either way: the bottom when checked, the last open slot when not.
  return placeStep(lines, stepLine, Infinity);
}

/**
 * Reorder an existing step among its siblings. `toIndex` counts siblings with
 * the step itself removed; it is clamped so checked steps stay at the bottom.
 * `null` on a stale step or when nothing would change.
 */
export function moveStepBlock(
  lines: readonly string[],
  parent: number,
  step: { line: number; text: string; done: boolean },
  toIndex: number,
): string[] | null {
  const end = itemEndOf(lines, parent);
  const current = parseTodoLine(lines[step.line] ?? "");
  if (step.line <= parent || step.line >= end || !current ||
      current.displayText !== step.text || (current.glyph === "x") !== step.done) return null;
  const out = placeStep(lines, step.line, toIndex);
  return out.join("\n") === lines.join("\n") ? null : out;
}

/** Edit only an existing step inside the supplied parent’s current item span. */
export function editStepBlock(
  lines: readonly string[],
  parent: number,
  step: { line: number; text: string; done: boolean },
  edit: { done: boolean } | { text: string } | { delete: true },
): string[] | null {
  const end = itemEndOf(lines, parent);
  const current = parseTodoLine(lines[step.line] ?? "");
  if (step.line <= parent || step.line >= end || !current ||
      current.displayText !== step.text || (current.glyph === "x") !== step.done) return null;
  const out = [...lines];
  if ("delete" in edit) {
    out.splice(step.line, itemEndOf(lines, step.line) - step.line);
  } else if ("done" in edit) {
    out[step.line] = lines[step.line].replace(/^(\s*[-*+] \[).(\])/, `$1${edit.done ? "x" : " "}$2`);
    const settled = settleStep(out, step.line);
    return settled.join("\n") === lines.join("\n") ? null : settled;
  } else {
    const text = edit.text.trim();
    if (!text || /[\r\n]|<!--/.test(text)) return null;
    const capsule = /\s*<!--\s*mt\s+.*?-->\s*$/.exec(lines[step.line])?.[0] ?? "";
    out[step.line] = `${current.indent}${current.bullet} [${current.glyph}] ${text}${capsule}`;
  }
  return out.join("\n") === lines.join("\n") ? null : out;
}

/** Check every step owned by a parent, preserving all bytes except checkbox glyphs. */
export function completeStepsOf(lines: readonly string[], parent: number): string[] {
  const out = [...lines];
  if (!parseTodoLine(lines[parent] ?? "")) return out;
  const end = itemEndOf(lines, parent);
  for (let i = parent + 1; i < end; i++) {
    if (parseTodoLine(lines[i])) {
      out[i] = lines[i].replace(/^(\s*[-*+] \[).(\])/, "$1x$2");
    }
  }
  return out;
}

/**
 * The step lines for a todo being created: one plain checkbox per non-empty
 * title, indented under a parent with `parentIndent`, open steps first and
 * checked ones at the bottom (source order kept within each). A parent created
 * as done checks every step, as completing one would. `null` when a title
 * spans lines or could forge a capsule.
 */
export function newStepLines(
  parentIndent: string,
  steps: readonly { text: string; done: boolean }[],
  parentDone = false,
): string[] | null {
  const kept = steps.map((s) => ({ text: s.text.trim(), done: parentDone || s.done })).filter((s) => s.text !== "");
  if (kept.some((s) => /[\r\n]|<!--/.test(s.text))) return null;
  const ordered = [...kept.filter((s) => !s.done), ...kept.filter((s) => s.done)];
  return ordered.map((s) => `${parentIndent}${NOTE_INDENT}- [${s.done ? "x" : " "}] ${s.text}`);
}
