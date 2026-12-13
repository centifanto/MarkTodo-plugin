import { describe, it, expect } from "vitest";
import {
  type Recurrence,
  addDays,
  canonicalRecurrence,
  daysBetween,
  findRecurrence,
  formatRecurrence,
  nextOccurrence,
  recurrenceOf,
  seriesId,
  setRecurrence,
} from "../../src/core/recurrence";
import { parseTodoLine } from "../../src/core/parse";
import { serializeTodoLine } from "../../src/core/serialize";

const interval = (
  n: number,
  unit: "day" | "week" | "month" | "year",
  monthDay: number | "last" | null = null,
  afterDone = false,
): Recurrence => ({ kind: "interval", n, unit, monthDay, afterDone });
const days = (d: number[], afterDone = false): Recurrence => ({ kind: "days", days: d, afterDone });

describe("findRecurrence: grammar", () => {
  const cases: [string, Recurrence][] = [
    ["every @ day", interval(1, "day")],
    ["every @ 2 days", interval(2, "day")],
    ["every @ 2 day", interval(2, "day")],
    ["every @ week", interval(1, "week")],
    ["every @ 3 Weeks", interval(3, "week")],
    ["every @ month", interval(1, "month")],
    ["every @ month on 15", interval(1, "month", 15)],
    ["every @ month on last", interval(1, "month", "last")],
    ["every @ 2 months on 31", interval(2, "month", 31)],
    ["every @ year", interval(1, "year")],
    ["every @ weekday", days([1, 2, 3, 4, 5])],
    ["every @ weekdays", days([1, 2, 3, 4, 5])],
    ["every @ Mon, Thu", days([1, 4])],
    ["every @ friday,monday", days([1, 5])],
    ["every @ sun,sat,sun", days([0, 6])],
    ["every @ week after done", interval(1, "week", null, true)],
    ["every @ 3 days After  Done", interval(3, "day", null, true)],
    ["EVERY @ WEEK", interval(1, "week")],
    ["every@week", interval(1, "week")],
  ];
  for (const [text, rule] of cases) {
    it(`reads "${text}"`, () => {
      const m = findRecurrence(text);
      expect(m?.rule).toEqual(rule);
      expect(m?.start).toBe(0);
      expect(m?.end).toBe(text.length);
    });
  }

  it("takes the longest valid rule and leaves the rest as text", () => {
    const text = "Call every @ week call mom";
    const m = findRecurrence(text)!;
    expect(m.rule).toEqual(interval(1, "week"));
    expect(text.slice(m.start, m.end)).toBe("every @ week");
  });

  it("leaves an `on` that names no real day as text", () => {
    const text = "Rent every @ month on 45";
    const m = findRecurrence(text)!;
    expect(m.rule).toEqual(interval(1, "month"));
    expect(text.slice(m.end)).toBe(" on 45");
  });

  it("only reads `on` for month rules", () => {
    const m = findRecurrence("every @ week on mon")!;
    expect(m.rule).toEqual(interval(1, "week"));
    expect(m.end).toBe("every @ week".length);
  });

  it("finds the token mid-text", () => {
    const text = "Water plants every @ 3 days due @ 2026-12-15";
    const m = findRecurrence(text)!;
    expect(text.slice(m.start, m.end)).toBe("every @ 3 days");
  });

  it("rejects what is not a rule", () => {
    for (const text of [
      "every @ banana",
      "every @ 0 days",
      "every @ weekend",
      "every @",
      "every day",
      "forevery @ week",
      "every @ mondays",
      "plain text",
    ]) {
      expect(findRecurrence(text), text).toBeNull();
    }
  });

  it("skips an invalid token and takes a later valid one", () => {
    const text = "every @ banana and every @ week";
    const m = findRecurrence(text)!;
    expect(m.rule).toEqual(interval(1, "week"));
    expect(text.slice(m.start)).toBe("every @ week");
  });
});

