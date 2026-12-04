/**
 * Corner points ("x,y x,y ...") of a pointy-top hexagon, the shape of the
 * board's tiles, for SVG polygons.
 */
export function hexPointsAt(cx: number, cy: number, radius: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 3) * i + Math.PI / 6;
    return `${(cx + radius * Math.cos(angle)).toFixed(3)},${(cy + radius * Math.sin(angle)).toFixed(3)}`;
  }).join(" ");
}

/** A hexagon of radius 1 around the origin. */
export const HEX_POINTS = hexPointsAt(0, 0, 1);
