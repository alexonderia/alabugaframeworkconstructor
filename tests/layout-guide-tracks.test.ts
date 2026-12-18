import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideTracks, newGuide } from '../apps/editor/src/layout-guides';

test('stretched columns respect asymmetric canvas insets and layer margins', () => {
  const guide = { ...newGuide('columns'), count: 20, gutter: 8, margin: 10 };
  const tracks = guideTracks(guide, 1920, { start: 100, end: 200 });
  assert.equal(tracks.length, 20);
  assert.equal(tracks[0].start, 110);
  const last = tracks.at(-1)!;
  assert.ok(Math.abs(last.start + last.size - 1710) < 1e-8);
});

test('stretched rows respect top and bottom insets with automatic count', () => {
  const guide = { ...newGuide('rows'), count: null, size: 64 };
  const tracks = guideTracks(guide, 1080, { start: 176, end: 48 });
  assert.equal(tracks[0].start, 176);
  const last = tracks.at(-1)!;
  assert.ok(last.start + last.size <= 1032);
});

test('insets leave positioned layers unchanged and reject empty stretch regions', () => {
  const guide = { ...newGuide('columns'), alignment: 'start' as const, offset: 30 };
  assert.deepEqual(guideTracks(guide, 1920, { start: 100, end: 200 }), guideTracks(guide, 1920));
  assert.deepEqual(guideTracks(newGuide('columns'), 100, { start: 60, end: 60 }), []);
});
