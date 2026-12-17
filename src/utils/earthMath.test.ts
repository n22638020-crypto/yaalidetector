import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateEarthNodes,
  isLandCoordinate,
  projectSpherePoint,
} from './earthMath';

test('isLandCoordinate identifies major continents vs open oceans', () => {
  // Continents
  assert.equal(isLandCoordinate(40, -100), true, 'North America');
  assert.equal(isLandCoordinate(-15, -60), true, 'South America');
  assert.equal(isLandCoordinate(50, 15), true, 'Europe');
  assert.equal(isLandCoordinate(10, 20), true, 'Africa');
  assert.equal(isLandCoordinate(35, 100), true, 'Asia');
  assert.equal(isLandCoordinate(-25, 135), true, 'Australia');

  // Deep open oceans
  assert.equal(isLandCoordinate(0, -140), false, 'Central Pacific');
  assert.equal(isLandCoordinate(-35, -20), false, 'South Atlantic');
});

test('generateEarthNodes produces land and sparse ocean nodes without NaNs', () => {
  const nodes = generateEarthNodes(600);
  assert.ok(nodes.length > 150, 'should produce enough surface points');
  const landCount = nodes.filter((n) => n.isLand).length;
  const oceanCount = nodes.filter((n) => !n.isLand).length;
  assert.ok(landCount > 40, 'should include continent dots');
  assert.ok(oceanCount > 20, 'should include sparse ocean grid dots');
  for (const node of nodes) {
    assert.ok(Number.isFinite(node.lat) && Number.isFinite(node.lon));
  }
});

test('projectSpherePoint flips hemisphere depth when rotated 180 degrees', () => {
  const front = projectSpherePoint(0, 0, 0, 0, 100, 150, 150);
  assert.ok(front.z3d > 95);
  assert.ok(front.frontFactor > 0.95);
  assert.ok(Math.abs(front.sx - 150) < 0.001);
  assert.ok(Math.abs(front.sy - 150) < 0.001);

  const back = projectSpherePoint(0, 0, Math.PI, 0, 100, 150, 150);
  assert.ok(back.z3d < -95);
  assert.ok(back.frontFactor < 0.05);
});
