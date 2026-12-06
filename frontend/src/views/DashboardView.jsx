import { useEffect, useMemo, useState } from 'react';
import Spinner from '../components/Spinner.jsx';
import TimeframeBar from '../components/TimeframeBar.jsx';
import LineChart from '../components/charts/LineChart.jsx';
import BarChart from '../components/charts/BarChart.jsx';
import { CategoryChip } from '../components/icons.jsx';
import { getTimeframeRange, fmtInt, fmtMoney, fmtMoney0, fmtPerKm, fmtPer100km, fmtMonths, fmtDay } from '../format.js';
import { computeTco, expensesInRange, sumCharging, netExpenses, categoryBreakdown, isIncome } from '../costs.js';
import { t, tn } from '../i18n.js';
import { consumptionSegments, summarizeSegments, summarizeSegmentsBy, pricePerKwh } from '../consumption.js';
import { monthKey } from '../period.js';

import { SERIES, CPO_PALETTE } from '../components/charts/colors.js';

function ChartCard({ title, unit, empty, children }) {
  return (
    <div className="chart-card">
      <div className="chart-card-header"><div className="chart-card-title">{title} <span className="chart-card-unit">{unit}</span></div></div>
      <div className="chart-canvas-wrap">
        {empty
          ? <div className="empty-state" style={{ padding: 30 }}><div style={{ fontSize: 12, color: 'var(--text-light)' }}>{empty}</div></div>
          : children}
      </div>
    </div>
  );
}

// Share of AC and DC energy in %
function acDcShare(acKwh, dcKwh) {
  const total = acKwh + dcKwh;
  return total > 0 ? { ac: acKwh / total * 100, dc: dcKwh / total * 100 } : { ac: 0, dc: 0 };
}

function TcoCard({ tco, car, incomplete }) {
  const { retired, hasPurchase, charging, expenses, income, byCategory, capital, estimate, km, running, allIn, runningPerKm, allInPerKm, months, depreciationPerYear } = tco;
  const perKm = (v) => (v == null ? '—' : fmtPer100km(v));
  const sub = (v) => (v == null ? '' : `${fmtPerKm(v)} €/km`);
  const rows = [
    ...(hasPurchase ? [[retired ? t('Depreciation (purchase − sale)') : t('Depreciation (estimated)'), capital]] : []),
    [t('Charging'), charging],
    [t('Expenses'), expenses - income],
  ];
  const total = hasPurchase ? allIn : running;
  return (
    <>
      <div className="stat-sub" style={{ marginTop: 0, marginBottom: 14 }}>
        {car.purchase_date ? `${t('Owned {time}', { time: fmtMonths(months) })}${retired ? ` ${t('(sold)')}` : ''} · ` : ''}{km > 0 ? t('{km} km driven', { km: fmtInt(km) }) : t('no distance recorded')}
      </div>
      <div className="tco-grid">
        <div>
          <div className="tco-label">{t('Running cost')} <span>{t('charging + expenses')}</span></div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{perKm(runningPerKm)}<span className="stat-unit">€ / 100 km</span></div>
          <div className="stat-sub">{sub(runningPerKm)}</div>
        </div>
        <div>
          <div className="tco-label">{t('All-in cost')} <span>{retired ? t('final') : t('estimated')}</span></div>
          {hasPurchase ? (
            <>
              <div className="stat-value">{perKm(allInPerKm)}<span className="stat-unit">€ / 100 km</span></div>
              <div className="stat-sub">{sub(allInPerKm)}{depreciationPerYear != null ? ` · ${t('{amount} € depreciation / year', { amount: fmtMoney0(depreciationPerYear) })}` : ''}</div>
            </>
          ) : (
            <div className="stat-sub" style={{ marginTop: 0 }}>{t('Add purchase price in car settings for all-in cost')}</div>
          )}
        </div>
        <div>
          {rows.map(([label, v]) => (
            <div key={label} className="tco-row"><span>{label}</span><span>{fmtMoney(v)} €</span></div>
          ))}
          <div className="tco-row tco-total"><span>{t('Total')}</span><span>{fmtMoney(total)} €</span></div>
          {estimate && (
            <div className="stat-sub" style={{ fontSize: 11.5 }}>
              {t('Purchase {price} € · est. value {value} €', { price: fmtMoney0(car.purchase_price), value: fmtMoney0(estimate.value) })} ({estimate.manual ? t('manual estimate') : t('−{rate} % / year', { rate: estimate.rate })})
            </div>
          )}
        </div>
      </div>
      {byCategory.length > 0 && (
        <div className="cost-cats" style={{ marginTop: 14 }}>
          {byCategory.map((c) => (
            <span key={c.key} className="cost-cat" title={c.label}><CategoryChip category={c.key} size={20} />{c.label} {fmtMoney0(c.amount)} €</span>
          ))}
        </div>
      )}
      {incomplete && <div className="stat-sub" style={{ marginTop: 12, fontSize: 11.5 }}>{t('Only the latest 500 charges/expenses are loaded — lifetime figures may be incomplete.')}</div>}
    </>
  );
}

