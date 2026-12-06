// Fuel-log convention: charge i refills the energy used in the segment between charge i-1 and i.
// When both charges carry SoC and the battery capacity is known, the SoC delta corrects for charges
// that don't refill to the same level (topping up from 70 % to 100 % before a trip is not driving).
// Without that correction a single top-up after a few kilometres reads as 150+ kWh/100 km.

/**
 * Segments between consecutive charges of one car.
 * @param {Array} charges charges of a single car (any order); entries without odometer are skipped
 * @param {number} capacity usable battery capacity in kWh (0 or missing disables the SoC correction)
 * @returns {Array<{charge: object, km: number, kwh: number|null}>} one entry per segment with distance,
 *   attributed to the charge that ends it. kwh is null when the SoC-corrected energy is not positive:
 *   the km still count as distance, but the segment says nothing about consumption.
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
    segments.push({ charge: b, km, kwh: kwh > 0 ? kwh : null });
  }
  return segments;
}

/**
 * Totals of a list of segments.
 * km: all distance. kwhPer100km: over segments with usable energy only.
 * costPer100km (€): the price of the charge ending a segment, over segments whose charge has a price.
 */
export function summarizeSegments(segments) {
  let km = 0, kwh = 0, consKm = 0, cost = 0, costKm = 0;
  for (const s of segments) {
    km += s.km;
    if (s.kwh != null) { kwh += s.kwh; consKm += s.km; }
    if (s.charge.price_total != null) { cost += s.charge.price_total / 100; costKm += s.km; }
  }
  return {
    km, kwh, cost,
    kwhPer100km: consKm > 0 ? kwh / consKm * 100 : null,
    costPer100km: costKm > 0 ? cost / costKm * 100 : null,
  };
}

// { [key]: summarizeSegments(...) } with segments grouped by keyFn(segment)
export function summarizeSegmentsBy(segments, keyFn) {
  const groups = {};
  for (const s of segments) (groups[keyFn(s)] ||= []).push(s);
  return Object.fromEntries(Object.entries(groups).map(([k, segs]) => [k, summarizeSegments(segs)]));
}

// Average charging price in € per kWh, weighted by energy, over charges with a price; null if none
export function pricePerKwh(charges) {
  let cents = 0, kwh = 0;
  for (const c of charges) {
    if (c.price_total == null) continue;
    cents += c.price_total;
    kwh += c.kwh_charged;
  }
  return kwh > 0 ? cents / kwh : null;
}
