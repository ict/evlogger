import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumptionSegments } from './consumption.js';

// Energy is stored in 1/100 kWh, like the API returns it.
const charge = (odo, kwh, soc, date = '2026-11-01') => ({
  car_odometer: odo, kwh_charged: Math.round(kwh * 100), car_soc_after: soc, date,
});

const round = (segments) => segments.map(({ km, kwh }) => ({ km, kwh: Math.round(kwh * 100) / 100 }));

test('raw kWh per segment without capacity', () => {
  const segs = consumptionSegments([charge(1000, 20, 80), charge(1100, 18, 80)], 0);
  assert.deepEqual(round(segs), [{ km: 100, kwh: 18 }]);
});

test('top-up to a higher SoC after a short trip is not counted as consumption', () => {
  // 71 % -> 16 km -> charged 27.37 kWh to 100 %: only ~4.5 kWh were really used (79 kWh battery).
  const segs = consumptionSegments([charge(62352, 34.34, 71), charge(62368, 27.37, 100)], 79);
  assert.deepEqual(round(segs), [{ km: 16, kwh: 4.46 }]);
});

test('charging to a lower SoC than before adds the drained energy', () => {
  const segs = consumptionSegments([charge(61923, 28.14, 100), charge(62296, 23.37, 37)], 79);
  assert.deepEqual(round(segs), [{ km: 373, kwh: 73.14 }]);
});

test('falls back to raw kWh when a SoC is missing', () => {
  const segs = consumptionSegments([charge(1000, 20, null), charge(1100, 18, 80)], 79);
  assert.deepEqual(round(segs), [{ km: 100, kwh: 18 }]);
});

test('sorts by odometer and skips charges without odometer or distance', () => {
  const segs = consumptionSegments(
    [charge(1100, 18, null), { kwh_charged: 500, date: '2026-11-01' }, charge(1000, 20, null), charge(1100, 5, null)],
    0,
  );
  assert.equal(segs.length, 1);
  assert.equal(segs[0].km, 100);
});

test('drops segments whose corrected energy is not positive', () => {
  assert.deepEqual(consumptionSegments([charge(1000, 10, 50), charge(1010, 2, 90)], 79), []);
});

test('segment is attributed to the charge that ends it', () => {
  const end = charge(1100, 18, null, '2026-12-05');
  assert.equal(consumptionSegments([charge(1000, 20, null, '2026-11-22'), end], 0)[0].charge, end);
});