describe("formatRecurrence / canonicalRecurrence", () => {
  it("formats every kind of rule", () => {
    expect(formatRecurrence(interval(1, "day"))).toBe("day");
    expect(formatRecurrence(interval(2, "week"))).toBe("2 weeks");
    expect(formatRecurrence(interval(1, "month", 31))).toBe("month on 31");
    expect(formatRecurrence(interval(3, "month", "last"))).toBe("3 months on last");
    expect(formatRecurrence(days([1, 2, 3, 4, 5]))).toBe("weekday");
    expect(formatRecurrence(days([0, 1, 4]))).toBe("mon,thu,sun");
    expect(formatRecurrence(interval(3, "day", null, true))).toBe("3 days after done");
  });

  it("rewrites only the token", () => {
    expect(canonicalRecurrence("Water every @ 1 Week due @ 2026-12-14")).toBe(
      "Water every @ week due @ 2026-12-14",
    );
    expect(canonicalRecurrence("x every @ Thu, monday after   done #tag")).toBe(
      "x every @ mon,thu after done #tag",
    );
    expect(canonicalRecurrence("every @ monday,tuesday,wednesday,thursday,friday")).toBe("every @ weekday");
  });

  it("is idempotent and leaves text without a valid token alone", () => {
    for (const text of ["a every @ 2 weeks after done b", "every @ banana", "no token", "x @high"]) {
      const once = canonicalRecurrence(text);
      expect(canonicalRecurrence(once)).toBe(once);
    }
    expect(canonicalRecurrence("every @ banana")).toBe("every @ banana");
  });

  it("runs in the serializer", () => {
    const line = "- [ ] Water every @ 1 Week due @ 2026-12-14 <!-- mt id=abcdefgh -->";
    expect(serializeTodoLine(parseTodoLine(line)!)).toBe(
      "- [ ] Water every @ week due @ 2026-12-14 <!-- mt id=abcdefgh -->",
    );
  });
});

describe("recurrenceOf / setRecurrence", () => {
  const todo = (text: string) => parseTodoLine(`- [ ] ${text}`)!;

  it("reads a todo's rule", () => {
    expect(recurrenceOf(todo("Rent every @ month on 1"))).toEqual(interval(1, "month", 1));
    expect(recurrenceOf(todo("Rent"))).toBeNull();
    expect(recurrenceOf(todo("every @ banana"))).toBeNull();
  });

  it("adds, replaces and removes the token", () => {
    const added = setRecurrence(todo("Rent due @ 2027-01-01"), interval(1, "month"));
    expect(added.displayText).toBe("Rent due @ 2027-01-01 every @ month");
    const replaced = setRecurrence(added, days([1, 4]));
    expect(replaced.displayText).toBe("Rent due @ 2027-01-01 every @ mon,thu");
    const removed = setRecurrence(todo("Rent every @ week due @ 2027-01-01"), null);
    expect(removed.displayText).toBe("Rent due @ 2027-01-01");
  });

  it("returns the same todo when nothing changes", () => {
    const t = todo("Rent every @ week");
    expect(setRecurrence(t, interval(1, "week"))).toBe(t);
    const plain = todo("Rent");
    expect(setRecurrence(plain, null)).toBe(plain);
  });
});

describe("date helpers", () => {
  it("adds days across months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-12-14", "2026-12-21")).toBe(7);
    expect(daysBetween("2026-12-21", "2026-12-14")).toBe(-7);
  });
});

