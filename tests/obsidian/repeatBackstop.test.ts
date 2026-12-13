import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import type { MarkTodoSettings } from "../../src/obsidian/settings";
import type { RepeatMode } from "../../src/core/repeat";

import { TFile } from "obsidian";
import { type RepeatInfo, Writer } from "../../src/obsidian/writer";
import { indexFileTodos } from "../../src/obsidian/indexLogic";
import { hasPendingRepeat, planPendingRepeats } from "../../src/obsidian/repeatLogic";

interface FixtureOpts {
  mode?: RepeatMode;
  project?: boolean;
  archived?: boolean;
}

function fixture(initial: string, opts: FixtureOpts = {}) {
  const { mode = "reuse", project = true, archived = false } = opts;
  const file = Object.assign(new TFile(), { path: "P.md" });
  const bytes = new Map([["P.md", initial]]);
  const repeats: RepeatInfo[] = [];
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => (path === "P.md" ? file : null),
      process: async (f: TFile, update: (data: string) => string) => {
        bytes.set(f.path, update(bytes.get(f.path)!));
      },
    },
    metadataCache: {
      getFileCache: () => ({
        frontmatter: { ...(project ? { marktodo: true } : {}), ...(archived ? { "marktodo-archived": true } : {}) },
      }),
    },
  } as unknown as App;
  const settings = { maintainStatusHeaders: true, repeatMode: mode } as MarkTodoSettings;
  const writer = new Writer(app, () => settings, () => false, (info) => repeats.push(info));
  const read = () => bytes.get("P.md")!;
  return { writer, file, read, repeats };
}

// A box ticked by hand: Done, no `done @` stamp, the rule still on it.
const TICKED = "- [x] Bins every @ week due @ 2099-01-05 <!-- mt id=bins0001 -->";

describe("hasPendingRepeat", () => {
  const records = (text: string, archived = false) => indexFileTodos("P.md", text, { projectName: "P", archived });

  it("finds a managed, top-level Done todo with a rule", () => {
    expect(hasPendingRepeat(records(TICKED))).toBe(true);
  });

  it("ignores open, rule-less, unmanaged, archived and step todos", () => {
    expect(hasPendingRepeat(records("- [ ] Bins every @ week <!-- mt id=bins0001 -->"))).toBe(false);
    expect(hasPendingRepeat(records("- [x] Bins <!-- mt id=bins0001 -->"))).toBe(false);
    expect(hasPendingRepeat(records("- [x] Bins every @ week"))).toBe(false);
    expect(hasPendingRepeat(records(TICKED, true))).toBe(false);
    expect(hasPendingRepeat(records("- [ ] Parent <!-- mt id=parent01 -->\n    - [x] Step every @ week <!-- mt id=step0001 -->"))).toBe(false);
  });
});

describe("planPendingRepeats", () => {
  const opts = { mode: "reuse" as const, today: "2099-01-05", useSections: false };

  it("repeats every pending todo and counts them", () => {
    const lines = [TICKED, "- [x] Rent every @ month due @ 2099-01-31 <!-- mt id=rent0001 -->", "- [x] Done once <!-- mt id=once0001 -->"];
    const r = planPendingRepeats(lines, opts);
    expect(r.count).toBe(2);
    expect(r.lines).toEqual([
      "- [ ] Bins every @ week due @ 2099-01-12 <!-- mt id=bins0001 -->",
      "- [ ] Rent every @ month on 31 due @ 2099-02-28 <!-- mt id=rent0001 -->",
      "- [x] Done once <!-- mt id=once0001 -->",
    ]);
  });

  it("repeats each todo once in copy mode", () => {
    const r = planPendingRepeats([TICKED], { ...opts, mode: "copy" });
    expect(r.count).toBe(1);
    expect(r.lines).toHaveLength(2);
    expect(planPendingRepeats(r.lines, { ...opts, mode: "copy" }).count).toBe(0);
  });

  it("does nothing to a note with nothing pending", () => {
    const lines = ["- [ ] Open every @ week <!-- mt id=open0001 -->"];
    expect(planPendingRepeats(lines, opts)).toEqual({ lines, count: 0, due: null });
  });
});

describe("Writer.repeatPending", () => {
  it("repeats a box ticked by hand in a project, back into Backlog, with Undo", async () => {
    const note = ["## Backlog", "- [ ] Other <!-- mt id=other001 -->", "## Done", TICKED, ""].join("\n");
    const f = fixture(note);
    expect(await f.writer.repeatPending(f.file, true)).toBe(1);
    expect(f.read()).toBe(
      [
        "## Backlog",
        "- [ ] Other <!-- mt id=other001 -->",
        "- [ ] Bins every @ week due @ 2099-01-12 <!-- mt id=bins0001 -->",
        "## Done",
        "",
      ].join("\n"),
    );
    expect(f.repeats).toHaveLength(1);
    expect(f.repeats[0]).toMatchObject({ before: note, due: "2099-01-12" });
  });

  it("is a no-op the second time", async () => {
    const f = fixture(`${TICKED}\n`, { project: false });
    expect(await f.writer.repeatPending(f.file, true)).toBe(1);
    const once = f.read();
    expect(await f.writer.repeatPending(f.file, true)).toBe(0);
    expect(f.read()).toBe(once);
    expect(f.repeats).toHaveLength(1);
  });

  it("stays quiet when not asked to notify (startup)", async () => {
    const f = fixture(`${TICKED}\n`, { project: false });
    expect(await f.writer.repeatPending(f.file, false)).toBe(1);
    expect(f.repeats).toHaveLength(0);
  });

  it("leaves unmanaged todos and archived notes alone", async () => {
    const unmanaged = "- [x] Bins every @ week due @ 2099-01-05\n";
    const f1 = fixture(unmanaged, { project: false });
    expect(await f1.writer.repeatPending(f1.file, true)).toBe(0);
    expect(f1.read()).toBe(unmanaged);

    const f2 = fixture(`${TICKED}\n`, { archived: true });
    expect(await f2.writer.repeatPending(f2.file, true)).toBe(0);
    expect(f2.read()).toBe(`${TICKED}\n`);
  });

  it("keeps a copy in copy mode", async () => {
    const f = fixture(`${TICKED}\n`, { project: false, mode: "copy" });
    expect(await f.writer.repeatPending(f.file, false)).toBe(1);
    const [open, done] = f.read().split("\n");
    expect(open).toMatch(/^- \[ \] Bins every @ week due @ 2099-01-12 <!-- mt id=[A-Za-z0-9]{8} -->$/);
    expect(done).toBe("- [x] Bins due @ 2099-01-05 <!-- mt id=bins0001 -->");
  });
});
