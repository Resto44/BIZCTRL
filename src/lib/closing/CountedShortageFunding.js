// Preview only. Counted shortage is not pre-finalization incoming cash funding.
// Never use these choices as authority to debit an account or mark a shortage paid.
const cents = value => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= 1e9 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-5
    ? Math.round(n * 100) : null;
};
const verifiedBalance = (account, currency) => account?.verified === true && account?.id && account.currency === currency
  ? cents(account.availableBalance) : null;

export function buildCountedShortageFundingChoices({
  expectedCash, actualCash, cashContextReady = false, currency, role,
  restaurantWallet, ownerWallet, ownerWallets = [],
} = {}) {
  const expected = cents(expectedCash);
  const actual = cents(actualCash);
  const valid = cashContextReady === true && Boolean(currency) && expected !== null && expected >= 0 && actual !== null && actual >= 0;
  const shortage = valid ? Math.max(expected - actual, 0) : null;
  const branchBalance = verifiedBalance(restaurantWallet, currency);
  const ownerBalance = verifiedBalance(ownerWallet, currency);
  const ownerWalletsVerifiedZero = Array.isArray(ownerWallets) && ownerWallets.length > 0 &&
    ownerWallets.every(account => verifiedBalance(account, currency) === 0);
  const authorized = role === 'owner';
  const eligible = authorized && shortage !== null && shortage > 0;
  return {
    shortage: shortage === null ? null : shortage / 100,
    currency,
    choices: [
      { source: 'restaurant', accountId: branchBalance === null ? null : restaurantWallet.id,
        availableBalance: branchBalance === null ? null : branchBalance / 100,
        enabled: eligible && branchBalance !== null && branchBalance >= shortage },
      { source: 'treasury', accountId: ownerBalance === null ? null : ownerWallet.id,
        availableBalance: ownerBalance === null ? null : ownerBalance / 100,
        enabled: eligible && ownerBalance !== null && ownerBalance >= shortage },
      { source: 'owner', accountId: null, availableBalance: null,
        enabled: eligible && ownerBalance === 0 && ownerWalletsVerifiedZero,
        requiresActualReceipt: true },
    ],
  };
}
