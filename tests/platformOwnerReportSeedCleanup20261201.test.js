import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261201100000_platform_empty_org_report_seed_cleanup.sql','utf8');
const ui=readFileSync('src/components/platform-owner/OrganizationDeleteDialog.jsx','utf8');
describe('platform empty organization report and seed cleanup',()=>{
 it('archives terminal accepted report receipts but protects active and payload-bearing reports',()=>{
  for(const guard of ["d.state IS DISTINCT FROM 'accepted'","d.payload IS NOT NULL","d.provider_id IS NULL","public.organization_report_email_audit","organization_report_history_archived","delivery_receipts","to_jsonb(d)-ARRAY['payload','lease','last_error']"])expect(sql).toContain(guard);
  expect(sql.indexOf("organization_report_history_archived")).toBeLessThan(sql.indexOf("DELETE FROM public.restaurants WHERE id=p_restaurant_id;"));
 });
 it('permits only system setup and protects direct account deletion, opening balance and transactions',()=>{
  for(const guard of ['x.is_system IS NOT TRUE','x.opening_balance IS DISTINCT FROM 0','OLD.opening_balance IS DISTINCT FROM 0','WHERE r.id=OLD.restaurant_id',"current_setting('app.platform_owner_empty_org_delete',true) IS DISTINCT FROM OLD.restaurant_id::text",'wt.account_id = OLD.id','DELETE FROM public.sales_sources WHERE restaurant_id=p_restaurant_id::text AND is_system IS TRUE;'])expect(sql).toContain(guard);
 });
 it('retains guarded financial preflight and shared login preservation',()=>{
  for(const guard of ['public.platform_owner_assert()','active_or_provider_subscription','public.profiles_shared_or_conflicting_scope','v_check:=public.platform_owner_organization_deletion_check(p_restaurant_id);','has_protected_records','FROM PUBLIC,anon'])expect(sql).toContain(guard);
  expect(sql).not.toContain('DELETE FROM auth.users');
  expect(sql).not.toContain('DELETE FROM public.profiles');
  expect(ui).toContain('Accepted report delivery receipts are archived in the platform audit.');
 });
});
