import test from "node:test";
import assert from "node:assert/strict";
import { snapTranslation } from "../../src/spatial/alignment.js";
import { selectedBounds } from "../../src/spatial/model.js";

const card = (id, x, y, width = 20, height = 20, rotation = 0) => ({
  id,
  x,
  y,
  width,
  height,
  rotation,
});

test("snapping aligns edges at coordinate zero and does not mutate items", () => {
  const items = [card("moving", 3, 3)];
  const targets = [card("target", 0, 0)];
  const original = structuredClone([items, targets]);
  assert.deepEqual(snapTranslation(items, targets, { dx: 0, dy: 0 }, 1), {
    dx: -3,
    dy: -3,
    vertical: 0,
    horizontal: 0,
  });
  assert.deepEqual([items, targets], original);
});

test("snap tolerance stays five screen pixels and excludes the exact boundary", () => {
  const items = [card("moving", 6, 100)];
  const targets = [card("target", 0, 0)];
  assert.equal(snapTranslation(items, targets, { dx: 0, dy: 0 }, 0.5).dx, 4);
  assert.equal(snapTranslation(items, targets, { dx: 0, dy: 0 }, 2).dx, 0);
  assert.equal(
    snapTranslation([card("moving", 5, 100)], targets, { dx: 0, dy: 0 }, 1)
      .vertical,
    null,
  );
});

test("the closest target wins independently on each axis", () => {
  const result = snapTranslation(
    [card("moving", 100, 100)],
    [card("farther", 104, 104), card("nearer", 102, 101)],
    { dx: 0, dy: 0 },
    1,
  );
  assert.deepEqual(result, { dx: 2, dy: 1, vertical: 102, horizontal: 101 });
});

test("rotated multi-selection snaps as one bounding box", () => {
  const items = [card("a", 10, 20, 40, 10, 90), card("b", 100, 50)];
  const bounds = selectedBounds(items);
  const result = snapTranslation(
    items,
    [card("target", bounds.x + 3, 500)],
    { dx: 1, dy: 0 },
    1,
  );
  assert.equal(result.dx, 3);
  assert.equal(result.vertical, bounds.x + 3);
  assert.equal(result.dy, 0);
});

test("empty selections and missing targets preserve the requested move", () => {
  assert.deepEqual(snapTranslation([], [], { dx: 12, dy: -7 }, 1), {
    dx: 12,
    dy: -7,
    vertical: null,
    horizontal: null,
  });
  assert.deepEqual(
    snapTranslation([card("a", 0, 0)], [], { dx: 12, dy: -7 }, 1),
    { dx: 12, dy: -7, vertical: null, horizontal: null },
  );
});
