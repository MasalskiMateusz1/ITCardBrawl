/** A point or offset on screen (px). */
export type Point = { x: number; y: number };

/** A box on screen (px), e.g. a `DOMRect`. */
export type Box = { left: number; top: number; width: number; height: number };

/** How high an arc bends above its ends: a share of their distance, within limits (px). */
const ARC_SHARE = 0.3;
const ARC_MIN = 40;
const ARC_MAX = 200;

/** The centre of a box. */
export function centre(box: Box): Point {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * The control point of a quadratic arc from `a` to `b`: above the midpoint, so the arc bends
 * upwards, by a share of the distance between the ends.
 */
export function arcControl(a: Point, b: Point): Point {
  const arc = Math.min(ARC_MAX, Math.max(ARC_MIN, Math.hypot(b.x - a.x, b.y - a.y) * ARC_SHARE));
  return { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - arc };
}

/** The SVG path of the quadratic arc from `a` to `b` (see `arcControl`). */
export function arcPath(a: Point, b: Point): string {
  const c = arcControl(a, b);
  return `M ${a.x} ${a.y} Q ${c.x} ${c.y} ${b.x} ${b.y}`;
}
