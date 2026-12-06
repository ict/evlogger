// Pure cost calculations. Units: all money values are integer cents (1/100 €), except
// *PerKm fields which are € per km (float). Distances are km. Dates are ISO strings.
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_MAP } from './components/icons.jsx';
import { yearOf } from './period.js';

const catKey = (c) => (EXPENSE_CATEGORY_MAP[c] ? c : 'other');
const forCar = (list, carId) => (list || []).filter((x) => x.car_id === carId);
// Entries with kind 'income' are money back (e.g. sold tires); missing kind = expense
export const isIncome = (e) => e.kind === 'income';
const costsOnly = (list) => list.filter((e) => !isIncome(e));

// cents; charges without price_total count as 0
export const sumCharging = (charges) => charges.reduce((s, c) => s + (c.price_total || 0), 0);
export const sumExpenses = (expenses) => costsOnly(expenses).reduce((s, e) => s + (e.amount || 0), 0);
export const sumIncome = (expenses) => expenses.filter(isIncome).reduce((s, e) => s + (e.amount || 0), 0);
// Costs minus money back (sold tires, refunds), cents
export const netExpenses = (expenses) => sumExpenses(expenses) - sumIncome(expenses);


// { categoryKey: cents } of costs only (income excluded) — unknown categories are folded into 'other'
export function expensesByCategory(expenses) {
  const out = {};
  costsOnly(expenses).forEach((e) => { const k = catKey(e.category); out[k] = (out[k] || 0) + (e.amount || 0); });
  return out;
}

// [{ key, label, amount }] net of income per category, sorted by amount desc, zero entries removed (cents)
export function categoryBreakdown(expenses) {
  const by = {};
  expenses.forEach((e) => { const k = catKey(e.category); by[k] = (by[k] || 0) + (isIncome(e) ? -1 : 1) * (e.amount || 0); });
  return Object.entries(by)
    .filter(([, amount]) => amount !== 0)
    .map(([key, amount]) => ({ key, get label() { return EXPENSE_CATEGORY_MAP[key].label; }, amount }))
    .sort((a, b) => b.amount - a.amount);
}

// Expenses of one car within { from_date, to_date } (ISO strings, either optional)
export function expensesInRange(expenses, carId, range = {}) {
  const from = range.from_date ? new Date(range.from_date) : null;
  const to = range.to_date ? new Date(range.to_date) : null;
  return forCar(expenses, carId).filter((e) => {
    const d = new Date(e.date);
    return (!from || d >= from) && (!to || d <= to);
  });
}

// { [year]: { charging, expenses, income, byCategory } } for one car (cents). Union of years.
// expenses/byCategory are costs only; income is kept separate.
export function yearlyCosts(charges, expenses, carId) {
  const out = {};
  const slot = (y) => (out[y] ||= { charging: 0, expenses: 0, income: 0, byCategory: {} });
  forCar(charges, carId).forEach((c) => { slot(yearOf(c.date)).charging += c.price_total || 0; });
  forCar(expenses, carId).forEach((e) => {
    const s = slot(yearOf(e.date));
    if (isIncome(e)) { s.income += e.amount || 0; return; }
    const k = catKey(e.category);
    s.expenses += e.amount || 0;
    s.byCategory[k] = (s.byCategory[k] || 0) + (e.amount || 0);
  });
  return out;
}

// Categories with any spend for this car, in the fixed category order
export function usedCategories(expenses, carId) {
  const by = expensesByCategory(forCar(expenses, carId));
  return EXPENSE_CATEGORIES.filter((c) => by[c.key] > 0);
}

// Whole calendar months owned (purchase_date -> sale_date or now); null without purchase_date
export function ownershipMonths(car, now = new Date()) {
  if (!car?.purchase_date) return null;
  const s = new Date(car.purchase_date + 'T00:00:00');
  const e = car.sale_date ? new Date(car.sale_date + 'T00:00:00') : now;
  const m = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth()) - (e.getDate() < s.getDate() ? 1 : 0);
  return Math.max(0, m);
}

export const DEFAULT_DEPRECIATION_RATE = 20;

// Estimated current value of an active car in cents: the manual estimate if set, otherwise
// purchase price × (1 − rate)^years owned (declining balance). null without a purchase price.
export function estimateValue(car, now = new Date()) {
  if (car?.purchase_price == null) return null;
  if (car.estimated_value != null) return { value: car.estimated_value, manual: true, rate: null };
  const rate = car.depreciation_rate ?? DEFAULT_DEPRECIATION_RATE;
  const years = car.purchase_date ? Math.max(0, (now - new Date(car.purchase_date + 'T00:00:00')) / (365.25 * 864e5)) : 0;
  return { value: Math.round(car.purchase_price * (1 - rate / 100) ** years), manual: false, rate };
}

// Lifetime total cost of ownership for one car. Money in cents, perKm in €/km.
export function computeTco(car, charges, expenses, now = new Date()) {
  const cs = forCar(charges, car.id);
  const es = forCar(expenses, car.id);
  const retired = !!car.retired;
  const charging = sumCharging(cs);
  const exp = sumExpenses(es);
  const income = sumIncome(es);
  const hasPurchase = car.purchase_price != null;
  // Depreciation: retired = purchase − sale; active = purchase − estimated current value
  const estimate = !retired ? estimateValue(car, now) : null;
  const capital = hasPurchase ? car.purchase_price - (retired ? (car.sale_price ?? 0) : estimate.value) : null;

  const maxCharge = cs.reduce((m, c) => Math.max(m, c.car_odometer || 0), 0);
  const endOdo = retired ? (car.sale_odometer || maxCharge) : Math.max(car.odometer || 0, maxCharge);
  const km = Math.max(0, endOdo - (car.purchase_odometer ?? 0));

  const running = charging + netExpenses(es);
  const months = ownershipMonths(car, now);
  return {
    retired, hasPurchase, charging, expenses: exp, income, byCategory: categoryBreakdown(es),
    capital, estimate, km, running,
    allIn: hasPurchase ? running + capital : null,
    runningPerKm: km > 0 ? running / 100 / km : null,
    allInPerKm: hasPurchase && km > 0 ? (running + capital) / 100 / km : null,
    months,
    depreciationPerYear: hasPurchase && months > 0 ? capital / (months / 12) : null,
  };
}