describe("nextOccurrence", () => {
  it("steps a weekly todo from its due date", () => {
    expect(nextOccurrence(interval(1, "week"), "2026-12-14", "2026-12-14")).toBe("2026-12-21");
  });

  it("steps from the due date when completed early", () => {
    expect(nextOccurrence(interval(1, "week"), "2026-12-14", "2026-12-10")).toBe("2026-12-21");
  });

  it("catches up past the completion date, one date only", () => {
    expect(nextOccurrence(interval(1, "week"), "2026-11-23", "2026-12-13")).toBe("2026-12-14");
    expect(nextOccurrence(interval(1, "day"), "2016-12-13", "2026-12-13")).toBe("2026-12-14");
  });

  it("counts `after done` from the completion date, without catch-up", () => {
    expect(nextOccurrence(interval(3, "day", null, true), "2026-12-01", "2026-12-13")).toBe("2026-12-16");
    expect(nextOccurrence(interval(2, "week", null, true), null, "2026-12-13")).toBe("2026-12-27");
  });

  it("counts from the completion date when there is no due date", () => {
    expect(nextOccurrence(interval(1, "week"), null, "2026-12-13")).toBe("2026-12-20");
  });

  it("clamps to the end of a short month", () => {
    expect(nextOccurrence(interval(1, "month"), "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence(interval(1, "month", 31), "2027-02-28", "2027-02-28")).toBe("2027-03-31");
    expect(nextOccurrence(interval(1, "month", "last"), "2027-02-28", "2027-02-28")).toBe("2027-03-31");
  });

  it("keeps the day of the month through a catch-up", () => {
    // Feb 28 is still before the completion date; the next step lands on the 31st again.
    expect(nextOccurrence(interval(1, "month"), "2027-01-31", "2027-03-15")).toBe("2027-03-31");
  });

  it("steps a year, clamping Feb 29", () => {
    expect(nextOccurrence(interval(1, "year"), "2028-02-29", "2028-02-29")).toBe("2029-02-28");
    expect(nextOccurrence(interval(1, "year"), "2026-12-13", "2026-12-13")).toBe("2027-12-13");
  });

  it("steps day lists across the end of the week", () => {
    const monThu = days([1, 4]);
    expect(nextOccurrence(monThu, "2026-12-14", "2026-12-14")).toBe("2026-12-17"); // Mon → Thu
    expect(nextOccurrence(monThu, "2026-12-17", "2026-12-17")).toBe("2026-12-21"); // Thu → Mon
    expect(nextOccurrence(days([1, 2, 3, 4, 5]), "2026-12-18", "2026-12-18")).toBe("2026-12-21"); // Fri → Mon
  });
});

describe("seriesId", () => {
  it("is 8 alphanumeric chars, the same for the same input", () => {
    const a = seriesId("aB3xK9Qz", "2026-12-21");
    expect(a).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(seriesId("aB3xK9Qz", "2026-12-21")).toBe(a);
  });

  it("differs by id and by date", () => {
    const a = seriesId("aB3xK9Qz", "2026-12-21");
    expect(seriesId("aB3xK9Qz", "2026-12-28")).not.toBe(a);
    expect(seriesId("Qr7mN2pL", "2026-12-21")).not.toBe(a);
  });

  it("draws a free id when the derived one is taken", () => {
    const derived = seriesId("aB3xK9Qz", "2026-12-21");
    const taken = (id: string) => id === derived;
    const id = seriesId("aB3xK9Qz", "2026-12-21", taken);
    expect(id).not.toBe(derived);
    expect(id).toMatch(/^[A-Za-z0-9]{8}$/);
  });
});

describe("editing helpers", () => {
  it("parses a whole typed rule, with or without `every @`", async () => {
    const { parseRecurrenceRule } = await import("../../src/core/recurrence");
    expect(parseRecurrenceRule("2 weeks")).toEqual(interval(2, "week"));
    expect(parseRecurrenceRule(" every @ mon,thu after done ")).toEqual(days([1, 4], true));
    expect(parseRecurrenceRule("week call mom")).toBeNull();
    expect(parseRecurrenceRule("banana")).toBeNull();
    expect(parseRecurrenceRule("")).toBeNull();
  });

  it("finds the first date for a new repeat", async () => {
    const { firstOccurrence } = await import("../../src/core/recurrence");
    // 2026-12-14 is a Monday.
    expect(firstOccurrence(interval(1, "week"), "2026-12-14")).toBe("2026-12-14");
    expect(firstOccurrence(days([1, 4]), "2026-12-14")).toBe("2026-12-14");
    expect(firstOccurrence(days([4]), "2026-12-14")).toBe("2026-12-17");
    expect(firstOccurrence(interval(1, "month", 15), "2026-12-14")).toBe("2026-12-15");
    expect(firstOccurrence(interval(1, "month", 1), "2026-12-14")).toBe("2027-01-01");
    expect(firstOccurrence(interval(1, "month", "last"), "2027-02-10")).toBe("2027-02-28");
  });

  it("strips the token for display", async () => {
    const { stripRecurrence } = await import("../../src/core/recurrence");
    expect(stripRecurrence("Water every @ week due @ 2026-12-14")).toBe("Water due @ 2026-12-14");
    expect(stripRecurrence("Call every @ week call mom")).toBe("Call call mom");
    expect(stripRecurrence("every @ banana")).toBe("every @ banana");
  });
});
