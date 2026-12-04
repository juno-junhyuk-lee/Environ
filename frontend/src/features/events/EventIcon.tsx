import type { ElementName } from "../../world/index.ts";
import { HEX_POINTS } from "./hexShape.ts";

/** Simple 24 x 24 glyphs, one per element, and a spark for a quiet decade. */
const GLYPHS: Record<ElementName | "quiet", string> = {
  forest: "M12 2.5 18 11h-3.2l3.7 5.8h-13L9.2 11H6ZM10.6 16.6h2.8V21h-2.8Z",
  fresh_water_body:
    "M12 2.6c-3.6 4.4-6.6 8-6.6 11.6a6.6 6.6 0 0 0 13.2 0c0-3.6-3-7.2-6.6-11.6Z",
  human_settlement: "M12 3 2.5 11.5h3V21H10v-6h4v6h4.5v-9.5h3Z",
  quiet: "M12 2.5 14.4 9.6 21.5 12 14.4 14.4 12 21.5 9.6 14.4 2.5 12 9.6 9.6Z",
};

/**
 * The badge in the card's heading: a hexagon like the board's tiles with the
 * affected element's glyph in it (a spark when nothing happened).
 */
export function EventIcon({ element }: { element: ElementName | null }) {
  return (
    <svg
      className="event-medallion"
      viewBox="-1.1 -1.1 2.2 2.2"
      aria-hidden="true"
      focusable="false"
    >
      <polygon className="event-medallion-hex" points={HEX_POINTS} />
      <path
        className="event-medallion-glyph"
        d={GLYPHS[element ?? "quiet"]}
        transform="scale(0.044) translate(-12 -12)"
      />
    </svg>
  );
}
