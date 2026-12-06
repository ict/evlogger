// Fuel-log convention: charge i refills the energy used in the segment between charge i-1 and i.
// When both charges carry SoC and the battery capacity is known, the SoC delta corrects for charges
// that don't refill to the same level (topping up from 70 % to 100 % before a trip is not driving).
// Without that correction a single top-up after a few kilometres reads as 150+ kWh/100 km.

/**
 * Consumption segments of one car's charges.
 * @param {Array} charges charges of a single car (any order); entries without odometer are skipped
 * @param {number} capacity usable battery capacity in kWh (0 or missing disables the SoC correction)
 * @returns {Array<{charge: object, km: number, kwh: number}>} one entry per segment, attributed to the
 *   charge that ends it; segments without distance or with a non-positive corrected energy are dropped
 */
export function consumptionSegments(charges, capacity) {
  const withOdo = charges.filter((c) => c.car_odometer).sort((a, b) => a.car_odometer - b.car_odometer);
  const cap = capacity || 0;
  const segments = [];
  for (let i = 1; i < withOdo.length; i++) {
    const a = withOdo[i - 1], b = withOdo[i];
    const km = b.car_odometer - a.car_odometer;
    if (km <= 0) continue;
    const haveSoc = cap > 0 && a.car_soc_after != null && b.car_soc_after != null;
    const kwh = haveSoc
      ? b.kwh_charged / 100 + cap * (a.car_soc_after - b.car_soc_after) / 100
      : b.kwh_charged / 100;
    if (kwh <= 0) continue;
    segments.push({ charge: b, km, kwh });
  }
  return segments;
}
