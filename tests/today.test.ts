import { describe, expect, it } from "vitest";
import { todayWib } from "@/lib/today";

describe("todayWib", () => {
  it("berganti hari tepat pukul 00.00 WIB", () => {
    expect(todayWib(new Date("2026-12-25T16:59:59Z")).key).toBe("2026-12-25");
    expect(todayWib(new Date("2026-12-25T17:00:00Z")).key).toBe("2026-12-26");
  });
});
