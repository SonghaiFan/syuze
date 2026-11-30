import test from "node:test";
import assert from "node:assert/strict";
import {
  fitBoardCamera,
  frameBoardCamera,
  phaseBoardCamera,
  centerCameraOnItem,
} from "../../src/spatial/camera-layout.js";

const viewport = { width: 1440, height: 1000 };
const screenCenter = (bounds, camera) => ({
  x: camera.x + (bounds.x + bounds.width / 2) * camera.scale,
  y: camera.y + (bounds.y + bounds.height / 2) * camera.scale,
});

test("fit keeps translated content centred with the existing vertical offset", () => {
  const bounds = { x: -400, y: 170, width: 2000, height: 500 };
  const original = structuredClone(bounds);
  const camera = fitBoardCamera(bounds, viewport);
  assert.equal(camera.scale, 0.66);
  assert.deepEqual(screenCenter(bounds, camera), { x: 720, y: 495 });
  assert.deepEqual(bounds, original);
});

test("empty and extreme boards keep their established default and zoom limits", () => {
  assert.deepEqual(fitBoardCamera(null, viewport), {
    x: 600,
    y: 400,
    scale: 1,
  });
  assert.equal(
    fitBoardCamera({ x: 0, y: 0, width: 10, height: 10 }, viewport).scale,
    1.1,
  );
  assert.equal(
    fitBoardCamera({ x: 0, y: 0, width: 100000, height: 100000 }, viewport)
      .scale,
    0.15,
  );
});

test("framing uses the supplied screen rectangle and rejects unusable areas", () => {
  const bounds = { x: -100, y: -200, width: 600, height: 400 };
  const area = { x: 200, y: 100, width: 632, height: 424 };
  const camera = frameBoardCamera(bounds, area);
  assert.equal(camera.scale, 1);
  assert.deepEqual(screenCenter(bounds, camera), { x: 516, y: 312 });
  assert.equal(frameBoardCamera(bounds, { ...area, width: 32 }), null);
  assert.equal(frameBoardCamera(bounds, { ...area, height: 24 }), null);
  assert.equal(frameBoardCamera(null, area), null);
});

test("phase framing reserves different widths for Development and Editing", () => {
  const development = phaseBoardCamera("development", [], viewport);
  const editing = phaseBoardCamera("editing", [], viewport);
  assert.ok(development.scale > editing.scale);
  assert.equal(
    phaseBoardCamera("editing", [], { width: 390, height: 844 }).scale,
    0.3,
  );
  assert.deepEqual(
    phaseBoardCamera("development", [{ y: 5000 }], viewport),
    phaseBoardCamera("development", [{ y: 1100 }], viewport),
    "Very tall tables retain the existing height cap",
  );
});

test("centering an item retains zoom and places its centre at the viewport centre", () => {
  const item = { x: -500, y: 300, width: 280, height: 400 };
  const camera = centerCameraOnItem(item, 0.75, viewport);
  assert.equal(camera.scale, 0.75);
  assert.deepEqual(screenCenter(item, camera), { x: 720, y: 500 });
});
