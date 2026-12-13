/**
 * Pure data for the MarkTodo Inbox view. The Inbox
 * is a view, not a note: what still needs filing or adopting, in two sections —
 *
 *  - Loose todos: managed todos in ordinary notes, grouped by note.
 *  - Unmanaged:   plain checkboxes with no id, in ANY note — ordinary notes and
 *                 project notes alike (project ones are marked), grouped by
 *                 note, each one click from Manage (optional, setting-gated).
 *                 A project note gains id-less todos when something without
 *                 MarkTodo writes to it (another device, a sync client, a
 *                 script); this is where they surface.
 *
 * Checked-off todos are hidden, so the Inbox can actually reach empty; a todo
 * leaves the view when it's moved into a project. No Obsidian imports.
 */
import { statusOf, type TodoRecord } from "../core/types";
import { buildListGroups, type LabeledGroup } from "./viewData";

export interface InboxSections {
  loose: LabeledGroup[];
  unmanaged: LabeledGroup[];
  looseCount: number;
  unmanagedCount: number;
}

/** Badge on an Unmanaged group whose note is a project. */
export const PROJECT_BADGE = "project";

/** Split not-done todos into the Inbox view's sections. */
export function buildInboxSections(
  todos: readonly TodoRecord[],
  opts: { showUnmanaged: boolean },
): InboxSections {
  const open = todos.filter((t) => t.parentLine == null && statusOf(t) !== "DONE");
  const loose = open.filter((t) => t.id !== null && t.project === null);
  const unmanaged = opts.showUnmanaged ? open.filter((t) => t.id === null) : [];
  return {
    loose: buildListGroups(loose, "note"),
    unmanaged: buildListGroups(unmanaged, "note").map((g) =>
      g.todos[0]?.project != null ? { ...g, badge: PROJECT_BADGE } : g,
    ),
    looseCount: loose.length,
    unmanagedCount: unmanaged.length,
  };
}
