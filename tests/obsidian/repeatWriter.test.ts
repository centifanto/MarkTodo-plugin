import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import type { MarkTodoSettings } from "../../src/obsidian/settings";
import type { RepeatMode } from "../../src/core/repeat";

import { TFile } from "obsidian";
import { type RepeatInfo, Writer } from "../../src/obsidian/writer";
import { indexFileTodos } from "../../src/obsidian/indexLogic";
import { planRepeat, repeatLooksRight } from "../../src/obsidian/repeatLogic";

// Due dates far ahead, so the next date doesn't depend on the day the tests run.
const PROJECT = [
  "## Backlog",
  "- [ ] Water plants every @ week due @ 2099-01-05 <!-- mt id=water001 -->",
  "    Use the green can",
  "    - [ ] Front room",
  "- [ ] Sibling <!-- mt id=sibling1 -->",
  "## Done",
  "",
].join("\n");

interface FixtureOpts {
  mode?: RepeatMode;
  project?: boolean;
  cleanup?: boolean;
  sections?: boolean;
}

function fixture(initial: string, opts: FixtureOpts = {}) {
  const { mode = "reuse", project = true, cleanup = false, sections = true } = opts;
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
        frontmatter: { ...(project ? { marktodo: true } : {}), ...(cleanup ? { "marktodo-cleanup": "delete" } : {}) },
      }),
    },
  } as unknown as App;
  const settings = { maintainStatusHeaders: sections, repeatMode: mode } as MarkTodoSettings;
  const writer = new Writer(app, () => settings, () => false, (info) => repeats.push(info));
  const read = () => bytes.get("P.md")!;
  const record = (id: string) => indexFileTodos("P.md", read(), { projectName: "P" }).find((r) => r.id === id)!;
  return { writer, bytes, read, record, repeats };
}

describe("completing a repeating todo: reuse (default)", () => {
  it("sends it back to Backlog with the next due date and unchecked steps", async () => {
    const f = fixture(PROJECT);
    expect(await f.writer.setStatus(f.record("water001"), "DONE")).toBe(true);
    expect(f.read()).toBe(
      [
        "## Backlog",
        "- [ ] Sibling <!-- mt id=sibling1 -->",
        "- [ ] Water plants every @ week due @ 2099-01-12 <!-- mt id=water001 -->",
        "    Use the green can",
        "    - [ ] Front room",
        "## Done",
        "",
      ].join("\n"),
    );
    expect(f.repeats).toHaveLength(1);
    expect(f.repeats[0]).toMatchObject({ path: "P.md", before: PROJECT, due: "2099-01-12" });
    expect(f.repeats[0].after).toBe(f.read());
  });

  it("reuses in place in a plain note", async () => {
    const note = "- [ ] Stretch every @ day due @ 2099-01-05 <!-- mt id=stretch1 -->\n- [ ] Other <!-- mt id=other001 -->\n";
    const f = fixture(note, { project: false });
    expect(await f.writer.setStatus(f.record("stretch1"), "DONE")).toBe(true);
    expect(f.read()).toBe(
      "- [ ] Stretch every @ day due @ 2099-01-06 <!-- mt id=stretch1 -->\n- [ ] Other <!-- mt id=other001 -->\n",
    );
  });

  it("reuses in a cleanup note instead of deleting, whatever the setting", async () => {
    const note = "- [ ] Standup every @ weekday due @ 2099-01-05 <!-- mt id=standup1 -->\n";
    const f = fixture(note, { project: false, cleanup: true, mode: "copy" });
    expect(await f.writer.setStatus(f.record("standup1"), "DONE")).toBe(true);
    // 2099-01-05 is a Monday.
    expect(f.read()).toBe("- [ ] Standup every @ weekday due @ 2099-01-06 <!-- mt id=standup1 -->\n");
  });

  it("leaves a todo without a rule to complete normally", async () => {
    const note = "- [ ] Once due @ 2099-01-05 <!-- mt id=once0001 -->\n";
    const f = fixture(note, { project: false });
    expect(await f.writer.setStatus(f.record("once0001"), "DONE")).toBe(true);
    expect(f.read()).toMatch(/^- \[x\] Once due @ 2099-01-05 done @ \d{4}-\d{2}-\d{2} \d{2}:\d{2} <!-- mt id=once0001 -->\n$/);
    expect(f.repeats).toHaveLength(0);
  });

  it("doesn't repeat on other status changes", async () => {
    const f = fixture(PROJECT);
    expect(await f.writer.setStatus(f.record("water001"), "PROGRESS")).toBe(true);
    expect(f.read()).toContain("- [/] Water plants every @ week due @ 2099-01-05");
    expect(f.repeats).toHaveLength(0);
  });
});

