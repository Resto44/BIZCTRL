-- Shared classifications are readable by authorized branch users in the same organization.
-- No change to INSERT, UPDATE or DELETE permissions.
create policy expense_shared_category_branch_read on public.expense_categories for select to authenticated using (
  branch_id is null and exists (
    select 1 from public.erp_memberships m
    where m.user_id=(select auth.uid()) and m.status='approved'
      and m.restaurant_id=expense_categories.restaurant_id and m.branch_id is not null
      and public.erp_can_access_scope_text(m.restaurant_id::text,m.branch_id::text)
  )
);
