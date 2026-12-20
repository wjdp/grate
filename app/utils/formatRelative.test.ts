import { describe, expect, it } from "vitest";
import formatRelative from "./formatRelative";

const now = new Date("2026-12-20T12:00:00Z");

describe("formatRelative", () => {
  it.each([
    ["2026-12-20T11:59:45Z", "just now"],
    ["2026-12-20T11:20:00Z", "40 minutes ago"],
    ["2026-12-20T07:00:00Z", "5 hours ago"],
    ["2026-12-16T12:00:00Z", "4 days ago"],
  ])("describes %s", (value, expected) => {
    expect(formatRelative(value, now)).toBe(expected);
  });
});
