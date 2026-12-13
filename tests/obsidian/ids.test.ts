import { afterEach, describe, it, expect } from "vitest";
import { newTodoId, setIdLookup } from "../../src/obsidian/ids";

afterEach(() => setIdLookup(() => false));

describe("newTodoId", () => {
  it("is a plain random id until a lookup is installed", () => {
    expect(newTodoId()).toMatch(/^[A-Za-z0-9]{8}$/);
  });

  it("asks the installed lookup, and draws again past known ids", () => {
    const asked: string[] = [];
    setIdLookup((id) => {
      asked.push(id);
      return asked.length < 3;
    });
    const id = newTodoId();
    expect(asked).toHaveLength(3);
    expect(id).toBe(asked[2]);
  });

  it("also avoids the ids passed in", () => {
    const taken = new Set<string>();
    setIdLookup((id) => {
      // Record the first draw as taken locally; the lookup itself knows nothing.
      if (taken.size === 0) taken.add(id);
      return false;
    });
    const id = newTodoId(taken);
    expect(taken.has(id)).toBe(false);
  });
});
