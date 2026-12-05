// Unit tests of the horizon measurement maths of the card (run with `node --test`).
import assert from "node:assert/strict";
import { test } from "node:test";

// The card defines custom elements when it loads: give it the bare minimum.
globalThis.HTMLElement = class {};
globalThis.customElements = { get: () => undefined, define: () => {} };
globalThis.window = { customCards: [] };
const originalInfo = console.info;
console.info = () => {};
const card = await import("../../custom_components/astrocast/frontend/astrocast-card.js");
console.info = originalInfo;

const { cameraDirection, topEdgeDirection, orientationAlpha, horizonBins, horizonProfile, wrapAngle } = card;

const close = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const closeAz = (actual, expected, tolerance = 1e-6) => {
  const d = Math.abs(((actual - expected + 540) % 360) - 180);
  assert.ok(d <= tolerance, `azimuth ${actual} != ${expected}`);
};

test("rear camera of an upright phone looks at the horizon", () => {
  const north = cameraDirection(0, 90, 0);
  closeAz(north.azimuth, 0);
  close(north.altitude, 0);
  // Alpha turns counter-clockwise: alpha 270° faces east.
  closeAz(cameraDirection(270, 90, 0).azimuth, 90);
  closeAz(cameraDirection(90, 90, 0).azimuth, 270);
});

test("tilting the phone back raises the camera", () => {
  const up = cameraDirection(0, 120, 0);
  close(up.altitude, 30);
  closeAz(up.azimuth, 0);
  close(cameraDirection(0, 0, 0).altitude, -90); // flat, screen up: looks at the ground
  close(cameraDirection(0, 180, 0).altitude, 90); // flat, screen down: looks at the zenith
});

test("equivalent Euler angles give the same direction (no jump when upright)", () => {
  for (const [a, b, g] of [
    [30, 90, 0],
    [40, 100, 10],
    [200, 85, -20],
  ]) {
    const d1 = cameraDirection(a, b, g);
    const d2 = cameraDirection(a + 180, 180 - b, g + 180);
    closeAz(d1.azimuth, d2.azimuth, 1e-6);
    close(d1.altitude, d2.altitude, 1e-6);
  }
  // Continuity across beta = 90°.
  const below = cameraDirection(10, 89.9, 0);
  const above = cameraDirection(10, 90.1, 0);
  closeAz(below.azimuth, above.azimuth, 0.01);
  close(below.altitude, above.altitude, 0.2);
});

test("sighting along the top edge without camera", () => {
  closeAz(topEdgeDirection(0, 0).azimuth, 0);
  close(topEdgeDirection(0, 0).altitude, 0);
  close(topEdgeDirection(0, 30).altitude, 30);
  closeAz(topEdgeDirection(90, 0).azimuth, 270);
});

test("compass heading and absolute orientation", () => {
  assert.deepEqual(orientationAlpha({ webkitCompassHeading: 90, alpha: 12 }), { alpha: 270, absolute: true });
  assert.deepEqual(orientationAlpha({ alpha: 45, absolute: true }), { alpha: 45, absolute: true });
  assert.deepEqual(orientationAlpha({ alpha: 45 }), { alpha: 45, absolute: false });
  assert.equal(orientationAlpha({ alpha: null }), null);
  assert.equal(wrapAngle(-10), 350);
  assert.equal(wrapAngle(725), 5);
});

test("samples are grouped by 5° of azimuth with their median", () => {
  const samples = [
    { az: 11, alt: 12 },
    { az: 12, alt: 40 }, // a wild aim does not move the median much
    { az: 13, alt: 14 },
    { az: 359, alt: 8 },
    { az: 2, alt: -3 }, // below the horizon: clamped to 0
  ];
  const bins = horizonBins(samples);
  assert.equal(bins.length, 72);
  assert.equal(bins[2], 14);
  assert.equal(bins[71], 8);
  assert.equal(bins[0], 0);
  assert.equal(bins[10], null);
  // A calibration shifts every sample.
  const shifted = horizonBins(samples, { offset: -10, altOffset: 1 });
  assert.equal(shifted[0], 15);
  assert.equal(shifted[69], 9);
});

test("the profile is simplified within the tolerance", () => {
  const flat = horizonProfile(new Array(72).fill(10));
  assert.deepEqual(flat, [
    [2.5, 10],
    [357.5, 10],
  ]);
  // A wall of trees to the south-west between 200° and 250°.
  const bins = Array.from({ length: 72 }, (_, i) => {
    const az = (i + 0.5) * 5;
    return az > 200 && az < 250 ? 35 : 8;
  });
  bins[10] = null; // a direction that was not measured is left out
  const profile = horizonProfile(bins, 1);
  assert.ok(profile.length < 12, `${profile.length} points`);
  assert.ok(!profile.some(([az]) => az === 52.5));
  const at = (az) => {
    for (let k = 0; k < profile.length - 1; k++) {
      const [x0, y0] = profile[k];
      const [x1, y1] = profile[k + 1];
      if (az >= x0 && az <= x1) return y0 + ((y1 - y0) * (az - x0)) / (x1 - x0);
    }
    return null;
  };
  bins.forEach((v, i) => {
    if (v === null) return;
    const value = at((i + 0.5) * 5);
    if (value !== null) assert.ok(Math.abs(value - v) <= 1 + 1e-9, `bin ${i}: ${value} vs ${v}`);
  });
});
