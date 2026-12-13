![MarkTodo: Markdown todos, designed for mobile. Three panes, six statuses, your own files](docs/marktodo-banner-wide.png)

[![Discord: Questions/Feedback](https://img.shields.io/badge/Discord-Questions%2FFeedback-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/eHsN3wxHv6)
[![X: Updates/Releases](https://img.shields.io/badge/X-Updates%2FReleases-000000?style=for-the-badge&logo=x&logoColor=white)](https://x.com/marktodoapp)
[![Docs: Guides/References](https://img.shields.io/badge/Docs-Guides%2FReferences-9A87E8?style=for-the-badge&logo=readthedocs&logoColor=white)](https://marktodo.com/docs)

MarkTodo keeps your todos as plain checkboxes in the notes you already keep: an
Obsidian plugin, and a standalone Android app over the same `.md` files.

MarkTodo comes out of a long frustration with managing todos in Obsidian.
Native checkboxes are too basic, and cutting and pasting todos between notes by
hand stops working once there are enough of them. It's for anyone who has tried
a separate todo app (Todoist, for example) and wants their todos back in their
notes. Two things guide it: todos stay true Markdown, so if you remove the
plugin they are still ordinary checkboxes, and the phone gets a clean UI built
for it, because that's where most todos get checked off.

## Mobile

The plugin is designed for mobile. On mobile it starts in **Lightweight mode**:
managed checkboxes, the todo trigger and archive filing keep working, while the
dashboard and boards are off so Obsidian stays quick.
To run the full plugin on a device, go to Settings → MarkTodo → On this device,
shown below. To move Kanban cards between columns by touch, turn on Settings →
Enable kanban drag on mobile.

![Five phone screens side by side: the dashboard with todos under their status headings, a project's todo list, the todo editor showing status and priority and due date, a Kanban board one column at a time, and the underlying Markdown note](docs/screenshots/plugin-mobile-row.png)

**Android app.** There is also a standalone Android app that reads and writes
the same `.md` files. Projects, the todo list and the todo editor sit in three
panes you swipe between, built for one-handed use. Available on
[Google Play](https://play.google.com/store/apps/details?id=com.marktodo.app).
While Lightweight mode is on, opening the dashboard points you to the app, as
does a pop-up the first time.

An iOS app is possible if there is enough interest. It needs a $100-a-year Apple
developer account, a Mac to compile and sign it, and iOS testers. If you'd use
it, say so on [Discord](https://discord.gg/eHsN3wxHv6).

![The MarkTodo Android app: projects down the left, a project's todos in the middle, and the open todo's editor on the right, all three panes visible at once](docs/screenshots/app-three-panes.png)

## Todos

A todo is a line, not a note: one checkbox in a note you already have.

### Statuses

MarkTodo renames the default three statuses and adds three more. The checkbox
glyph is the status, and a project note keeps one section per status:

| Glyph | Status | Section heading |
|-------|--------|-----------------|
| `[ ]` | Backlog | `## Backlog` |
| `[>]` | Warming | `## Warming` |
| `[-]` | Paused | `## Paused` |
| `[/]` | Doing | `## Doing` |
| `[!]` | Blocked | `## Blocked` |
| `[x]` | Done | `## Done` |

This set of statuses is unique to MarkTodo. It came out of many years of using
and testing other task management tools.

- **Warming** is the decision that something is next, made once and written
  into the file instead of faked with a tag or a due date.
- **Blocked** and **Paused** stay separate, because "someone else stopped this"
  and "I stopped this" are not the same thing.
- **Plan** and **Active**: Backlog, Warming and Paused are for planning; Doing,
  Blocked and Done are active work. Lists and boards group them under these two
  headings.

### Dates and priority

Beyond the status, everything is optional inline text appended to the todo:

- `due @ 2026-09-20` sets a due date
- `done @ 2026-09-17 14:30` is set automatically when a todo is marked done,
  down to the minute, and removed when it leaves Done
- `notify @ 2026-09-19 09:00` sets a reminder
- `every @ week` makes the todo repeat (see below)
- `@urgent`, `@high`, `@low` set inline priority, one of three (aliases
  `@pu`, `@ph`, `@pl`)

Dates are normalized on save (`due @ 2026-9-1` becomes `due @ 2026-09-01`).
Writes never touch a todo's surrounding text, and a write aborts rather than
risk dropping a todo.

### Repeating todos

Set **Repeat** in the todo editor, choose **Repeat…** from a todo's menu, or
type the rule yourself:

```markdown
- [ ] Take out the bins every @ week due @ 2026-12-14 <!-- mt id=aB3xK9Qz -->
- [ ] Water plants every @ 3 days after done <!-- mt id=Qr7mN2pL -->
```

Rules: `day`, `week`, `month`, `year`, with a number (`2 weeks`), `weekday`,
days of the week (`mon,thu`), or a day of the month (`month on 15`,
`month on last`). Add `after done` to count from when you finish it instead
of from the due date.

- **Completing it repeats it.** By default the same todo goes back to Backlog
  with its next due date, its steps unchecked. Settings → Repeating todos can
  instead keep the completed one in Done and add a new one.
- **Late is fine.** Finish a weekly todo three weeks late and its next date is
  the next one after today, not three overdue repeats.
- **Undo.** A notice after each repeat offers Undo, in case the tap was a
  mistake.
- **Ticked anywhere.** A repeating todo ticked by hand or on another device
  repeats the next time MarkTodo sees the note. Lightweight mode repeats
  todos completed through MarkTodo's status menu.
- **Stopping.** Use **Complete and stop repeating**, or set Repeat to None.

Rows and cards show a ↻ mark instead of the rule; hover it to read the rule.
Without MarkTodo, `every @ week` is just words in the line.

### Steps

Add steps in the **Steps** section of the New todo dialog or of an open todo,
or indent plain Markdown checkboxes beneath it:

```markdown
- [ ] Install sink <!-- mt id=parent01 -->
    - [ ] Buy fittings
    - [x] Measure cabinet
```

Drag a step by its grip to reorder it, or focus the grip and use the arrow keys
(Alt+arrows while editing a step's text). Checking a step moves it to the bottom;
unchecking it moves it back to the end of the open steps. Open steps always stay
above checked ones.

Steps have text and a checkbox only. They stay inside the parent and do not appear
on boards, in Agenda, or in project counts. Search shows matching steps beneath
their parent; selecting one opens the parent's steps. Parent rows and cards
show step progress. Checking every step does not automatically complete the
parent. Completing the parent checks all of its steps in the same write that moves
the entire indented block into Done. Reopening the parent leaves its steps checked.

A parent and its steps move together. Deleting a parent also deletes its steps.
Blank lines or dedented text end a step block. Other Markdown headings remain
ordinary headings; projects use one set of status sections.

### No database

Lists, boards and the dashboard are built from your notes, and anything that
needs to persist is written into the note. A managed todo carries an ID in an
HTML comment at the end of the line, the **capsule**:

```markdown
- [ ] Reorder 12 oz valve bags @high <!-- mt id=aB3xK9Qz -->
```

Live Preview hides it, Reading view ignores it, and other Markdown apps show a
normal checkbox. Remove MarkTodo and the line is still a todo.

## Projects

A project is any note with `marktodo: true` in its frontmatter, and its todos
are the checkboxes inside it.

A todo is meant to end up in a project. Any todo not filed under one stays in
the note you wrote it in and shows up in the Inbox, which is a view, not a note,
so there's nothing to create or clean up. Projects, in-progress work, priorities
and due dates are all views over the same Markdown.

A project is **pinned** with `marktodo-pinned: true` in its note, which moves it
to the top of the dashboard. The pin lives in the note, so it carries over to
the app and survives a rename.

![The MarkTodo dashboard in Obsidian: projects listed down the left, todos grouped under their status headings in the main pane](docs/screenshots/plugin-dashboard.png)

![A project as a Kanban board: one column per status, from Backlog through Done, with todo cards in each](docs/screenshots/plugin-kanban.png)

## Making todos

A plain checkbox is already a todo. A **managed** todo also has a capsule (see
[No database](#no-database)), which lets MarkTodo follow it through edits and
moves and give it any of the six statuses.

- **Type `mtodo`** at the end of any line, after a space (`Buy milk mtodo`).
  A pop-up offers **Create todo here** (Enter picks it), **Open todo editor**
  and, if you set a catch-all note, **Send to catch-all note**. A plain line or
  list item becomes a managed todo; an existing checkbox keeps its status.
  Change the trigger in Settings → Inline todo trigger.
- **Commands** (Command palette):
  - **Manage current line**: makes the line a managed todo
  - **Manage all todos in current note**: manages every plain checkbox in it
  - **Manage all todos in project notes**: the same, across every project note
  - **Insert managed todo at cursor**
  - **Edit todo at cursor**, also in the editor's right-click menu
  - **Add todo…** opens the todo editor
  - **Send current line to catch-all note**
  - **Create project…** and **Convert note to project** (converting also
    manages the note's todos)
  - **Open dashboard**, **Show agenda**, **Show todos**, **Show inbox**
  - **Open todos as a Kanban board**, **Toggle one or two dashboard columns**
  - **Move completed todos to bottom (current note)**

**Unmanaged todos.** A checkbox written by something without MarkTodo
(another device, a sync client, a script) has no capsule. These show in the
Inbox under **Unmanaged**, project notes included and marked *project*, each
with a **Manage** button and a **Manage all** per note. Turn the section off in
Settings → Show unmanaged checkboxes in the Inbox. MarkTodo never manages a todo on its
own: two devices doing it at once could give one todo two IDs.

**Copied todos.** Copying a todo line copies its ID, and two todos with one ID
look like one todo to MarkTodo. Managing a note gives each copy a fresh ID. When
the copies sit in different notes, the note whose path sorts first keeps the
original. New IDs are always checked against every ID in the vault.

MarkTodo sets no default hotkeys. Assign any of these in Settings → Hotkeys.

![The todo editor: a todo's text, status, project, priority, due date and reminder on one panel](docs/screenshots/plugin-todo-editor.png)

## Views

Every list and board has one collapsible bar that shows its current settings
even when collapsed: `List | All | 0 filters | Manual | Status`.

- **Phase segments** (All, Plan, Active, Doing) narrow any view to a phase,
  or to Doing alone.
- **Filters** by project, tag, priority, or whether a todo is managed.
- **Sort** within each status: Manual, Due, Priority or Title. Manual is file
  order and the only sort that drag-to-reorder works with.
- **Group** Agenda's segments by date, project, priority or status.

**Agenda** shows overdue todos first, in their own band, with **Pull forward**
to move them to today. Its three segments (Agenda, Upcoming, Reminders) each
keep their own sort, grouping and folds.

**Done** is always sorted most recently completed first, and Done rows can't be
dragged. Every section shows 20 rows with a **Show 20 more** button; the heading
counts the whole section.

## Appearance

MarkTodo uses your Obsidian theme's backgrounds, text and borders, in light or
dark. There is no separate MarkTodo theme.

The six status colours are fixed: Backlog neutral, Warming yellow, Doing blue,
Blocked red, Paused purple, Done green. They come from
[Flexoki](https://stephango.com/flexoki), using its 600 tones in light mode and
400 in dark. One **accent** colours selection, links and buttons in MarkTodo's
panes: any Flexoki hue, or Obsidian's own.

The dashboard opens in the left sidebar by default; Settings offers the right
sidebar, a pane at the left of the main area, or the main area itself. Text
size is a multiplier on your theme's sizes.

## Privacy

- **It reads your notes.** To find todos and projects, MarkTodo goes through
  every Markdown note in the vault. Folders listed under Settings → Excluded
  folders are skipped when it looks for todos.
- **It edits notes in response to you**: the todos you change, the projects
  you create, and the upkeep you turn on in Settings (keeping a project's
  status sections in step with its checkboxes, filing archived projects into
  the Archive folder). Changes that touch many notes, like moving the MarkTodo
  folder, ask first.
- **No network.** No accounts, telemetry or network requests. The Contact and
  Google Play buttons open links in your browser.

## Status

Early beta (0.0.18), available in
[Community Plugins](https://community.obsidian.md/plugins/marktodo).

## Development

```bash
pnpm install
pnpm dev     # watch build
pnpm build   # production build (type-checks first)
pnpm test    # unit tests
pnpm check   # TypeScript
pnpm lint    # Obsidian's community-plugin review rules
```

To release, bump the version in `manifest.json`, `package.json` and
`versions.json`, then push a tag with the bare version (`0.0.18`). The Release
workflow builds, attests and publishes `main.js`, `manifest.json` and
`styles.css`.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

[GNU General Public License, version 3 or later](LICENSE).
