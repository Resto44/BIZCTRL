import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261201113000_platform_cleanup_center.sql','utf8');
const ui=readFileSync('src/components/platform-owner/CleanupOrganizationInventory.jsx','utf8');
const old=readFileSync('src/components/platform-owner/PlatformDatabaseCleanup.jsx','utf8');
describe('Platform cleanup center',()=>{
 it('uses bounded cursor scan and canonical preflight without changing records',()=>{
  for(const marker of ['public.platform_owner_assert()','ORDER BY r.id LIMIT 20','r.id>p_after','public.platform_owner_organization_deletion_check(v_row.id)','next_cursor','FROM PUBLIC,anon','SECURITY INVOKER'])expect(sql).toContain(marker);
  expect(sql).not.toMatch(/DELETE FROM|UPDATE public\.|INSERT INTO|TRUNCATE/i);
 });
 it('shows only audited cleanup metadata and never exposes credentials or report payloads',()=>{
  expect(sql).toContain("WHERE action IN ('database_cleanup','organization_deleted')");
  expect(sql).toContain("details->>'deleted_total'");
  expect(sql).not.toContain('token_hash');
  expect(sql).not.toContain('delivery_receipts');
 });
 it('reports partial scans, separates protected and eligible, and reuses individually confirmed deletion',()=>{
  for(const marker of ['page<5','items.size!==total','snapshot.partial','x.found&&x.eligible','OrganizationDeleteDialog','key={target.id}','setSnapshot(null)','onClick={()=>scan.mutate()}'])expect(ui).toContain(marker);
  expect(ui).not.toContain('platformOwnerApi.deleteOrganization(');
  expect(old).toContain('<CleanupOrganizationInventory lang={lang}/>');
  expect(old).toContain('disabled={scan.isPending||cleanup.isPending}');
  expect(old).toContain("['platform-owner','cleanup-history']");
 });
});
