import type { Tile } from "../board/board.ts";
import type { TileChange } from "../board/boardState.ts";
import { axialToWorld, hexOutline } from "../board/geometry.ts";
import { tileLetter } from "./tilePosition.ts";

// A touch smaller than the real tile, so the hexagons keep a thin gap.
const HEX_SCALE = 0.92;

// The corners of one tile, around its centre (the board's own geometry).
const CORNERS = hexOutline(0)
  .slice(0, 6)
  .map(([x, , z]) => ({ x: x * HEX_SCALE, z: z * HEX_SCALE }));

function pointsAt(cx: number, cz: number): string {
  return CORNERS.map(
    ({ x, z }) => `${(cx + x).toFixed(3)},${(cz + z).toFixed(3)}`,
  ).join(" ");
}

interface IslandMapProps {
  tiles: readonly Tile[];
  /** The tiles to light up and letter, in order (A, B, ...). */
  changes: readonly TileChange[];
  /** The tile under the pointer, on the map or in the list beside it. */
  activeId: string | null;
  onActive: (tileId: string | null) => void;
}

/**
 * The island seen from above, laid out exactly as the board is, with the
 * tiles an event changed lit up and lettered to match the list beside it.
 * Everything else is faded back, so the eye goes straight to what changed.
 * Decorative: the list carries the same information in words.
 */
export function IslandMap({
  tiles,
  changes,
  activeId,
  onActive,
}: IslandMapProps) {
  const letters = new Map(
    changes.map((change, index) => [change.tileId, tileLetter(index)]),
  );
  // Faded tiles first, so a lit tile's thicker border is never painted over.
  const ordered = [
    ...tiles.filter((tile) => !letters.has(tile.id)),
    ...tiles.filter((tile) => letters.has(tile.id)),
  ];

  return (
    <svg
      className="event-map"
      viewBox="-2.6 -2.4 5.2 4.8"
      aria-hidden="true"
      focusable="false"
    >
      {ordered.map((tile) => {
        const [cx, , cz] = axialToWorld(tile.q, tile.r);
        const letter = letters.get(tile.id);
        const state = [
          "event-hex",
          letter === undefined ? "" : "is-changed",
          tile.id === activeId ? "is-active" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <g
            key={tile.id}
            onPointerEnter={() => {
              if (letter !== undefined) onActive(tile.id);
            }}
            onPointerLeave={() => {
              if (letter !== undefined) onActive(null);
            }}
          >
            {letter !== undefined && (
              <polygon
                className="event-hex-ring"
                data-element={tile.element}
                points={pointsAt(cx, cz)}
              />
            )}
            <polygon
              className={state}
              data-element={tile.element}
              points={pointsAt(cx, cz)}
            />
            {letter !== undefined && (
              <text
                className="event-hex-letter"
                x={cx}
                y={cz}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {letter}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
