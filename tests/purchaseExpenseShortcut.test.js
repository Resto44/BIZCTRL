import {describe,it,expect,vi} from 'vitest';
import {shortcutCategories,independentExpensePayload,saveIndependentExpense} from '../src/lib/purchaseExpenseShortcut';
const cat={id:'c',restaurant_id:'r',branch_id:'b',is_fixed:true};
const input={id:'expense-1',restaurantId:'r',branch:{id:'b',branch_key:'main'},category:cat,fixed:true,date:'2026-12-10',amount:'125.50',description:'Rent',cashConfirmed:true,userId:'u'};
describe('independent purchase expense shortcut',()=>{
 it('uses actual expense fields and no invoice financial fields',()=>{
  const p=independentExpensePayload(input);
  expect(p).toEqual({id:'expense-1',restaurant_id:'r',branch_id:'b',branch_key:'main',category_id:'c',expense_category_id:'c',date:'2026-12-10',amount:125.5,description:'Rent',created_by:'u'});
 });
 it('rejects cross-branch or cross-tenant category, invalid money and unconfirmed payment',()=>{
  for(const bad of [{category:{...cat,branch_id:'other'}},{category:{...cat,restaurant_id:'other'}},{cashConfirmed:false},{fixed:false},{amount:0},{amount:'1.001'},{amount:'NaN'}])expect(()=>independentExpensePayload({...input,...bad})).toThrow();
 });
 it('shows only active matching type and branch categories',()=>{
  expect(shortcutCategories([cat,{...cat,id:'v',is_fixed:false},{...cat,id:'s',branch_id:null},{...cat,id:'x',branch_id:'other'},{...cat,id:'i',is_active:false}],'b',true).map(c=>c.id)).toEqual(['c','s']);
 });
 it('reconciles a repeated request with its existing primary key without updating or inserting into invoice tables',async()=>{
  const p=independentExpensePayload(input);
  const insert=vi.fn(()=>({select:()=>({single:async()=>({error:{code:'23505'}})})}));
  const chain={eq:()=>chain,maybeSingle:async()=>({data:{...p,amount:'125.50'}})};
  const client={from:vi.fn(()=>({insert,select:()=>chain}))};
  expect((await saveIndependentExpense(client,p)).id).toBe(p.id);
  expect(insert).toHaveBeenCalledTimes(1);
  expect(client.from.mock.calls).toEqual([['expenses'],['expenses']]);
 });
 it('does not treat a different record as a successful retry',async()=>{
  const p=independentExpensePayload(input);
  const chain={eq:()=>chain,maybeSingle:async()=>({data:{...p,amount:999}})};
  const client={from:()=>({insert:()=>({select:()=>({single:async()=>({error:Error('duplicate')})})}),select:()=>chain})};
  await expect(saveIndependentExpense(client,p)).rejects.toThrow('duplicate');
 });
});