describe("completing a repeating todo: copy", () => {
  it("keeps the completed one in Done without its rule and adds a new one to Backlog", async () => {
    const f = fixture(PROJECT, { mode: "copy" });
    expect(await f.writer.setStatus(f.record("water001"), "DONE")).toBe(true);
    const lines = f.read().split("\n");
    expect(lines[0]).toBe("## Backlog");
    expect(lines[1]).toBe("- [ ] Sibling <!-- mt id=sibling1 -->");
    expect(lines[2]).toMatch(/^- \[ \] Water plants every @ week due @ 2099-01-12 <!-- mt id=[A-Za-z0-9]{8} -->$/);
    expect(lines[2]).not.toContain("water001");
    expect(lines.slice(3, 5)).toEqual(["    Use the green can", "    - [ ] Front room"]);
    expect(lines[5]).toBe("## Done");
    expect(lines[6]).toMatch(/^- \[x\] Water plants due @ 2099-01-05 done @ [\d-]+ [\d:]+ <!-- mt id=water001 -->$/);
    expect(lines.slice(7)).toEqual(["    Use the green can", "    - [x] Front room", ""]);
  });

  it("puts the new one directly above the completed one in a plain note", async () => {
    const note = "- [ ] Bins every @ week due @ 2099-01-05 <!-- mt id=bins0001 -->\n";
    const f = fixture(note, { project: false, mode: "copy" });
    expect(await f.writer.setStatus(f.record("bins0001"), "DONE")).toBe(true);
    const [open, done] = f.read().split("\n");
    expect(open).toMatch(/^- \[ \] Bins every @ week due @ 2099-01-12 <!-- mt id=[A-Za-z0-9]{8} -->$/);
    expect(done).toMatch(/^- \[x\] Bins due @ 2099-01-05 done @ .* <!-- mt id=bins0001 -->$/);
  });
});

describe("undoing a repeat", () => {
  it("puts the note back exactly as it was", async () => {
    const f = fixture(PROJECT, { mode: "copy" });
    await f.writer.setStatus(f.record("water001"), "DONE");
    expect(await f.writer.undoRepeat(f.repeats[0])).toBe(true);
    expect(f.read()).toBe(PROJECT);
  });

  it("refuses once the note has changed", async () => {
    const f = fixture(PROJECT);
    await f.writer.setStatus(f.record("water001"), "DONE");
    const edited = `${f.read()}- [ ] Added by hand\n`;
    f.bytes.set("P.md", edited);
    expect(await f.writer.undoRepeat(f.repeats[0])).toBe(false);
    expect(f.read()).toBe(edited);
  });
});

describe("planRepeat / repeatLooksRight", () => {
  const done = ["- [x] Bins every @ week due @ 2099-01-05 <!-- mt id=bins0001 -->"];

  it("returns null when nothing repeats", () => {
    const opts = { mode: "reuse" as const, today: "2099-01-05", useSections: false };
    expect(planRepeat(["- [x] Bins <!-- mt id=bins0001 -->"], 0, opts)).toBeNull();
  });

  it("checks the repeated lines", () => {
    const reuse = planRepeat(done, 0, { mode: "reuse", today: "2099-01-05", useSections: false })!;
    expect(repeatLooksRight(reuse.lines, "bins0001", reuse)).toBe(true);
    expect(repeatLooksRight(done, "bins0001", reuse)).toBe(false); // still Done
    const copy = planRepeat(done, 0, { mode: "copy", today: "2099-01-05", useSections: false })!;
    expect(repeatLooksRight(copy.lines, "bins0001", copy)).toBe(true);
    expect(repeatLooksRight([...copy.lines, copy.lines[0]], "bins0001", copy)).toBe(false); // new id twice
  });
});

describe("setting and stopping a repeat", () => {
  it("adds a rule and keeps the due date", async () => {
    const note = "- [ ] Bins due @ 2099-01-05 <!-- mt id=bins0001 -->\n";
    const f = fixture(note, { project: false });
    const { parseRecurrenceRule } = await import("../../src/core/recurrence");
    expect(await f.writer.setRepeat(f.record("bins0001"), parseRecurrenceRule("week"))).toBe(true);
    expect(f.read()).toBe("- [ ] Bins due @ 2099-01-05 every @ week <!-- mt id=bins0001 -->\n");
  });

  it("gives a todo with no due date its first date", async () => {
    const note = "- [ ] Stretch <!-- mt id=stretch1 -->\n";
    const f = fixture(note, { project: false });
    const { parseRecurrenceRule } = await import("../../src/core/recurrence");
    expect(await f.writer.setRepeat(f.record("stretch1"), parseRecurrenceRule("day"))).toBe(true);
    expect(f.read()).toMatch(/^- \[ \] Stretch every @ day due @ \d{4}-\d{2}-\d{2} <!-- mt id=stretch1 -->\n$/);
  });

  it("removes the rule", async () => {
    const note = "- [ ] Bins every @ week due @ 2099-01-05 <!-- mt id=bins0001 -->\n";
    const f = fixture(note, { project: false });
    expect(await f.writer.setRepeat(f.record("bins0001"), null)).toBe(true);
    expect(f.read()).toBe("- [ ] Bins due @ 2099-01-05 <!-- mt id=bins0001 -->\n");
  });

  it("completes and stops repeating in one write", async () => {
    const f = fixture(PROJECT);
    expect(await f.writer.completeAndStopRepeating(f.record("water001"))).toBe(true);
    const lines = f.read().split("\n");
    expect(lines[0]).toBe("## Backlog");
    expect(lines[1]).toBe("- [ ] Sibling <!-- mt id=sibling1 -->");
    expect(lines[2]).toBe("## Done");
    expect(lines[3]).toMatch(/^- \[x\] Water plants due @ 2099-01-05 done @ .* <!-- mt id=water001 -->$/);
    expect(f.repeats).toHaveLength(0);
  });
});
