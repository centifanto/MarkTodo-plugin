/**
 * Drag-to-reorder for a step row's grip handle, shared by the todo editor and
 * the New todo dialog. Pointer events, so a mouse and a finger work alike; the
 * handle carries `touch-action: none` in the stylesheet so a drag never scrolls.
 */
export interface StepDragOptions {
  handle: HTMLElement;
  row: HTMLElement;
  /** The rows this step can move among, in order, including its own. */
  siblings: () => HTMLElement[];
  /** Turn a wanted index (siblings with this one removed) into an allowed one. */
  clamp: (to: number) => number;
  /** Called on drop when the position changed; `to` is as `clamp` returned. */
  onDrop: (to: number) => void;
}

export function attachStepDrag({ handle, row, siblings, clamp, onDrop }: StepDragOptions): void {
  handle.onpointerdown = (e): void => {
    if (e.button !== 0) return;
    const all = siblings();
    const from = all.indexOf(row);
    const rest = all.filter((r) => r !== row);
    if (from < 0 || rest.length === 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    row.addClass("is-dragging");
    let to = from;
    const clear = (): void => rest.forEach((r) => r.removeClass("is-drop-before", "is-drop-after"));
    handle.onpointermove = (ev): void => {
      const slot = rest.findIndex((r) => {
        const rect = r.getBoundingClientRect();
        return ev.clientY < rect.top + rect.height / 2;
      });
      to = clamp(slot < 0 ? rest.length : slot);
      clear();
      if (to === from) return;
      if (to < rest.length) rest[to].addClass("is-drop-before");
      else rest[rest.length - 1].addClass("is-drop-after");
    };
    const end = (ev: PointerEvent): void => {
      handle.onpointermove = null;
      handle.onpointerup = null;
      handle.onpointercancel = null;
      clear();
      row.removeClass("is-dragging");
      if (ev.type === "pointerup" && to !== from) onDrop(to);
    };
    handle.onpointerup = end;
    handle.onpointercancel = end;
  };
}

/** The allowed index for a step: open steps stay above checked ones. */
export function clampStepIndex(done: boolean, restDone: readonly boolean[], to: number): number {
  const open = restDone.filter((d) => !d).length;
  const [lo, hi] = done ? [open, restDone.length] : [0, open];
  return Math.min(Math.max(to, lo), hi);
}
