# Recurring todos: spec

Status: approved, 2026-12-13. Covers the Obsidian plugin and the Android app.

## Summary

- A todo repeats when its text contains an `every @` token, like `due @`.
- The todo editor gets a **Repeat** field that writes that token, so nobody
  has to type it.
- Completing a repeating todo **reuses it** by default: it goes back to Backlog
  with the next due date and its steps unchecked. A setting switches to
  **keeping a copy** in Done instead.
- Repeats happen only when a todo is completed. There are no timers, no polling
  and no vault scans in Lightweight mode, so there is no battery or memory cost.
- Every change is one atomic write. An Undo notice covers mistaken taps.

## 1. Format

The token is plain text in the line, so without MarkTodo it reads as ordinary
words:

```markdown
- [ ] Water plants every @ 3 days after done due @ 2026-12-15 <!-- mt id=aB3xK9Qz -->
- [ ] Pay rent every @ month on 1 due @ 2027-01-01 <!-- mt id=Qr7mN2pL -->
- [ ] Standup notes every @ weekday due @ 2026-12-14 <!-- mt id=Zt4kW8cV -->
```

### Grammar

```
every @ <rule> [after done]

rule  := [N] unit            every @ day | 2 days | week | 3 weeks | month | year
       | daylist             every @ mon,thu
       | "weekday"           every @ weekday       (mon to fri)
       | [N] month on <dom>  every @ month on 15 | month on last
unit  := day(s) | week(s) | month(s) | year(s)
dom   := 1..31 | last
```

- Matching ignores case. The parser takes the longest valid rule and stops, so
  `every @ week call mom` reads as `week`, and "call mom" stays plain text.
- `after done` counts from the completion date. Without it, the next date
  counts from the due date (the schedule).
- On save, the token is rewritten to a standard form: `1 week` → `week`,
  `Mon,Thu` → `mon,thu`.
- When a plain `every @ month` repeats from the 29th to the 31st, the repeat
  writes the day into the rule (`month on 31`). That way the day of the month
  is never lost to a short month (see 3).
- An invalid rule (`every @ banana`) is not a repeat. It stays as plain text
  and nothing breaks.
- Nothing goes in the capsule. The rule is visible and can be edited by hand.

### Core API (pure, shared with the app)

The work is split across two files. That way the serializer can use
`canonicalRecurrence` without an import cycle.

`src/core/recurrence.ts`, the rule:

| Function | Purpose |
|---|---|
| `findRecurrence(text)` | The first valid rule in the text and where its token starts and ends, or null. |
| `recurrenceOf(todo)` | The rule, or null. It skips any text without an `@` before running the regex. |
| `formatRecurrence(rule)` / `recurrenceToken(rule)` | The rule in its standard form, without or with `every @ `. |
| `setRecurrence(todo, rule \| null)` | Adds, replaces or removes the token, like `setDue`. |
| `canonicalRecurrence(text)` | Rewrites the token in its standard form. Called by the serializer. |
| `nextOccurrence(rule, due, completedAt)` | The next due date (see 3). |
| `addDays`, `daysBetween` | Calendar-day math on `YYYY-MM-DD`, done in UTC so time zones and daylight saving can't shift a day. |
| `seriesId(id, nextDue, isTaken)` | The new copy's id in copy mode. It is a hash of the old id and the next due date, so two devices produce the same id (see 5). If `isTaken` says another todo already uses that id, it falls back to `generateUniqueId`, which is astronomically rare. |

`src/core/repeat.ts`, applying the rule:

| Function | Purpose |
|---|---|
| `repeatTodo(lines, idx, { mode, today, isTaken })` | Turns the completed todo at `idx` into its repeated lines. Returns null if the line isn't a completed, top-level todo with a valid rule. The completion date is the line's `done @` date, otherwise `today`. In copy mode, ids already in the note count as taken. It returns `openLine`/`openEnd`, so the writer can move the open todo into the Backlog section. |

`types.ts` (the frozen contract) does not change.

## 2. When a todo repeats

A repeat runs when a todo whose line has a valid `every @` rule moves to
**Done**. It happens inside the write that completes the todo, never as a
second write.

| Route | Plugin, full mode | Plugin, Lightweight | Android app |
|---|---|---|---|
| Status menu, editor, checkbox click, board drag (all go through `Writer.applyEdit`) | yes | yes | n/a |
| Box ticked by hand (`[x]` typed) in a **project** | yes: the heal step moves it to Done, then the backstop repeats it | no | n/a |
| Box ticked by hand in a **plain note** | yes, via the backstop on changed files | no | n/a |
| Ticked in the app | caught by the startup check if the app didn't repeat it | no | yes, in the app's own write |

Clicking a managed checkbox already opens the status menu in Lightweight mode
too (`managedCheckboxClick` → `openStatusMenu` → `writer.setStatus`), so the
everyday route works on phones with no file watching added.

