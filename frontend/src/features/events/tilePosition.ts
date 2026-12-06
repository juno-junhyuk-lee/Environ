const ROWS = ["top", "upper", "middle", "lower", "bottom"] as const;

/**
 * Where a tile sits on the island, in words: "top row, left". Rows count from
 * the top of the screen and sides from the left, as the board is drawn, so a
 * player can find the tile without knowing about coordinates.
 */
export function describeTilePosition(q: number, r: number): string {
  const row = ROWS[r + 2] ?? "middle";
  // Rows are offset by half a tile each, so the screen position along a row
  // is q + r / 2: -2 (far left) to 2 (far right).
  const x = q + r / 2;
  let side: string;
  if (x <= -1.5) side = "far left";
  else if (x <= -0.5) side = "left";
  else if (x < 0.5) side = "centre";
  else if (x < 1.5) side = "right";
  else side = "far right";
  return `${row} row, ${side}`;
}

/** The label a changed tile gets on the card and the map: A, B, C... */
export function tileLetter(index: number): string {
  return String.fromCharCode(65 + index);
}
