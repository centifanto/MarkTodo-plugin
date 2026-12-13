/**
 * The notice after a repeat: "Repeated. Next due Mon, Dec 21" with Undo.
 *
 * A reused todo jumps straight back to Backlog, so a mistaken tap would look
 * like nothing happened except a moved date. Undo puts the note back exactly
 * as it was (`Writer.undoRepeat`), and only while nothing has changed since.
 * Holds the one repeat it was made for, for as long as the notice shows.
 */
import { Notice } from "obsidian";
import { localIsoDate } from "../core/dates";
import { friendlyDate } from "../ui/dates";
import { type RepeatInfo, type Writer } from "./writer";

/** How long the notice (and its Undo) stays up. */
const UNDO_MS = 8000;

export function showRepeatNotice(writer: Writer, info: RepeatInfo): void {
  let undo: HTMLButtonElement | null = null;
  const message = createFragment((f) => {
    f.appendText(`MarkTodo: repeated. Next due ${friendlyDate(info.due, localIsoDate(new Date()))}.`);
    undo = f.createEl("button", { text: "Undo", cls: "marktodo-notice-undo" });
  });
  const notice = new Notice(message, UNDO_MS);
  undo!.addEventListener("click", (evt) => {
    evt.stopPropagation();
    notice.hide();
    void writer.undoRepeat(info).then((ok) => {
      new Notice(ok ? "MarkTodo: repeat undone." : "MarkTodo: can't undo, the note has changed since.");
    });
  });
}
