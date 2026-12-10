import { isReportFixedCategory } from './expenseConfiguration';
export function shortcutCategories(categories, branchId, fixed) {
  if (!branchId || typeof fixed !== 'boolean') return [];
  return categories.filter(c=>c.id && c.is_active!==false && (!c.branch_id||c.branch_id===branchId) && isReportFixedCategory(c)===fixed);
}
export function independentExpensePayload({id,restaurantId,branch,category,fixed,date,amount,description,cashConfirmed,userId}) {
  const value=Number(amount);
  if (!id || !restaurantId || !branch?.id || !(branch.branch_key||branch.key) || !category?.id || category.restaurant_id!==restaurantId ||
      (category.branch_id && category.branch_id!==branch.id) || category.is_active===false || typeof fixed!=='boolean' ||
      isReportFixedCategory(category)!==fixed || !cashConfirmed || !userId || !/^\d{4}-\d{2}-\d{2}$/.test(date||'') ||
      !Number.isFinite(value) || value<=0 || Math.abs(value*100-Math.round(value*100))>1e-6) throw Error('Invalid independent cash expense');
  return {id,restaurant_id:restaurantId,branch_id:branch.id,branch_key:branch.branch_key||branch.key,
    category_id:category.id,expense_category_id:category.id,date,amount:Math.round(value*100)/100,
    description:String(description||'').trim(),created_by:userId};
}
export async function saveIndependentExpense(client,payload) {
  // INSERT only. Retrying the same primary key cannot fire a second successful cash posting.
  const columns='id,restaurant_id,branch_id,branch_key,category_id,expense_category_id,date,amount,description,created_by';
  const {data,error}=await client.from('expenses').insert(payload).select(columns).single();
  if(!error && data?.id===payload.id)return data;
  // On an uncertain result, verify the exact intended record rather than updating it.
  const found=await client.from('expenses').select(columns).eq('restaurant_id',payload.restaurant_id).eq('branch_id',payload.branch_id).eq('id',payload.id).maybeSingle();
  if(!found.error && found.data && Object.entries(payload).every(([key,value])=>key==='amount'?Number(found.data[key])===value:String(found.data[key]??'')===String(value??'')))return found.data;
  throw error || found.error || Error('Expense save could not be verified');
}
