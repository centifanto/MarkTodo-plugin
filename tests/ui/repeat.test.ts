import { describe, it, expect } from "vitest";
import { REPEAT_PRESETS, describeRecurrence, presetIndexOf } from "../../src/ui/repeat";
import { parseRecurrenceRule } from "../../src/core/recurrence";
import { formatTitle } from "../../src/ui/format";

const rule = (typed: string) => parseRecurrenceRule(typed)!;

describe("describeRecurrence", () => {
  it("says a rule in plain words", () => {
    expect(describeRecurrence(rule("day"))).toBe("Daily");
    expect(describeRecurrence(rule("2 weeks"))).toBe("Every 2 weeks");
    expect(describeRecurrence(rule("month on 1"))).toBe("Monthly on the 1st");
    expect(describeRecurrence(rule("month on 22"))).toBe("Monthly on the 22nd");
    expect(describeRecurrence(rule("3 months on 13"))).toBe("Every 3 months on the 13th");
    expect(describeRecurrence(rule("month on last"))).toBe("Monthly on the last day");
    expect(describeRecurrence(rule("weekday"))).toBe("Weekdays");
    expect(describeRecurrence(rule("sun,mon,thu"))).toBe("Mon, Thu, Sun");
    expect(describeRecurrence(rule("3 days after done"))).toBe("Every 3 days, after done");
  });
});

describe("presetIndexOf", () => {
  it("finds the preset, ignoring Count from", () => {
    expect(presetIndexOf(null)).toBe(-1);
    expect(REPEAT_PRESETS[presetIndexOf(rule("week after done"))].label).toBe("Weekly");
    expect(REPEAT_PRESETS[presetIndexOf(rule("mon,tue,wed,thu,fri"))].label).toBe("Weekdays");
    expect(presetIndexOf(rule("2 weeks"))).toBe(-1);
    expect(presetIndexOf(rule("month on 15"))).toBe(-1);
  });
});

describe("titles hide the rule", () => {
  it("drops a valid token and keeps an invalid one", () => {
    expect(formatTitle("Water plants every @ week due @ 2026-12-14")).toBe("Water plants");
    expect(formatTitle("Odd every @ banana")).toBe("Odd every @ banana");
  });
});
