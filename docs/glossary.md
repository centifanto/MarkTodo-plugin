# Glossary: words users see

One word per idea, the same in the app and the Obsidian plugin. Check any new
button, command, message or setting against this list. If a label needs a word
that isn't here, add it here first, in both repos.

| Word | Means | Not for | Code name |
|---|---|---|---|
| **Managed / Unmanaged** | A todo with / without a MarkTodo ID (the hidden `<!-- mt id=… -->` capsule). The only words for that state. | — | `id !== null` / `mt_id` |
| **Manage** | Give an unmanaged checkbox an ID, so MarkTodo takes it over: it shows in lists, boards and reminders. Buttons: **Manage**, **Manage all**. | Anything else. No "Manage groups", "Manage projects". | `adopt` (`adoptNote`, `planAdopt`, `{type: 'adopt'}`) |
| **Convert** | A note becomes a project (**Convert note to project**). | Todos or lines. | `convertNoteToProject` |
| **Capture** | Add a new todo quickly (quick add, the `mtodo` trigger). | Managing an existing checkbox. | `capture.ts` |
| **Repeat** | A todo with an `every @` rule comes back when it is completed. Labels: the **Repeat** field, **Count from**, **Complete and stop repeating**, "Repeated. Next due …". Setting: **Reuse the todo** / **Keep a copy in Done**. | Reminders (`notify @`). Not "recur" or "recurring" in anything users see. | `recurrence.ts`, `repeatTodo`, `repeatMode` |

**Retired words:** don't use these for the ideas above. *Adopt* (the code
name only; never show it to users), *track*, *claim*.

**Spelling:** write **ID** / **IDs** in capitals in everything users read, README
and release notes included. Lowercase `id` is only for code and the capsule
(`<!-- mt id=… -->`).

Ordinary English is fine in prose ("managing your todos in Obsidian"). The
rule is for buttons, commands, messages, hints and settings.
