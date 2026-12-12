function toMinorUnits(value) {
  const normalized = String(value).trim().replace(/^\./, '0.');
  const match = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(normalized);
  if (!match) return null;
  const units = Number(match[1] + (match[2] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(units)) return null;
  // Reject amounts that lose a minor unit when serialized as a decimal number.
  return Math.round((units / 100) * 100) === units ? units : null;
}

export function debtAmounts(totalInput, paidInput) {
  const total = toMinorUnits(totalInput);
  const paid = toMinorUnits(paidInput === '' || paidInput == null ? 0 : paidInput);
  if (total == null || total <= 0 || paid == null || paid > total) return null;

  return {
    total_amount: total / 100,
    paid_amount: paid / 100,
    remaining_amount: (total - paid) / 100,
    status: paid === total ? 'paid' : paid > 0 ? 'partial' : 'open',
  };
}
