import { readAllPortalRows } from './portalReliability.js';

export function financialPortalRows(db, table, restaurantId, from, to) {
  if (!restaurantId) throw new Error('Organization required');
  return readAllPortalRows(() => {
    let query=db.from(table).select('*').eq('restaurant_id',restaurantId);
    if (from) query=query.gte('date',from);
    if (to) query=query.lte('date',to);
    return query.order('id',{ascending:true});
  });
}
