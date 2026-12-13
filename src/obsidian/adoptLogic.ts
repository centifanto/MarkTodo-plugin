/**
 * PURE adopt planning (no Obsidian / IO): which lines of a note get a new id.
 * The writer runs it inside `Vault.process`, so it always sees the current text.
 *
 * Two jobs, both on top-level todos only (a step never gets an id of its own):
 *  - ADOPT: a todo with no capsule gets a fresh id.
 *  - RETAG: a todo whose id is a copy gets a fresh one. Copying a todo line
 *    copies its capsule, and two todos sharing an id is one todo to the index —
 *    the other silently drops out of every lookup. A copy is an id seen earlier
 *    in the same note, or one the vault says another note keeps (see
 *    `keptElsewhere`). The first holder keeps the id; only the copy changes.
 *
 * Only the id changes: the line is re-serialized with the new capsule, exactly
 * as adopting a single todo always has.
 */
import { parseTodoLine } from "../core/parse";
import { serializeTodoLine } from "../core/serialize";
import { todoHierarchy } from "../core/span";

export interface AdoptPlan {
  lines: string[];
  /** Todos that had no id and now have one. */
  adopted: number;
  /** Todos whose copied id was replaced. */
  retagged: number;
}

/**
 * Plan an adopt pass over one note's lines.
 *
 * `keptElsewhere(id)` — does another note keep this id? The caller decides
 * which note wins a cross-note duplicate; it must answer so that exactly one
 * note keeps each id, whichever note is adopted first.
 * `newId(taken)` — a fresh id outside `taken` (every id in this note, plus the
 * ones minted so far in this pass) and outside the vault.
 */
export function planAdopt(
  lines: readonly string[],
  keptElsewhere: (id: string) => boolean,
  newId: (taken: ReadonlySet<string>) => string,
): AdoptPlan {
  const out = [...lines];
  const hierarchy = todoHierarchy(out);
  const taken = new Set<string>();
  for (const line of out) {
    const t = parseTodoLine(line);
    if (t?.id) taken.add(t.id);
  }
  const kept = new Set<string>();
  let adopted = 0;
  let retagged = 0;
  for (let i = 0; i < out.length; i++) {
    if (hierarchy.get(i)?.parentLine !== null) continue; // not a top-level todo
    const t = parseTodoLine(out[i]);
    if (!t) continue;
    if (t.id !== null && !kept.has(t.id) && !keptElsewhere(t.id)) {
      kept.add(t.id);
      continue;
    }
    const id = newId(taken);
    taken.add(id);
    kept.add(id);
    out[i] = serializeTodoLine({ ...t, id });
    if (t.id === null) adopted++;
    else retagged++;
  }
  return { lines: out, adopted, retagged };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * What an adopt did, as a sentence fragment ("adopted 3 todos and gave 1
 * copied todo a new id"), or null when it did nothing.
 */
export function adoptSummary(r: { adopted: number; retagged: number }): string | null {
  const parts: string[] = [];
  if (r.adopted > 0) parts.push(`adopted ${plural(r.adopted, "todo", "todos")}`);
  if (r.retagged > 0) parts.push(`gave ${plural(r.retagged, "copied todo", "copied todos")} a new id`);
  return parts.length > 0 ? parts.join(" and ") : null;
}
