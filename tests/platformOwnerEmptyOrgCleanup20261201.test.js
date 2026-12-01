import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261201073000_platform_empty_org_cleanup.sql','utf8');
const ui=readFileSync('src/components/platform-owner/OrganizationDeleteDialog.jsx','utf8');
describe('empty organization onboarding cleanup',()=>{
 it('allows only unused report settings and undelivered branch assignment creation events',()=>{
  for(const s of ['e.last_accepted_at IS NOT NULL','e.last_report_date IS NOT NULL','public.organization_report_email_audit','public.report_email_deliveries',"e.entity IS DISTINCT FROM 'branch_assignments'","e.action IS DISTINCT FROM 'insert'",'public.owner_push_deliveries'])expect(sql).toContain(s);
 });
 it('preserves users and checks profile tenant conflicts and shared memberships and platform owners',()=>{
  for(const s of ['public.profiles_shared_or_conflicting_scope','m.restaurant_id IS DISTINCT FROM p_restaurant_id','public.branch_assignments a WHERE a.user_id=p.id','public.platform_owner_accounts a WHERE a.user_id=p.id','UPDATE public.profiles p SET restaurant_id=NULL,organization_id=NULL,branch_id=NULL,branch=NULL,tenant_id=NULL',"set_config('app.platform_owner_user_mutation','enabled',true)"])expect(sql).toContain(s);
  expect(sql).not.toContain('DELETE FROM public.profiles');
  expect(sql).not.toContain('DELETE FROM auth.users');
  expect(ui).toContain('Exclusively scoped profiles are detached, not deleted.');
 });
 it('retains platform owner MFA, exact confirmation and protected record recheck',()=>{
  expect(sql.match(/PERFORM public.platform_owner_assert\(\);/g)).toHaveLength(2);
  for(const s of ["'ACTIVE','PAST_DUE','PENDING_PAYMENT'","p_confirm_phrase,'')<>'DELETE ORGANIZATION'",'IF p_confirm_name IS DISTINCT FROM v_org.name THEN','FOR UPDATE','v_check:=public.platform_owner_organization_deletion_check(p_restaurant_id);',"RETURN jsonb_build_object('deleted',false,'reason','has_protected_records'","public.platform_owner_log('organization_deleted'","FROM PUBLIC,anon"])expect(sql).toContain(s);
  expect(sql.indexOf("v_check:=public.platform_owner_organization_deletion_check")).toBeLessThan(sql.indexOf("UPDATE public.profiles p SET"));
 });
});
