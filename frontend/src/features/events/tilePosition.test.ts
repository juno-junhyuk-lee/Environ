import { describe, expect, it } from "vitest";
import { createDefaultWorld } from "../../world/index.ts";
import { describeTilePosition, tileLetter } from "./tilePosition.ts";

describe("describeTilePosition", () => {
  it("names the corners and the centre of the island", () => {
    expect(describeTilePosition(0, 0)).toBe("middle row, centre");
    expect(describeTilePosition(1, -2)).toBe("top row, centre");
    expect(describeTilePosition(0, -2)).toBe("top row, left");
    expect(describeTilePosition(2, -2)).toBe("top row, right");
    expect(describeTilePosition(-2, 2)).toBe("bottom row, left");
    expect(describeTilePosition(-2, 0)).toBe("middle row, far left");
    expect(describeTilePosition(2, 0)).toBe("middle row, far right");
  });

  it("reads rows from the top of the screen and sides from the left", () => {
    expect(describeTilePosition(1, -1)).toBe("upper row, right");
    expect(describeTilePosition(-1, 1)).toBe("lower row, left");
    expect(describeTilePosition(1, 0)).toBe("middle row, right");
    expect(describeTilePosition(-1, 0)).toBe("middle row, left");
  });

  it("gives every tile on the board a position", () => {
    for (const { q, r } of createDefaultWorld().tiles) {
      expect(describeTilePosition(q, r)).toMatch(
        /^(top|upper|middle|lower|bottom) row, (far left|left|centre|right|far right)$/,
      );
    }
  });
});

describe("tileLetter", () => {
  it("counts A, B, C", () => {
    expect([0, 1, 2].map(tileLetter)).toEqual(["A", "B", "C"]);
  });
});
