import { describe, expect, it } from "vitest";
import type { TileChange } from "../board/boardState.ts";
import { describeChanges, formatCondition, formatDelta } from "./eventText.ts";

describe("formatDelta", () => {
  it("signs changes, using a real minus", () => {
    expect(formatDelta(3)).toBe("+3");
    expect(formatDelta(-2)).toBe("−2");
    expect(formatDelta(0.5)).toBe("+0.5");
    expect(formatDelta(-0.3)).toBe("−0.3");
  });
});

describe("formatCondition", () => {
  it("shows one decimal place", () => {
    expect(formatCondition(10.4)).toBe("10.4");
    expect(formatCondition(50)).toBe("50.0");
  });
});

describe("describeChanges", () => {
  it("lists each tile with where it is and what it goes from and to", () => {
    const changes: TileChange[] = [
      {
        tileId: "1,-1",
        element: "forest",
        q: 1,
        r: -1,
        before: 10.4,
        after: 13.4,
      },
      {
        tileId: "-1,1",
        element: "fresh_water_body",
        q: -1,
        r: 1,
        before: 50,
        after: 48,
      },
    ];
    const text = describeChanges(changes);
    expect(text).toContain("Tile A: Forest, upper row, right.");
    expect(text).toContain("10.4 to 13.4, +3.");
    expect(text).toContain("Tile B: Fresh Water Body, lower row, left.");
    expect(text).toContain("50.0 to 48.0, −2.");
  });

  it("says so when nothing changed", () => {
    expect(describeChanges([])).toBe("No tiles changed.");
  });
});
