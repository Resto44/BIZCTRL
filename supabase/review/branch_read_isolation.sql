-- Apply only after reviewing all branch consumers and the legacy restaurants.branches field.
-- Adds a restrictive AND predicate to existing permissive SELECT policies.
-- Neither owner nor staff can gain access through this policy.
CREATE POLICY erp_branch_read_isolation ON public.branches
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    public.erp_is_approved_owner(restaurant_id)
    OR public.erp_can_access_scope(restaurant_id, id)
  );

-- Reversal for a staging rehearsal inside a transaction is ROLLBACK.
-- A production rollback would restore the original permissive read scope.
-- Keep this policy in place on frontend rollback. Review before any removal.
