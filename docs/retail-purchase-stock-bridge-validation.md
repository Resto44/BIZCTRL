# Retail scanner release gates

The live database was inspected read-only. The current atomic invoice RPC changes the legacy inventory quantity, while the retail ledger trigger on inventory uses opening_stock. There is no linked purchase row inserted by that RPC. Do not infer an increase in Retail available stock from invoice success.

The candidate SQL in this folder is NOT a migration or a deployed change. Generate a migration from reviewed SQL in an isolated staging project first. No isolated Supabase development branch was available during this review.

Direct mode is a single supplier, base-unit, physically received, already-assigned-product flow. The user must explicitly confirm that goods were not received previously. The direct receipt is tied to the invoice and uses existing purchases-to-retail-ledger triggers. No separate GRN should be posted for the same goods. Existing legacy invoices must never be backfilled automatically. Tracked batches, expiry, serial, alternate package and weight workflows require their authoritative receipt integration; existing stock receipt flow remains separate.

Release gates:
- Verify stock increases exactly by scanned quantity for a successful direct invoice; the linked purchases entry, approved supplier invoice, payable and stock ledger are in one transaction.
- Verify draft and pending approval do not increase stock; approval posts once; duplicate invoice number and retries do not duplicate quantities.
- Check tenant, branch, supplier, active product, assignment, unit and tracked-product validation.
- Check cash register, payment, accounting, stock cost, sales availability and reports for double counting; verify historical and non-retail invoices remain unchanged.
- Verify invoice deletion/return/reversal constraints and independent GRN reconciliation before enabling direct mode.
- Verify physical iOS camera, USB/Bluetooth, touchscreen and PDF invoice printing after deployment.

Do not apply candidate SQL directly to production without isolated integration tests and an reviewed migration.
