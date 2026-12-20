const cents = value => value == null || value === '' || !Number.isFinite(Number(value))
  ? null : Math.round(Number(value) * 100);

export const postedClosings = rows => rows.filter(row =>
  row?.closing_state === 'finalized' || row?.closing_state === 'locked');

export function postedDrawerSummary(rows) {
  let actual = 0, expected = 0, shortage = 0, overage = 0;
  let hasCounts = rows.length > 0, hasExpected = hasCounts;
  for (const row of rows) {
    const counted = cents(row.actual_cash ?? row.actual_cash_count ?? row.closing_cash);
    const target = cents(row.expected_cash);
    if (counted === null) hasCounts = false;
    if (target === null) hasExpected = false;
    actual += counted ?? 0;
    expected += target ?? 0;
    if (counted === null || target === null) continue;
    shortage += Math.max(0, target - counted);
    overage += Math.max(0, counted - target);
  }
  const complete = hasCounts && hasExpected;
  return {
    actualCash: hasCounts ? actual / 100 : null,
    expectedCash: hasExpected ? expected / 100 : null,
    cashDiff: complete ? (actual - expected) / 100 : null,
    cashShortage: complete ? shortage / 100 : null,
    cashOverage: complete ? overage / 100 : null,
    reconcStatus: !complete || (shortage && overage) ? null
      : shortage ? 'Shortage' : overage ? 'Overage' : 'Balanced',
  };
}

export function latestPostedCount(rows) {
  const timestamp = row => Date.parse(row.session_closed_at || row.finalized_at || row.created_date || row.date) || 0;
  const latest = postedClosings(rows).reduce((last, row) =>
    !last || timestamp(row) > timestamp(last) ? row : last, null);
  return latest ? postedDrawerSummary([latest]).actualCash : null;
}
