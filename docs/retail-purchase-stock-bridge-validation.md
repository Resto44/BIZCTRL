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


## Production release record — 2026-12-02 (Saudi time)

Migration `20261201212227_retail_purchase_invoice_stock_bridge` was applied successfully to production after isolated database testing. The migration file records the exact tested SQL; its original candidate comments are retained for provenance.

Isolated free project BizCTRL-ERP-Test: targeted schema reconstructed from live definitions, not a full production clone (54 relevant tables including private cashier tables; unrelated services and some foreign keys outside the subset omitted). No customer records copied. Synthetic fixtures rolled back.

Executed tests: initial purchase/payable/payment and isolation suite PASS; advanced costing suite initially identified incorrect discount allocation, corrected and PASS (discounts, freight, opening stock preservation, immutable finalized documents); cashier integration PASS (purchase +10, scan/reserve 3, checkout 7, retry unchanged, refund 10, supplier debt unchanged). See retail-purchase-invoice-to-pos.staging.sql. Production readback: mode column exists; authenticated role can read and execute invoice RPC; anonymous execution denied; both protection triggers enabled; no direct invoice rows posted at activation. Security advisor returned four existing/general notices, none identified the changed functions or stock objects.

Release scope: opt-in direct receipt, one supplier, assigned active purchasable master product, base units, default warehouse, goods physically received and not previously received. Explicit currency required (ISO code or recognized SAR symbol); ambiguous legacy dollar symbol rejected. Cost excludes separately recorded recoverable input VAT. Tracked lots, expiry, serial, alternate packing, weight and separately received GRN workflows remain outside direct mode. Independent GRN reconciliation requires operator confirmation; no historical backfill. Live authenticated browser/hardware/printing tests, every financial report, FX and nonrecoverable VAT policies were not validated. No production purchase was created for testing.
