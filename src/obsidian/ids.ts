/**
 * Where every NEW todo id in the plugin comes from. No Obsidian imports.
 *
 * `newTodoId` never hands out an id the index already knows, so a fresh id
 * can't collide with a todo elsewhere in the vault. The lookup is installed
 * once by the plugin (`setIdLookup`, pointing at the index) rather than threaded
 * through every caller: ids are minted from editor extensions, suggesters,
 * modals and the writer, and each would otherwise need the index passed in.
 * Until it is installed (and in Lightweight mode, where the index never
 * starts) the lookup knows nothing, and ids are plain random — as before.
 */
import { generateUniqueId } from "../core/id";

let lookup: (id: string) => boolean = () => false;

/** Point new ids at the vault's known ids. Called once, by the plugin. */
export function setIdLookup(isKnown: (id: string) => boolean): void {
  lookup = isKnown;
}

/**
 * A new todo id no indexed todo uses. `alsoTaken` covers ids not in the index
 * yet — ones in the text being written, or minted earlier in the same write.
 */
export function newTodoId(alsoTaken?: ReadonlySet<string>): string {
  return generateUniqueId((id) => lookup(id) || (alsoTaken?.has(id) ?? false));
}

/**
 * Does an indexed todo use this id? For checks that must not mint a new id
 * themselves (a repeat's copy id). False in Lightweight mode, where the index
 * never starts.
 */
export function isKnownId(id: string): boolean {
  return lookup(id);
}
