/**
 * The repeat control the todo editor and the "Repeat" dialog share: one-tap
 * presets, a Custom rule typed as it is written in the note (`2 weeks`,
 * `mon,thu`, `month on 15`), Count from (due date or completion), and a preview
 * of the date completing it today would give. It edits the same `every @`
 * token a person can type, through `Writer.setRepeat`.
 */
import { localIsoDate } from "../core/dates";
import {
  type Recurrence,
  firstOccurrence,
  formatRecurrence,
  nextOccurrence,
  parseRecurrenceRule,
} from "../core/recurrence";
import { friendlyDate } from "../ui/dates";
import { REPEAT_PRESETS, presetIndexOf } from "../ui/repeat";

export interface RepeatControlOptions {
  value: Recurrence | null;
  /** The todo's due date, for the preview. */
  due: string | null;
  /** A change made HERE: a preset, a committed custom rule, Count from, or None. */
  onChange: (rule: Recurrence | null) => void;
  /** Offer "Complete and stop repeating" while the todo repeats (the todo editor). */
  onStop?: () => void;
}

/**
 * Build the control into `control` (a `.marktodo-field-control`). Returns a
 * setter for when the rule or due date changes from outside; it redraws
 * without calling `onChange`.
 */
export function buildRepeatControl(
  control: HTMLElement,
  opts: RepeatControlOptions,
): (rule: Recurrence | null, due: string | null) => void {
  let rule = opts.value;
  let due = opts.due;
  let customOpen = rule !== null && presetIndexOf(rule) === -1;

  const presets = control.createDiv({ cls: "marktodo-chip-row mod-repeat" });
  const none = presets.createEl("button", { cls: "marktodo-chip", text: "None" });
  const presetChips = REPEAT_PRESETS.map((p) => presets.createEl("button", { cls: "marktodo-chip", text: p.label }));
  const custom = presets.createEl("button", { cls: "marktodo-chip", text: "Custom…" });

  const input = control.createEl("input", {
    type: "text",
    cls: "marktodo-repeat-custom",
    attr: { placeholder: "Like 2 weeks, mon,thu or month on 15", "aria-label": "Custom repeat" },
  });

  const from = control.createDiv({ cls: "marktodo-chip-row mod-repeat-from" });
  from.createSpan({ cls: "marktodo-repeat-from-label", text: "Count from" });
  const fromDue = from.createEl("button", { cls: "marktodo-chip", text: "Due date" });
  const fromDone = from.createEl("button", { cls: "marktodo-chip", text: "Completion" });

  const hint = control.createDiv({ cls: "marktodo-field-hint" });
  const stop = opts.onStop
    ? control.createEl("button", { cls: "marktodo-repeat-stop", text: "Complete and stop repeating" })
    : null;

  const preview = (): string => {
    if (rule === null) return "";
    const today = localIsoDate(new Date());
    const next = nextOccurrence(rule, due ?? firstOccurrence(rule, today), today);
    return `Completing it today makes it due ${friendlyDate(next, today)}.`;
  };

  const show = (): void => {
    const preset = presetIndexOf(rule);
    none.toggleClass("is-active", rule === null);
    presetChips.forEach((chip, i) => chip.toggleClass("is-active", !customOpen && i === preset));
    custom.toggleClass("is-active", customOpen);
    input.toggle(customOpen);
    if (customOpen && document.activeElement !== input) {
      input.value = rule === null ? "" : formatRecurrence({ ...rule, afterDone: false });
    }
    from.toggle(rule !== null);
    fromDue.toggleClass("is-active", rule !== null && !rule.afterDone);
    fromDone.toggleClass("is-active", rule?.afterDone === true);
    hint.setText(preview());
    stop?.toggle(rule !== null);
  };

  const change = (next: Recurrence | null): void => {
    rule = next;
    show();
    opts.onChange(next);
  };

  none.onclick = (): void => {
    customOpen = false;
    change(null);
  };
  presetChips.forEach((chip, i) => {
    chip.onclick = (): void => {
      customOpen = false;
      change({ ...REPEAT_PRESETS[i].rule, afterDone: rule?.afterDone ?? false });
    };
  });
  custom.onclick = (): void => {
    customOpen = true;
    show();
    input.focus();
  };
  input.onchange = (): void => {
    const parsed = parseRecurrenceRule(input.value);
    if (parsed === null) {
      hint.setText(input.value.trim() === "" ? preview() : "Not a repeat MarkTodo can read. Try 2 weeks, mon,thu or month on 15.");
      return;
    }
    // `after done` typed here wins; otherwise Count from keeps its setting.
    change({ ...parsed, afterDone: parsed.afterDone || (rule?.afterDone ?? false) });
  };
  input.onkeydown = (evt): void => {
    if (evt.key === "Enter") {
      evt.preventDefault();
      input.blur();
    }
  };
  fromDue.onclick = (): void => {
    if (rule !== null) change({ ...rule, afterDone: false });
  };
  fromDone.onclick = (): void => {
    if (rule !== null) change({ ...rule, afterDone: true });
  };
  if (stop) stop.onclick = (): void => opts.onStop?.();

  show();
  return (next, nextDue) => {
    rule = next;
    due = nextDue;
    if (next !== null && presetIndexOf(next) === -1) customOpen = true;
    show();
  };
}
