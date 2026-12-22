## Branch read deployment

The JSON file is a limited pre-change snapshot of authorization metadata. It has no tenant data and cannot restore business records. Compare live policies, helper hashes, column grants and function signatures before applying anything. Stop on drift.

1. Test in isolation using synthetic accounts. Review owner, manager, employee, driver, supplier, wallet and admin access. Run the branch metadata and sales closing rollback tests only in a disposable test database.
2. Install owner_restaurants.sql first. Verify that only approved owners can return their permitted restaurants. The web client uses its earlier membership query only when the RPC is missing.
3. Roll out the compatible client. Verify onboarding projections, protected login, manager and wallet access before continuing.
4. Apply branch_read_isolation.sql and legacy_branch_privileges.sql together in a transaction. Validate owner access, staff assignment and rejected reads before commit. Earlier clients requesting all restaurant columns require a reload. Schedule cutover to avoid interrupting active sessions.
5. Verify the production login and check for permission errors. Do not use the test accounts or write business records in production.

## Recovery

Before commit use ROLLBACK. If frontend issues occur before the column restrictions take effect, restore the previous deployment identified in the snapshot. Leave additive server functions in place while clients may still call them.

After the cutover, retain the two restrictions. Roll forward with a compatible web build. Reverting directly to an older wildcard reader would interrupt restaurant loading. Restoring unrestricted legacy reads would also restore the prior exposure and requires a separate security decision. The previous table-level grants and policies are recorded for controlled recovery.
