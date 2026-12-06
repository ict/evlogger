// Parses a non-negative decimal "123.45" / "123,45"; returns null if invalid
export function parseDecimal(s) {
  const v = String(s ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(v)) return null;
  return parseFloat(v);
}
// Parses a decimal into integer 1/100 units (cents, 1/100 kWh); returns null if invalid
export function parseMoney(s) {
  const v = parseDecimal(s);
  return v == null ? null : Math.round(v * 100);
}
