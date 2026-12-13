/**
 * Todo id generator.
 *
 * Shared by both programs: the companion app runs this exact file (its copy of
 * `core/`), so ids written from Obsidian and from the phone into the SAME `.md`
 * files have one format — 62-char alphabet, 8 chars. `Math.random()` is used
 * because the app's Hermes runtime lacks `crypto.getRandomValues()`; it's fine
 * for ids that only need to be unique within a vault.
 */

export const ID_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Generate a random id (default 8 chars) from `[A-Za-z0-9]`. */
export function generateId(length = 8): string {
  let id = "";
  for (let i = 0; i < length; i++) {
    id += ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)];
  }
  return id;
}

/** Draws before `generateUniqueId` gives up: only a broken `isTaken` gets here. */
const MAX_DRAWS = 20;

/**
 * A random id that `isTaken` says nobody uses yet. In a 62^8 space a real
 * collision is vanishingly rare; the check exists for the cases that are NOT
 * random, and costs one lookup per draw. Throws when every draw is taken,
 * which only a broken `isTaken` (e.g. one that always says yes) can cause.
 */
export function generateUniqueId(isTaken: (id: string) => boolean, length = 8): string {
  for (let i = 0; i < MAX_DRAWS; i++) {
    const id = generateId(length);
    if (!isTaken(id)) return id;
  }
  throw new Error(`MarkTodo: no free id after ${MAX_DRAWS} draws`);
}
