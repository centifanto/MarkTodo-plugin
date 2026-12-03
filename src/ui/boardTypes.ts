import { type Phase, type Status, type TodoRecord } from "../core/types";

/** A draggable card. `id` must be stable + unique for svelte-dnd-action. */
export interface Card {
  id: string;
  todo: TodoRecord;
}

export interface Column {
  status: Status;
  label: string;
  /** The status's phase — the board rules a line where Plan gives way to Active. */
  phase: Phase;
  cards: Card[];
}

/** The imperative handle a mounted `Board` exposes to its host view. */
export interface BoardInstance {
  /** False when the board is mid-drag and ignored the data — the host must not count it as drawn. */
  setData(columns: Column[]): boolean;
  isDragging(): boolean;
}
