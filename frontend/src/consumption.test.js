import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumptionSegments, summarizeSegments, summarizeSegmentsBy, pricePerKwh } from './consumption.js';
import { monthKey, yearOf, ymd } from './period.js';

// Energy is stored in 1/100 kWh, like the API returns it.
const charge = (odo, kwh, soc, date = '2026-11-01') => ({
  car_odometer: odo, kwh_charged: Math.round(kwh * 100), car_soc_after: soc, date,
});

const round = (segments) => segments.map(({ km, kwh }) => ({ km, kwh: kwh == null ? null : Math.round(kwh * 100) / 100 }));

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

test('keeps the distance of segments whose corrected energy is not positive', () => {
  assert.deepEqual(round(consumptionSegments([charge(1000, 10, 50), charge(1010, 2, 90)], 79)), [{ km: 10, kwh: null }]);
});

test('segment is attributed to the charge that ends it', () => {
  const end = charge(1100, 18, null, '2026-12-05');
  assert.equal(consumptionSegments([charge(1000, 20, null, '2026-11-22'), end], 0)[0].charge, end);
});

test('summary counts all distance but only usable segments for consumption', () => {
  const priced = (c, price) => ({ ...c, price_total: price });
  const segs = consumptionSegments([
    charge(1000, 10, 50),
    priced(charge(1010, 2, 90), 100), // top-up: 10 km, no usable energy
    priced(charge(1110, 20, 70), 600), // 100 km, 20 + 79 * 0.2 = 35.8 kWh
    charge(1210, 15, 60), // 100 km, unpriced
  ], 79);
  const s = summarizeSegments(segs);
  assert.equal(s.km, 210);
  assert.equal(Math.round(s.kwhPer100km * 100) / 100, Math.round((35.8 + 22.9) / 200 * 100 * 100) / 100);
  assert.equal(s.costPer100km, 7 / 110 * 100);
});

test('summary of no segments has no rates', () => {
  assert.deepEqual(summarizeSegments([]), { km: 0, kwh: 0, cost: 0, kwhPer100km: null, costPer100km: null });
});

test('monthly distance adds up to the total distance', () => {
  const charges = [charge(1000, 10, null, '2026-10-30T12:00:00'), charge(1300, 40, null, '2026-11-02T12:00:00'), charge(1500, 30, null, '2026-11-20T12:00:00')];
  const segs = consumptionSegments(charges, 0);
  const byMonth = summarizeSegmentsBy(segs, (s) => monthKey(s.charge.date));
  assert.deepEqual(Object.keys(byMonth), ['2026-11']);
  assert.equal(byMonth['2026-11'].km, summarizeSegments(segs).km);
});

test('price per kWh is weighted by energy and skips unpriced charges', () => {
  const c = (kwh, price) => ({ kwh_charged: kwh * 100, price_total: price });
  // 5 kWh at 0.79 and 50 kWh at 0.30: 18.95 € / 55 kWh
  assert.equal(pricePerKwh([c(5, 395), c(50, 1500), c(30, null)]), 1895 / 5500);
  assert.equal(pricePerKwh([c(10, 0)]), 0);
  assert.equal(pricePerKwh([c(10, null)]), null);
});

test('month and year use local time', () => {
  const justAfterNewYear = new Date(2027, 0, 1, 0, 30).toISOString();
  assert.equal(monthKey(justAfterNewYear), '2027-01');
  assert.equal(yearOf(justAfterNewYear), 2027);
});

test('ymd is the local calendar day', () => {
  assert.equal(ymd(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
