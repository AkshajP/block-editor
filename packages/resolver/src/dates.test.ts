import { describe, expect, it } from "vitest";
import { formatDate, parseIsoDate } from "./dates";

describe("formatDate", () => {
  it("formats the closed token set", () => {
    expect(formatDate("2026-04-02", "MMMM yyyy")).toBe("April 2026");
    expect(formatDate("2026-04-02", "d MMM yy")).toBe("2 Apr 26");
    expect(formatDate("2026-04-02", "dd/MM/yyyy")).toBe("02/04/2026");
    expect(formatDate("2026-12-19T10:00:00Z", "M-d")).toBe("12-19");
  });

  it("keeps quoted literals", () => {
    expect(formatDate("2026-04-02", "'Submitted' MMMM")).toBe("Submitted April");
  });

  it("rejects non-dates", () => {
    expect(formatDate("April 2026", "yyyy")).toBeNull();
    expect(formatDate(20260402, "yyyy")).toBeNull();
    expect(parseIsoDate("2026-13-01")).toBeNull();
  });
});
