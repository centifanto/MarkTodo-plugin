import { type App, Modal, Setting } from "obsidian";
import { THEME_CLASS } from "./themeStyles";
import { buildDueControl } from "./dueField";
import { type NextWeekDay } from "../ui/dates";

/**
 * Minimal date picker for setting/clearing a todo's due date. A quick pick
 * (Today / Tomorrow / Next week) is the whole answer, so it sets and closes in
 * one click; a typed date waits for Set.
 */
export class DueModal extends Modal {
  private value: string | null;

  constructor(
    app: App,
    current: string | null,
    private nextWeekDay: NextWeekDay,
    private onSubmit: (date: string | null) => void,
  ) {
    super(app);
    this.modalEl.addClass(THEME_CLASS);
    this.value = current;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("marktodo-todo-modal");
    contentEl.createEl("h3", { text: "Set due date" });

    buildDueControl(contentEl.createDiv({ cls: "marktodo-field-control" }), {
      value: this.value,
      nextWeekDay: this.nextWeekDay,
      onChange: (date) => {
        this.value = date;
      },
      onQuickPick: (date) => this.submit(date),
    });

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Clear").onClick(() => this.submit(null)))
      .addButton((b) =>
        b
          .setButtonText("Set")
          .setCta()
          .onClick(() => this.submit(this.value)),
      );
  }

  private submit(date: string | null): void {
    this.onSubmit(date);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
