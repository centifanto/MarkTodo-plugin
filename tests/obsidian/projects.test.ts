import { describe, it, expect } from "vitest";
import { splitPinned } from "../../src/obsidian/projects";

const p = (name: string, pinned = false) => ({ name, pinned });
const split = (items: ReturnType<typeof p>[]) => {
  const { pinned, rest } = splitPinned(items, (i) => i.name, (i) => i.pinned);
  return { pinned: pinned.map((i) => i.name), rest: rest.map((i) => i.name) };
};

describe("splitPinned", () => {
  it("puts pinned projects first, each run in name order", () => {
    expect(split([p("Zeta"), p("Work", true), p("Alpha"), p("Home", true)])).toEqual({
      pinned: ["Home", "Work"],
      rest: ["Alpha", "Zeta"],
    });
  });

  it("is a plain name-ordered list when nothing is pinned", () => {
    expect(split([p("b"), p("a")])).toEqual({ pinned: [], rest: ["a", "b"] });
  });
});
