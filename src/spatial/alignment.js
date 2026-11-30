import { selectedBounds } from "./model.js";

const SNAP_DISTANCE_PX = 5;

function anchors(start, size) {
  return [start, start + size / 2, start + size];
}

function nearestAnchor(moving, targets, tolerance, best) {
  for (const edge of targets) {
    for (const value of moving) {
      const delta = edge - value;
      if (
        Math.abs(delta) < tolerance &&
        (!best || Math.abs(delta) < Math.abs(best.delta))
      ) {
        best = { delta, edge };
      }
    }
  }
  return best;
}

/** Align edges and centres in world coordinates using a fixed screen-pixel tolerance. */
export function snapTranslation(items, targets, { dx, dy }, scale) {
  const bounds = selectedBounds(items);
  if (!bounds) return { dx, dy, vertical: null, horizontal: null };

  const movingX = anchors(bounds.x + dx, bounds.width);
  const movingY = anchors(bounds.y + dy, bounds.height);
  const tolerance = SNAP_DISTANCE_PX / scale;
  let horizontal = null;
  let vertical = null;

  for (const target of targets) {
    const other = selectedBounds([target]);
    vertical = nearestAnchor(
      movingX,
      anchors(other.x, other.width),
      tolerance,
      vertical,
    );
    horizontal = nearestAnchor(
      movingY,
      anchors(other.y, other.height),
      tolerance,
      horizontal,
    );
  }

  return {
    dx: dx + (vertical?.delta ?? 0),
    dy: dy + (horizontal?.delta ?? 0),
    vertical: vertical?.edge ?? null,
    horizontal: horizontal?.edge ?? null,
  };
}
