const MIN_BOARD_SCALE = 0.15;
const MAX_BOARD_SCALE = 1.1;

/** Fit the board using the existing toolbar and viewport insets. */
export function fitBoardCamera(bounds, { width, height }) {
  if (!bounds) return { x: width / 2 - 120, y: height / 2 - 100, scale: 1 };
  const scale = Math.max(
    MIN_BOARD_SCALE,
    Math.min(
      MAX_BOARD_SCALE,
      (width - 120) / bounds.width,
      (height - 190) / bounds.height,
    ),
  );
  return {
    x: (width - bounds.width * scale) / 2 - bounds.x * scale,
    y: (height - bounds.height * scale) / 2 - bounds.y * scale - 5,
    scale,
  };
}

/** Frame content in a supplied rectangle without moving its world coordinates. */
export function frameBoardCamera(bounds, area) {
  if (!bounds || area.width <= 32 || area.height <= 24) return null;
  const scale = Math.max(
    MIN_BOARD_SCALE,
    Math.min(
      MAX_BOARD_SCALE,
      (area.width - 32) / bounds.width,
      (area.height - 24) / bounds.height,
    ),
  );
  return {
    scale,
    x: area.x + (area.width - bounds.width * scale) / 2 - bounds.x * scale,
    y: area.y + (area.height - bounds.height * scale) / 2 - bounds.y * scale,
  };
}

/** Development and Editing open on the pending area and first few steps. */
export function phaseBoardCamera(
  phase,
  cells,
  { width: viewportWidth, height: viewportHeight },
) {
  const columns = phase === "editing" ? 4 : 3;
  const left = -780;
  const right = 400 + columns * 360;
  const bottom = Math.min(
    1500,
    Math.max(900, ...cells.map((cell) => cell.y + 400)),
  );
  const width = right - left;
  const scale = Math.max(
    0.3,
    Math.min(
      0.75,
      (viewportWidth - 140) / width,
      (viewportHeight - 190) / bottom,
    ),
  );
  return {
    scale,
    x: (viewportWidth - width * scale) / 2 - left * scale,
    y: 96 + Math.max(0, (viewportHeight - 190 - bottom * scale) / 2),
  };
}

export function centerCameraOnItem(item, scale, { width, height }) {
  return {
    scale,
    x: width / 2 - (item.x + item.width / 2) * scale,
    y: height / 2 - (item.y + item.height / 2) * scale,
  };
}