export default function DashboardView({ api, selectedCarId, cars, charges = [], chargesLoading, expenses = [], tf, setTf, fromDate, setFromDate, toDate, setToDate }) {
  const [tfCharges, setTfCharges] = useState([]);
  const [tfLoading, setTfLoading] = useState(false);

  // One range per timeframe selection, shared by the charge fetch, the expense filter and the retirement check
  const range = useMemo(() => getTimeframeRange(tf, fromDate, toDate), [tf, fromDate, toDate]);

  useEffect(() => {
    if (!api || !selectedCarId) return;
    setTfLoading(true);
    api.getCharges({ ...range, car_id: selectedCarId })
      .then((list) => setTfCharges(list || []))
      .catch(() => {})
      .finally(() => setTfLoading(false));
  }, [api, range, selectedCarId]);

  const car = cars.find((c) => c.id === selectedCarId);

  // Expenses within the selected range (client-side, from App-level expenses)
  const rangeExpenses = useMemo(
    () => expensesInRange(expenses, selectedCarId, range),
    [expenses, selectedCarId, range],
  );
  const otherCosts = useMemo(() => ({
    total: netExpenses(rangeExpenses),
    count: rangeExpenses.filter((e) => !isIncome(e)).length,
    byCategory: categoryBreakdown(rangeExpenses),
  }), [rangeExpenses]);
  const tco = useMemo(() => (car ? computeTco(car, charges, expenses) : null), [car, charges, expenses]);
  // Segments between consecutive charges in the range; distance, consumption and cost per km all come from these
  const segments = useMemo(() => consumptionSegments(tfCharges, car?.battery_capacity), [tfCharges, car?.battery_capacity]);
  const stats = useMemo(() => {
    const c = tfCharges;
    const seg = summarizeSegments(segments);
    const kwhOf = (list) => list.reduce((s, x) => s + x.kwh_charged, 0) / 100;
    return {
      totalKwh: kwhOf(c),
      maxOdo: c.reduce((m, x) => Math.max(m, x.car_odometer || 0), 0),
      totalDist: seg.km,
      avgCons: seg.kwhPer100km ?? 0,
      acKwh: kwhOf(c.filter((x) => x.charge_type === 'AC')),
      dcKwh: kwhOf(c.filter((x) => x.charge_type === 'DC')),
      totalCost: sumCharging(c) / 100,
      avgPpkwh: pricePerKwh(c) ?? 0,
      costPer100km: seg.costPer100km ?? 0,
      count: c.length,
    };
  }, [tfCharges, segments]);

  const chartData = useMemo(() => {
    const byMonth = {};
    tfCharges.forEach((c) => { (byMonth[monthKey(c.date)] ||= []).push(c); });
    const months = Object.keys(byMonth).sort();
    const labels = months.map((m) => { const [y, mo] = m.split('-'); return `${mo}/${y.slice(2)}`; });

    // Same segments as the stats: SoC-corrected consumption, distance attributed to the month of the charge ending it
    const segByMonth = summarizeSegmentsBy(segments, (s) => monthKey(s.charge.date));
    const rawCons = months.map((m) => {
      const v = segByMonth[m]?.kwhPer100km;
      return v != null ? parseFloat(v.toFixed(2)) : null;
    });
    const consData = rawCons.map((v, i) => {
      const neighbours = [rawCons[i - 1], v, rawCons[i + 1]].filter((x) => x != null);
      if (!neighbours.length) return null;
      return parseFloat((neighbours.reduce((s, x) => s + x, 0) / neighbours.length).toFixed(2));
    });

    const kmData = months.map((m) => segByMonth[m]?.km ?? 0);

    // Weighted by energy, like the "avg €/kWh" stat
    const priceData = months.map((m) => {
      const v = pricePerKwh(byMonth[m]);
      return v != null ? parseFloat(v.toFixed(3)) : null;
    });

    const byCpo = {};
    tfCharges.forEach((c) => {
      const n = c.cpo_name || c.cpo_id;
      byCpo[n] = (byCpo[n] || 0) + c.kwh_charged / 100;
    });
    const cpoEntries = Object.entries(byCpo).sort((a, b) => b[1] - a[1]).slice(0, 10);

    return {
      labels, consData, kmData, priceData,
      cpoLabels: cpoEntries.map((e) => e[0]),
      cpoValues: cpoEntries.map((e) => parseFloat(e[1].toFixed(1))),
    };
  }, [tfCharges, segments]);

  const share = acDcShare(stats.acKwh, stats.dcKwh);

  // Retired car whose selected range lies entirely after the sale: nothing to show
  const afterRetirement = !!(car?.retired && car.sale_date && range.from_date && range.from_date.slice(0, 10) > car.sale_date);

  if (!selectedCarId) return (
    <div className="empty-state"><div className="empty-state-icon">🚗</div><div className="empty-state-text">{t('No car selected. Add a car to get started.')}</div></div>
  );

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="section-title">{car ? `${car.name}` : t('Dashboard')}</div>
          {car?.make && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>{car.make} {car.model} · {t('{kwh} kWh battery', { kwh: car.battery_capacity })}</div>}
        </div>
        <TimeframeBar value={tf} onChange={setTf} fromDate={fromDate} toDate={toDate} onFrom={setFromDate} onTo={setToDate} />
      </div>

      {car?.retired && tco && (
        <div className="retired-banner">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
          <span>
            <strong>{t('Retired on {date}', { date: fmtDay(car.sale_date) })}</strong>
            {tco.months != null && <> · {t('owned {time}', { time: fmtMonths(tco.months) })}</>}
            {' · '}{fmtInt(tco.km)} km
            {car.sale_price > 0 && <> · {t('sold for {amount} €', { amount: fmtMoney(car.sale_price) })}</>}
            {afterRetirement && <><br />{t("Showing range after retirement — select 'All' to see history.")}</>}
          </span>
        </div>
      )}

      {tfLoading ? <Spinner /> : (
        <>
          <div className="stats-grid stats-grid-5">
            <div className="stat-card">
              <div className="stat-label">{t('Avg. Consumption')}</div>
              <div className="stat-value" style={{ color: 'var(--accent)' }}>{stats.avgCons > 0 ? stats.avgCons.toFixed(1) : '—'}<span className="stat-unit">kWh/100km</span></div>
              <div className="stat-sub">{tn(stats.count, '{n} session in period', '{n} sessions in period')}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">{t('Distance recorded')}</div>
              <div className="stat-value">{stats.totalDist > 0 ? fmtInt(stats.totalDist) : '—'}<span className="stat-unit">km</span></div>
              <div className="stat-sub">{t('Odometer')}: {stats.maxOdo > 0 ? fmtInt(stats.maxOdo) + ' km' : '—'}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">{t('Total charged')}</div>
              <div className="stat-value">{stats.totalKwh.toFixed(1)}<span className="stat-unit">kWh</span></div>
              <div style={{ marginTop: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}>
                  <span style={{ color: 'var(--badge-ac-fg)', fontWeight: 600 }}>AC {share.ac.toFixed(0)}%</span>
                  <span style={{ color: 'var(--badge-dc-fg)', fontWeight: 600 }}>DC {share.dc.toFixed(0)}%</span>
                </div>
                <div style={{ height: 5, borderRadius: 3, overflow: 'hidden', background: 'var(--bg)', display: 'flex' }}>
                  <div style={{ background: 'var(--ac)', height: '100%', width: `${share.ac}%` }}></div>
                  <div style={{ background: 'var(--dc)', height: '100%', flex: 1 }}></div>
                </div>
                <div style={{ display: 'flex', fontSize: 11, color: 'var(--text-muted)', justifyContent: 'space-between', marginTop: 4 }}>
                  <span>{stats.acKwh.toFixed(1)} kWh</span>
                  <span>{stats.dcKwh.toFixed(1)} kWh</span>
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">{t('Total cost')}</div>
              <div className="stat-value">{stats.totalCost.toFixed(2)}<span className="stat-unit">€</span></div>
              <div className="stat-sub">{t('avg')} {stats.avgPpkwh > 0 ? stats.avgPpkwh.toFixed(3) + ' €/kWh' : '—'}</div>
              {stats.costPer100km > 0 && <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--accent)', fontWeight: 600 }}>{stats.costPer100km.toFixed(2)} €/100km</div>}
            </div>
            <div className="stat-card">
              <div className="stat-label">{t('Expenses')}</div>
              <div className="stat-value">{fmtMoney(otherCosts.total)}<span className="stat-unit">€</span></div>
              <div className="stat-sub">{tn(otherCosts.count, '{n} expense in period', '{n} expenses in period')}</div>
              {otherCosts.byCategory.length > 0 && (
                <div className="cost-cats">
                  {otherCosts.byCategory.map((c) => (
                    <span key={c.key} className="cost-cat" title={c.label}><CategoryChip category={c.key} size={18} />{fmtMoney0(c.amount)}</span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="charts-grid">
            <ChartCard title={t('Consumption')} unit="kWh/100 km" empty={!chartData.labels.length && t('Not enough odometer data')}>
              <LineChart labels={chartData.labels} values={chartData.consData.map((v) => v ?? 0)} unit="kWh/100km" seasonal={true} />
            </ChartCard>
            <ChartCard title={t('kWh per CPO')} unit="kWh" empty={!chartData.cpoLabels.length && t('No data')}>
              <BarChart labels={chartData.cpoLabels} values={chartData.cpoValues} unit="kWh" horizontal={true} colors={CPO_PALETTE.slice(0, chartData.cpoLabels.length)} />
            </ChartCard>
            <ChartCard title={t('Price per kWh')} unit="€/kWh" empty={!chartData.labels.length && t('No price data')}>
              <LineChart labels={chartData.labels} values={chartData.priceData.map((v) => v ?? 0)} unit="€/kWh" color={SERIES.price} yMin={0} />
            </ChartCard>
            <ChartCard title={t('km driven')} unit={t('per month')} empty={!chartData.labels.length && t('No odometer data')}>
              <BarChart labels={chartData.labels} values={chartData.kmData} unit="km" color={SERIES.distance} />
            </ChartCard>
          </div>

          <div className="stat-card" style={{ marginTop: 20 }}>
            <div className="stat-label">{t('Total cost of ownership')}</div>
            {tco && <TcoCard tco={tco} car={car} incomplete={charges.length >= 500 || expenses.length >= 500} />}
          </div>
        </>
      )}
    </div>
  );
}
