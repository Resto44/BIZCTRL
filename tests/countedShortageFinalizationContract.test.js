import {describe,it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL(p,import.meta.url),'utf8');
describe('selected counted shortage finalization contract',()=>{
 it('keeps shortage settlement separate from the existing incoming drawer funding',async()=>{
  const s=await read('../src/components/sales/UnifiedSalesClosing.jsx');
  expect(s).toContain("cashDifference < 0");
  expect(s).toContain('countedShortageContent={countedShortageRequired');
  expect(s).toContain('counted_shortage_funding:selectedShortage');
  expect(s).toContain('if (confirmed && !countedShortageReady)');
  expect(s).toContain("wallet_funding: requestedClosingState === 'finalized' ? activeFundingPlan : null");
 });
 it('requires the dedicated server route and freezes retries',async()=>{
  const s=await read('../src/lib/closing/ClosingRepository.js');
  expect(s).toContain("normalizedPayload.counted_shortage_funding ? 'erp_finalize_sales_closing_with_selected_shortage'");
  expect(s).toContain('normalizedPayload.wallet_funding || normalizedPayload.counted_shortage_funding');
 });
 it('does not let the selected and legacy settlement paths both debit',async()=>{
  const s=await read('../scripts/sql/candidate-wire-selected-shortage-finalization.sql');
  expect(s).toContain("IF jsonb_typeof(p_payload->'counted_shortage_funding')='object' THEN");
  expect(s).toContain('ELSE\n      PERFORM public.erp_apply_sales_closing_wallet_settlement');
  expect(s).toContain('SHORTAGE_ATOMIC_SETTLEMENT_NOT_CONFIRMED');
  expect(s).toContain('request_id=p_request_id');
  expect(s).toContain("l.action = 'selected_counted_shortage_settled'");
  expect(s).toContain('v_actual IS DISTINCT FROM v_existing.actual_cash');
  expect(s).toContain('SHORTAGE_SELECTED_SETTLEMENT_REVIEW_REQUIRED');
  expect(s).toContain("ELSIF v_requested_state = 'finalized' AND COALESCE(v_difference, 0) <> 0 THEN");
 });
});
