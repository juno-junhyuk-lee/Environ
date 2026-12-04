import { ELEMENTS } from "../../world/index.ts";
import type { TileChange } from "../board/boardState.ts";
import { MEASURE_NAMES } from "../inspector/tileInsight.ts";
import { describeTilePosition, tileLetter } from "./tilePosition.ts";

/** One decimal, as conditions are stored and the inspector shows them. */
export function formatCondition(value: number): string {
  return value.toFixed(1);
}

/** Signed, with a real minus sign: "+3", "−2", "+0.5". */
export function formatDelta(delta: number): string {
  const rounded = Math.round(delta * 10) / 10;
  const size = Math.abs(rounded);
  const text = Number.isInteger(size) ? String(size) : size.toFixed(1);
  return `${rounded < 0 ? "−" : "+"}${text}`;
}

/** What the card says for screen readers, in one go. */
export function describeChanges(changes: readonly TileChange[]): string {
  if (changes.length === 0) return "No tiles changed.";
  return changes
    .map(
      (change, index) =>
        `Tile ${tileLetter(index)}: ${ELEMENTS[change.element].label}, ${describeTilePosition(change.q, change.r)}. ${MEASURE_NAMES[change.element]} ${formatCondition(change.before)} to ${formatCondition(change.after)}, ${formatDelta(change.after - change.before)}.`,
    )
    .join(" ");
}
