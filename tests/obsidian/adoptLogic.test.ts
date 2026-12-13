import { describe, it, expect } from "vitest";
import { adoptSummary, planAdopt } from "../../src/obsidian/adoptLogic";
import { parseTodoLine } from "../../src/core/parse";

/** Deterministic ids: NEW1, NEW2… skipping any already taken. */
function ids() {
  let n = 0;
  const seen: ReadonlySet<string>[] = [];
  const next = (taken: ReadonlySet<string>): string => {
    seen.push(new Set(taken));
    let id: string;
    do id = `NEW${++n}`;
    while (taken.has(id));
    return id;
  };
  return { next, seen };
}

const nowhere = () => false;

describe("planAdopt", () => {
  it("stamps an id on id-less top-level todos and leaves the text alone", () => {
    const { next } = ids();
    const plan = planAdopt(["# Doing", "- [ ] buy milk", "plain line"], nowhere, next);
    expect(plan.lines).toEqual(["# Doing", "- [ ] buy milk <!-- mt id=NEW1 -->", "plain line"]);
    expect(plan.adopted).toBe(1);
    expect(plan.retagged).toBe(0);
  });

  it("never touches steps", () => {
    const { next } = ids();
    const lines = ["- [ ] parent", "  - [ ] step one", "  - [x] step two"];
    const plan = planAdopt(lines, nowhere, next);
    expect(plan.lines.slice(1)).toEqual(lines.slice(1));
    expect(plan.adopted).toBe(1);
  });

  it("leaves a managed todo with a unique id exactly as it was", () => {
    const { next } = ids();
    const line = "- [/] ship it @high <!-- mt id=aB3xK9Qz -->";
    const plan = planAdopt([line], nowhere, next);
    expect(plan.lines).toEqual([line]);
    expect(plan.adopted + plan.retagged).toBe(0);
  });

  it("is a no-op the second time", () => {
    const { next } = ids();
    const first = planAdopt(["- [ ] a", "- [ ] b"], nowhere, next);
    const second = planAdopt(first.lines, nowhere, next);
    expect(second.lines).toEqual(first.lines);
    expect(second.adopted + second.retagged).toBe(0);
  });

  it("retags a copy within the note; the first one keeps the id", () => {
    const { next } = ids();
    const plan = planAdopt(
      ["- [ ] call Sam <!-- mt id=SAME0001 -->", "- [ ] call Sam <!-- mt id=SAME0001 -->"],
      nowhere,
      next,
    );
    expect(parseTodoLine(plan.lines[0])?.id).toBe("SAME0001");
    expect(parseTodoLine(plan.lines[1])?.id).toBe("NEW1");
    expect(parseTodoLine(plan.lines[1])?.displayText).toBe("call Sam");
    expect(plan.retagged).toBe(1);
  });

  it("retags an id another note keeps", () => {
    const { next } = ids();
    const plan = planAdopt(["- [ ] x <!-- mt id=ELSEWHER -->"], (id) => id === "ELSEWHER", next);
    expect(parseTodoLine(plan.lines[0])?.id).toBe("NEW1");
    expect(plan.retagged).toBe(1);
  });

  it("never mints an id already in the note, or one minted earlier in the pass", () => {
    const { next, seen } = ids();
    // NEW1 sits on a step, so the first top-level adopt must skip past it.
    const plan = planAdopt(["- [ ] p", "  - [ ] s <!-- mt id=NEW1 -->", "- [ ] q"], nowhere, next);
    expect(parseTodoLine(plan.lines[0])?.id).toBe("NEW2");
    expect(parseTodoLine(plan.lines[2])?.id).toBe("NEW3");
    expect(seen[1].has("NEW2")).toBe(true);
  });

  it("returns new lines without changing the input", () => {
    const { next } = ids();
    const input = ["- [ ] a"];
    planAdopt(input, nowhere, next);
    expect(input).toEqual(["- [ ] a"]);
  });
});

describe("adoptSummary", () => {
  it("says what happened, or null", () => {
    expect(adoptSummary({ adopted: 0, retagged: 0 })).toBeNull();
    expect(adoptSummary({ adopted: 1, retagged: 0 })).toBe("managed 1 todo");
    expect(adoptSummary({ adopted: 3, retagged: 0 })).toBe("managed 3 todos");
    expect(adoptSummary({ adopted: 2, retagged: 1 })).toBe("managed 2 todos and gave 1 copied todo a new ID");
    expect(adoptSummary({ adopted: 0, retagged: 2 })).toBe("gave 2 copied todos a new ID");
  });
});
