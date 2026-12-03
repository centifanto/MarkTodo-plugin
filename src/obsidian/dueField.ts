/**
 * The due-date control every dialog shares: the date input, a clear button, and
 * the app's quick picks underneath — Today, Tomorrow, Next week (as the
 * "Next week means" setting defines it). One builder so the todo editor, the
 * New todo dialog and the "Set due date" dialog can never drift apart.
 */
import { setIcon } from "obsidian";
import { localIsoDate } from "../core/dates";
import { quickDueChoices, type NextWeekDay } from "../ui/dates";

export interface DueControlOptions {
  value: string | null;
  nextWeekDay: NextWeekDay;
  /** A change made HERE — typed, picked from a chip, or cleared. */
  onChange: (date: string | null) => void;
  /** A chip instead of `onChange`, for a dialog where a chip is the whole answer. */
  onQuickPick?: (date: string) => void;
}

/**
 * Build the control into `control` (a `.marktodo-field-control`). Returns a
 * setter for when the date changes from outside (the New todo dialog's title
 * tokens) — it redraws without calling `onChange`.
 */
export function buildDueControl(control: HTMLElement, opts: DueControlOptions): (date: string | null) => void {
  const input = control.createEl("input", { type: "date", value: opts.value ?? "" });
  const clear = control.createEl("button", {
    cls: "marktodo-field-clear clickable-icon",
    attr: { "aria-label": "Clear due date", title: "Clear due date" },
  });
  setIcon(clear, "x");

  // Today is read when the dialog opens: one left open past midnight still
  // offers the day it was opened on, as the app's picker does.
  const choices = quickDueChoices(localIsoDate(new Date()), opts.nextWeekDay);
  const row = control.createDiv({ cls: "marktodo-chip-row mod-due" });
  const chips = choices.map(({ label, date }) => {
    const chip = row.createEl("button", { cls: "marktodo-chip", text: label, attr: { title: date } });
    chip.onclick = (): void => {
      show(date);
      (opts.onQuickPick ?? opts.onChange)(date);
    };
    return chip;
  });

  // An empty date field has nothing to clear, and capture usually opens with
  // one — a live "✕" beside it is a control that does nothing.
  const show = (date: string | null): void => {
    input.value = date ?? "";
    clear.toggle(date !== null);
    chips.forEach((chip, i) => chip.toggleClass("is-active", choices[i].date === date));
  };
  show(opts.value);

  input.onchange = (): void => {
    const date = input.value || null;
    show(date);
    opts.onChange(date);
  };
  clear.onclick = (): void => {
    show(null);
    opts.onChange(null);
  };
  return show;
}
