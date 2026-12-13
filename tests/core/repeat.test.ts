import { describe, it, expect } from "vitest";
import { repeatTodo } from "../../src/core/repeat";
import { seriesId } from "../../src/core/recurrence";
import { parseTodoLine } from "../../src/core/parse";
import { serializeTodoLine } from "../../src/core/serialize";

const today = "2026-12-14";

const WATER = [
  "- [x] Water plants every @ week due @ 2026-12-14 notify @ 2026-12-14 09:00 done @ 2026-12-14 10:30 <!-- mt id=aaaaaaaa -->",
  "    Use the green can",
  "    - [x] Front room",
  "    - [x] Kitchen",
  "- [ ] Other <!-- mt id=bbbbbbbb -->",
];

describe("repeatTodo: reuse", () => {
  it("reopens the same line with the next dates and unchecked steps", () => {
    const r = repeatTodo(WATER, 0, { mode: "reuse", today })!;
    expect(r.lines).toEqual([
      "- [ ] Water plants every @ week due @ 2026-12-21 notify @ 2026-12-21 09:00 <!-- mt id=aaaaaaaa -->",
      "    Use the green can",
      "    - [ ] Front room",
      "    - [ ] Kitchen",
      "- [ ] Other <!-- mt id=bbbbbbbb -->",
    ]);
    expect(r).toMatchObject({ openLine: 0, openEnd: 4, due: "2026-12-21", newId: null });
  });

  it("writes a line the serializer leaves as it is", () => {
    const r = repeatTodo(WATER, 0, { mode: "reuse", today })!;
    expect(serializeTodoLine(parseTodoLine(r.lines[0])!)).toBe(r.lines[0]);
  });

  it("takes the completion date from the `done @` stamp, not today", () => {
    const lines = ["- [x] Plants every @ 3 days after done done @ 2026-12-13 08:00 <!-- mt id=aaaaaaaa -->"];
    const r = repeatTodo(lines, 0, { mode: "reuse", today: "2027-01-05" })!;
    expect(r.lines[0]).toBe("- [ ] Plants every @ 3 days after done due @ 2026-12-16 <!-- mt id=aaaaaaaa -->");
  });

  it("uses today when the line has no stamp (a box ticked by hand)", () => {
    const lines = ["- [x] Trash every @ week due @ 2026-11-23 <!-- mt id=aaaaaaaa -->"];
    const r = repeatTodo(lines, 0, { mode: "reuse", today: "2026-12-13" })!;
    expect(r.lines[0]).toBe("- [ ] Trash every @ week due @ 2026-12-14 <!-- mt id=aaaaaaaa -->");
  });

  it("writes the day into a month rule stepped from the 29th–31st", () => {
    const lines = ["- [x] Rent every @ month due @ 2027-01-31 done @ 2027-01-31 08:00 <!-- mt id=aaaaaaaa -->"];
    const r = repeatTodo(lines, 0, { mode: "reuse", today })!;
    expect(r.lines[0]).toBe("- [ ] Rent every @ month on 31 due @ 2027-02-28 <!-- mt id=aaaaaaaa -->");
    // …so the month after lands on the 31st again.
    const done = r.lines[0].replace("- [ ]", "- [x]").replace(" <!--", " done @ 2027-02-28 08:00 <!--");
    expect(repeatTodo([done], 0, { mode: "reuse", today })!.due).toBe("2027-03-31");
  });

  it("moves a reminder with no due date by the same step", () => {
    const lines = ["- [x] Stretch every @ day notify @ 2026-12-13 07:00 done @ 2026-12-13 07:05 <!-- mt id=aaaaaaaa -->"];
    const r = repeatTodo(lines, 0, { mode: "reuse", today })!;
    expect(r.lines[0]).toBe("- [ ] Stretch every @ day notify @ 2026-12-14 07:00 due @ 2026-12-14 <!-- mt id=aaaaaaaa -->");
  });
});

describe("repeatTodo: copy", () => {
  it("keeps the completed todo without its rule and adds a new one above it", () => {
    const r = repeatTodo(WATER, 0, { mode: "copy", today })!;
    const id = seriesId("aaaaaaaa", "2026-12-21");
    expect(r.lines).toEqual([
      `- [ ] Water plants every @ week due @ 2026-12-21 notify @ 2026-12-21 09:00 <!-- mt id=${id} -->`,
      "    Use the green can",
      "    - [ ] Front room",
      "    - [ ] Kitchen",
      "- [x] Water plants due @ 2026-12-14 notify @ 2026-12-14 09:00 done @ 2026-12-14 10:30 <!-- mt id=aaaaaaaa -->",
      "    Use the green can",
      "    - [x] Front room",
      "    - [x] Kitchen",
      "- [ ] Other <!-- mt id=bbbbbbbb -->",
    ]);
    expect(r).toMatchObject({ openLine: 0, openEnd: 4, due: "2026-12-21", newId: id });
  });

  it("checks the completed todo's steps when the box was ticked by hand", () => {
    const lines = ["- [x] Clean every @ week due @ 2026-12-14 <!-- mt id=aaaaaaaa -->", "    - [ ] Sink"];
    const r = repeatTodo(lines, 0, { mode: "copy", today })!;
    expect(r.lines.slice(2)).toEqual(["- [x] Clean due @ 2026-12-14 <!-- mt id=aaaaaaaa -->", "    - [x] Sink"]);
  });

  it("gives the same bytes on two devices", () => {
    const a = repeatTodo(WATER, 0, { mode: "copy", today });
    const b = repeatTodo(WATER, 0, { mode: "copy", today });
    expect(a).toEqual(b);
  });

  it("never reuses an id in the note or one the vault says is taken", () => {
    const derived = seriesId("aaaaaaaa", "2026-12-21");
    const inNote = [...WATER, `- [ ] Clash <!-- mt id=${derived} -->`];
    const r1 = repeatTodo(inNote, 0, { mode: "copy", today })!;
    expect(r1.newId).not.toBe(derived);
    const r2 = repeatTodo(WATER, 0, { mode: "copy", today, isTaken: (id) => id === derived })!;
    expect(r2.newId).not.toBe(derived);
  });

  it("leaves a completed copy that can never repeat again", () => {
    const r = repeatTodo(WATER, 0, { mode: "copy", today })!;
    expect(repeatTodo(r.lines, 4, { mode: "copy", today })).toBeNull();
  });
});

describe("repeatTodo: what it leaves alone", () => {
  it("returns null for a todo that is not done, has no rule, or is a step", () => {
    expect(repeatTodo(["- [ ] Open every @ week <!-- mt id=aaaaaaaa -->"], 0, { mode: "reuse", today })).toBeNull();
    expect(repeatTodo(["- [x] Once done @ 2026-12-14 <!-- mt id=aaaaaaaa -->"], 0, { mode: "reuse", today })).toBeNull();
    expect(repeatTodo(["- [x] Bad every @ banana <!-- mt id=aaaaaaaa -->"], 0, { mode: "reuse", today })).toBeNull();
    const withStep = ["- [ ] Parent <!-- mt id=aaaaaaaa -->", "    - [x] Step every @ week"];
    expect(repeatTodo(withStep, 1, { mode: "reuse", today })).toBeNull();
    expect(repeatTodo(["plain text"], 0, { mode: "reuse", today })).toBeNull();
  });
});
