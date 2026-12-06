// Calendar periods in local time, so a charge just after midnight on 1 January lands in the same
// year and month in every view.
export const yearOf = (d) => new Date(d).getFullYear();
export const monthKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
};

// 'YYYY-MM-DD' of a local calendar day (what <input type="date"> and the API's date-only fields use)
export const ymd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
