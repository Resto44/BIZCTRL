import { isCommercePOSPortal, isRestaurantPOSPortal } from './productImportAccess.js';

// Use the same portal flags as the sidebar, even for old localStorage entries.
export function portalAllowsPath(groups, organization, path) {
  if (typeof path !== 'string') return false;
  const key = path.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
  return groups.every(group => {
    if (!group.commerceOnly && !group.restaurantOnly) return true;
    if (!group.items.some(item => item.path === key)) return true;
    return group.commerceOnly ? isCommercePOSPortal(organization) : isRestaurantPOSPortal(organization);
  });
}