### The backstop: "Done and still has `every @`"

After a repeat runs, the line is never left in Done with a rule on it:

- in reuse mode the todo is no longer Done;
- in copy mode the Done copy loses its `every @` token.

So **a Done line that still has `every @` always means the repeat hasn't run
yet**, whatever device or route completed it. Full mode checks for this:

- **when a note changes:** only in the note that changed, only when the
  change isn't the plugin's own write (`wasSelfWrite`), and after any heal of
  that change has been written. These repeats get the Undo notice
  (`TodoIndex.maybeRepeat` → `Writer.repeatPending`);
- **once at startup**, after the first full index build that has frontmatter
  (the metadata cache's first `resolved`). It goes over the records the build
  already made and writes only the notes that need it. A single notice gives
  the count, with no Undo (`TodoIndex.repeatMissed`).

Archived notes are skipped. A repeat never produces a Done line with a rule,
so this check can never trigger itself.

**The backstop handles managed todos only** (todos that have an id). Since
0.1.0, MarkTodo never adopts a todo on its own: two devices adopting the same
line at once would give it two different ids. An unmanaged repeating todo
ticked outside MarkTodo stays in Done and appears in the Inbox's Unmanaged
section. It repeats once it's adopted and completed through MarkTodo, which
adopts it as part of the action, as every write already does.

Lightweight mode runs no backstop. That is deliberate: no index, no events.

### Ending a series

- The status menu and the editor get a **Complete and stop repeating** action.
  It removes the rule, then completes the todo normally.
- Setting Repeat to None and then completing does the same thing.
- Deleting the todo ends the series.

## 3. Next date

Inputs: the rule, the todo's `due` (may be missing), and `completedAt`, the
local date of completion. The backstop uses the line's `done @` date, or today
if the line has none.

1. **Base date**
   - `after done`: `completedAt`.
   - Schedule-based: `due` if there is one, otherwise `completedAt`.
2. **Step once**
   - `N days/weeks`: add the interval.
   - Day lists and `weekday`: the next matching day after the base.
   - `N months/years`: add the interval and clamp to the end of the month.
     Jan 31 + 1 month = Feb 28. The anchor comes from `on <dom>`, so Mar is the
     31st again, not the 28th.
3. **Catch up (schedule-based only):** while the next date is on or before
   `completedAt`, step again. A weekly todo finished three weeks late gets one
   new date, the next one after today, not a stack of overdue repeats.
   `after done` needs no catch-up.
4. **`notify @`** moves by as many days as the series moved (from the base
   date to the next date) and keeps its time. That covers todos with no due
   date too: a daily todo's reminder moves one day.

The result depends only on the line plus `completedAt`. Every device computes
the same thing (see 5).

## 4. What the write does

### Reuse mode (default)

All in one atomic `vault.process`:

- glyph → Backlog (` `); the `done @` stamp is removed (`syncDoneAt`);
- `due @` → next date; `notify @` shifted;
- all steps unchecked; the note lines under the todo are kept;
- the id and the `every @` token are kept;
- in a project with status sections, the line moves to the Backlog section
  (`placeTodoInProject`). In a plain note it stays where it is.

### Copy mode

All in one write:

- the completed todo goes to Done as usual (steps checked, `done @` stamped)
  and its `every @` token is removed;
- a new block is added: the same text and note lines, steps unchecked, glyph
  Backlog, the next `due @` / `notify @`, the rule kept, and a new id from
  `seriesId(oldId, nextDue, isTaken)`. The plugin passes the same check that
  `newTodoId` uses (`obsidian/ids.ts`, the index's `hasId`) plus the ids
  already in the note. In Lightweight mode the index never starts, so only the
  note's own ids are checked, the same as for every other new id there;
- placement: the Backlog section in a project; the line directly above the
  completed one in a plain note.

### Notes set to `marktodo-cleanup: delete`

A repeating todo is **always reused** in these notes, whatever the setting.
Deleting it would end the series, and the copy would be the only thing left
anyway.

### Safety checks

The existing check stays: no managed id other than the edited one may vanish.
New checks:

- reuse: the edited id is still there and is not Done;
- copy: the edited id is Done and the new id is present exactly once.

If any check fails, the write is aborted and the user sees
"MarkTodo: write aborted (safety check). No changes made."

## 5. Error recovery

| What goes wrong | What happens |
|---|---|
| Obsidian is closed or crashes during the write | `vault.process` writes everything or nothing. The todo is either still open or fully repeated. |
| The write would lose a todo | The safety check aborts it. Nothing changes. |
| Mistaken tap | A notice: "Repeated · next due Mon 15 Dec · **Undo**" (about 8 s). Undo restores the exact lines from before, but only if they haven't changed since; otherwise "Can't undo: the todo has changed." Only the last repeat is kept in memory. |
| Two devices handle the same hand-ticked line (desktop backstop and the app) | Both produce the same text: the dates come from the line, and the copy id comes from `seriesId`. A sync sees two identical edits, not a conflict. In copy mode, the second device finds the line already processed and does nothing. Only managed todos are handled automatically, so no device ever adopts a todo on its own (see 2). |
| A repeating todo line is copied by hand, so two todos share an id | Handled by the existing retag from 0.1.0: adopting the note gives the copy a fresh id, and the note whose path sorts first keeps the original. Until then, only one of the two shows in lists, the same as any copied todo. |
| The rule can't be read | Not a repeat. The todo completes normally. |
| A completed todo is reopened (copy mode) | The Done copy has no rule, so reopening creates nothing. The new copy stays. |

## 6. Android app

- **It must handle the repeat in its own completion write.** Lightweight
  mode won't catch it for the app. Use the shared `src/core/recurrence.ts`
  as-is.
- **Older app versions** leave the line Done with `every @`. The desktop backstop
  fixes it the next time a full-mode plugin sees the note, and so does a newer
  app's own scan if it has one.
- **Reminders:** after a repeat, cancel the old `notify @` alarm and schedule the
  new one. In copy mode, the Done copy has no live reminder.
- **Time zones:** "today" comes from the completing device. The backstop uses
  the `done @` date, so a phone and a desktop in different zones can't disagree.
- **Writes:** the app's write must also be all-or-nothing (write to a temporary
  file, then replace), so a killed app can't leave half a repeat behind.
- **Editor:** the same Repeat field as the plugin (see 7).
- **Mode setting:** read the plugin's `data.json` key, and treat a missing
  value as reuse (Decision 2).

## 7. UI

### Todo editor (plugin and app)

A **Repeat** field below Due:

- Options: None · Daily · Weekdays · Weekly · Monthly · Yearly · Custom…
- Custom: every [N] [days/weeks/months/years]; on [mon…sun] for weeks, or
  [day / last] for months.
- A switch: **Count from** · Due date · Completion.
- A preview line: "Next: Mon 15 Dec".
- Picking a repeat with no due date sets the first due date to the first
  matching date.
- The field writes through `setRecurrence`, the way Due writes through `setDue`.

### Elsewhere

- Rows and cards get a ↻ icon after the due date. Its tooltip shows the rule.
- The status menu gets **Repeat…** and, on a repeating todo, **Complete and stop
  repeating**.
- Settings → Repeating todos → **When completed:** Reuse the todo (default) ·
  Keep a copy in Done.

## 8. Cost

- When a todo is completed: one `indexOf` on one line, inside a write that
  happens anyway.
- When a note changes (full mode only): one `indexOf("every")` on each Done
  line of that note.
- At startup (full mode only): the same check, as part of the index build that
  already reads every line.
- Memory: only the last Undo entry, kept for a few seconds.
- No timers, intervals or wake-ups anywhere.

## 9. Tests

- Parser: every grammar form, mixed case, the longest match then trailing text,
  invalid rules, the token next to `due @` / `notify @` / `done @` / tags.
- Standard form: `1 week`, day order, `month` on the 31st becomes `month on 31`.
- `nextOccurrence`:
  - month-end clamping and getting the anchor back;
  - Feb 29 in leap and non-leap years;
  - catching up after weeks or a year missed;
  - day lists around the end of a week;
  - `after done` against the schedule;
  - no due date.
- `repeatTodo`:
  - reuse and copy;
  - with steps and note lines;
  - with and without `notify @`;
  - cleanup-delete notes;
  - section placement.
- Writer:
  - the safety checks in both modes;
  - Undo applies when nothing changed, and refuses when the lines changed.
- Backstop:
  - runs once;
  - is skipped for self-writes;
  - never creates a loop;
  - skips archived notes.
- Same output on two devices: the same line in gives the same text and the
  same id out.
- `seriesId`: an identical line in the same note doesn't count as taken; an id
  taken anywhere else falls back to `generateUniqueId`.
- Backstop: leaves an unmanaged Done line with `every @` alone.

## 10. Rollout

1. Core module and tests (`src/core/recurrence.ts`).
2. Plugin write path, the setting, and Undo.
3. Repeat field in the todo editor, the ↻ icon, and the menu items.
4. Backstop (full mode).
5. The app adopts the core module, editor field and reminder rescheduling.
   Ship it with the plugin release, or before it.
6. README section and release notes.

## Decisions

Settled 2026-12-13.

1. **Status after reuse:** always Backlog.
2. **Reuse/copy setting:** stored in the plugin's `data.json` (it syncs). The
   app reads that key, and a missing value means reuse.
3. **Copy placement in plain notes:** directly above the completed todo.
4. **"Last done" in reuse mode:** not recorded. Reuse keeps no history.
5. **Per-todo reuse/copy override:** not for now. Add it if someone asks.
