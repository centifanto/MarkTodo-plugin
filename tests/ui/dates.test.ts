import { describe, it, expect } from "vitest";
import { nextWeekDate, parseNextWeekDay, quickDueChoices } from "../../src/ui/dates";

// 2026-12-03 is a Thursday.
const THU = "2026-12-03";

describe("nextWeekDate", () => {
  it("is seven days out by default", () => {
    expect(nextWeekDate(THU, null)).toBe("2026-12-10");
  });

  it("lands on the first chosen weekday after today", () => {
    expect(nextWeekDate(THU, 1)).toBe("2026-12-07"); // Monday
    expect(nextWeekDate(THU, 5)).toBe("2026-12-04"); // Friday, tomorrow
    expect(nextWeekDate(THU, 0)).toBe("2026-12-06"); // Sunday
  });

  it("never lands on today: the same weekday is a week out", () => {
    expect(nextWeekDate(THU, 4)).toBe("2026-12-10");
  });

  it("crosses month and year ends", () => {
    expect(nextWeekDate("2026-12-29", 1)).toBe("2027-01-04");
    expect(nextWeekDate("2026-12-29", null)).toBe("2027-01-05");
  });
});

describe("parseNextWeekDay", () => {
  it("keeps a weekday 0–6", () => {
    expect(parseNextWeekDay(0)).toBe(0);
    expect(parseNextWeekDay(6)).toBe(6);
  });

  it("reads anything else as seven days", () => {
    for (const raw of [undefined, null, 7, -1, 1.5, "1", {}]) expect(parseNextWeekDay(raw)).toBeNull();
  });
});

describe("quickDueChoices", () => {
  it("offers Today, Tomorrow and Next week, in the app's order", () => {
    expect(quickDueChoices(THU, 1)).toEqual([
      { label: "Today", date: THU },
      { label: "Tomorrow", date: "2026-12-04" },
      { label: "Next week", date: "2026-12-07" },
    ]);
  });
});
