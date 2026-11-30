import { describe, it, expect, vi } from 'vitest';
import { processPurchaseProductGroups } from '../src/lib/purchasePostingConcurrency.js';
import {readFileSync} from 'node:fs';
const line=(product_id, n)=>({product_id,n});
describe('Purchase posting latency',()=>{
  it('runs up to three distinct products at a time and keeps repeated lines ordered',async()=>{
    let active=0,max=0;const running=new Set(),completed=[];
    await processPurchaseProductGroups([line('a',1),line('b',2),line('a',3),line('c',4),line('d',5),line('',6)],async item=>{
      expect(running.has(item.product_id)).toBe(false);
      running.add(item.product_id);active++;max=Math.max(max,active);
      await Promise.resolve();
      active--;running.delete(item.product_id);completed.push(item.n);
    });
    expect(max).toBe(3);
    expect(completed.indexOf(1)).toBeLessThan(completed.indexOf(3));
    expect([...completed].sort((a,b)=>a-b)).toEqual([1,2,3,4,5]);
  });
  it('waits for already started groups on failure and never starts subsequent batches',async()=>{
    let release;const gate=new Promise(resolve=>{release=resolve;});
    let settled=false;const work=vi.fn(async item=>{if(item.product_id==='a')throw new Error('write failed');if(item.product_id==='b')await gate;});
    const promise=processPurchaseProductGroups([line('a',1),line('b',2),line('c',3),line('d',4)],work).then(()=>{settled=true;},error=>{settled=true;throw error;});
    const check=expect(promise).rejects.toThrow('write failed');
    await Promise.resolve();await Promise.resolve();
    expect(settled).toBe(false);
    release();await check;
    expect(work.mock.calls.map(([item])=>item.product_id)).toEqual(['a','b','c']);
  });
  it('keeps financial posting awaited and avoids a duplicate history refresh',()=>{
    const engine=readFileSync(new URL('../src/lib/procurementEngine.js',import.meta.url),'utf8');
    const page=readFileSync(new URL('../src/pages/Purchases.jsx',import.meta.url),'utf8');
    expect(engine).toContain('await processPurchaseProductGroups(inventoryLines');
    expect(engine).toContain('await createSupplierDebtRecord');
    expect(page).toContain('refetchInterval:showForm ? false : 12000');
    const success=page.slice(page.indexOf('const handleSuccess = () =>'),page.indexOf('return (',page.indexOf('const handleSuccess = () =>')));
    expect(success).not.toContain('invalidateQueries');
  });
});
