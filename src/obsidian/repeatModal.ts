import { type App, Modal, Setting } from "obsidian";
import { type Recurrence } from "../core/recurrence";
import { THEME_CLASS } from "./themeStyles";
import { buildRepeatControl } from "./repeatField";

/**
 * The "Repeat…" dialog from the todo menu: the editor's repeat control on its
 * own. Changes wait for Set; Remove stops the repeat.
 */
export class RepeatModal extends Modal {
  private value: Recurrence | null;

  constructor(
    app: App,
    current: Recurrence | null,
    private due: string | null,
    private onSubmit: (rule: Recurrence | null) => void,
  ) {
    super(app);
    this.modalEl.addClass(THEME_CLASS);
    this.value = current;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("marktodo-todo-modal");
    contentEl.createEl("h3", { text: "Repeat" });

    buildRepeatControl(contentEl.createDiv({ cls: "marktodo-field-control" }), {
      value: this.value,
      due: this.due,
      onChange: (rule) => {
        this.value = rule;
      },
    });

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Remove").onClick(() => this.submit(null)))
      .addButton((b) =>
        b
          .setButtonText("Set")
          .setCta()
          .onClick(() => this.submit(this.value)),
      );
  }

  private submit(rule: Recurrence | null): void {
    this.onSubmit(rule);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
