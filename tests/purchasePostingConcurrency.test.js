import { describe, it, expect } from 'vitest';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
describe('Atomic purchase posting performance and integrity',()=>{
  it('uses one RPC for create, draft updates and approval, with no client-side inventory fanout',()=>{
    const engine=read('src/lib/procurementEngine.js');
    expect(engine).toContain("supabase.rpc('erp_save_purchase_invoice_atomic'");
    expect(engine).toContain("return savePurchaseInvoiceAtomic({},invoiceId,'approve')");
    expect(engine).not.toContain('processApprovedInvoice(');
    expect(engine).not.toContain('updateInventoryOnPurchase(');
  });
  it('keeps canonical scope, product locks, owner approval and linked liability in the same invoker transaction',()=>{
    const sql=read('supabase/migrations/20261130074500_atomic_purchase_posting.sql');
    for(const guard of ['SECURITY INVOKER','auth.uid() IS NULL','PURCHASE_INVALID_BRANCH_SCOPE','PURCHASE_INVALID_SUPPLIER_SCOPE','PURCHASE_DUPLICATE_NUMBER','PURCHASE_FINALIZED_IMMUTABLE','PURCHASE_APPROVAL_REQUIRES_PENDING_OWNER','PURCHASE_ALREADY_HAS_LEDGER','ORDER BY p.id FOR UPDATE','PURCHASE_AMBIGUOUS_STOCK','INSERT INTO public.inventory(restaurant_id,branch_id','INSERT INTO public.debt_records(restaurant_id,branch_id','debt_record_id=debt_id','FROM PUBLIC,anon'])expect(sql).toContain(guard);
    expect(sql).not.toContain('SECURITY DEFINER');
    expect(sql).not.toContain('EXCEPTION WHEN');
    expect(sql.indexOf('INSERT INTO public.debt_records')).toBeLessThan(sql.indexOf("SET status='approved'"));
  });
  it('pauses background receipt polling and avoids a duplicate history refresh',()=>{
    const page=read('src/pages/Purchases.jsx');
    expect(page).toContain('refetchInterval:showForm ? false : 12000');
    const success=page.slice(page.indexOf('const handleSuccess = () =>'),page.indexOf('return (',page.indexOf('const handleSuccess = () =>')));
    expect(success).not.toContain('invalidateQueries');
  });
  it('routes payments on saved registered-supplier invoices through the existing atomic payment RPC',()=>{
    expect(read('src/components/purchases/PurchaseInvoiceForm.jsx')).toContain('saved.supplier_id ? postSupplierPayment : addInvoicePayment');
  });
});
