import { expect, it } from 'vitest';
import { portalAllowsPath } from '../src/lib/portalNavigation.js';

const groups = [
  { commerceOnly: true, items: [{ path: '/retail/cashier' }] },
  { restaurantOnly: true, items: [{ path: '/restaurant/pos' }] },
];

it('excludes incompatible saved POS shortcuts while retaining shared pages', () => {
  const food = { business_type: 'restaurant', business_mode: 'retail' };
  const shop = { business_mode: 'supermarket' };
  expect(portalAllowsPath(groups, food, '/retail/cashier')).toBe(false);
  expect(portalAllowsPath(groups, food, '/Retail/Cashier/?a=1')).toBe(false);
  expect(portalAllowsPath(groups, shop, '/restaurant/pos')).toBe(false);
  expect(portalAllowsPath(groups, shop, '/retail/cashier')).toBe(true);
  expect(portalAllowsPath(groups, food, '/restaurant/pos')).toBe(true);
  expect(portalAllowsPath(groups, null, '/sales')).toBe(true);
});
