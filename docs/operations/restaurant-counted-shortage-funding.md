# Restaurant counted-shortage funding — implementation draft

Reported example: sales SAR 706, expected cash 345, physical count 25, counted shortage 320. These are distinct values; do not change the recorded count or sales to force a zero variance.

## Existing paths
- UnifiedSalesClosing / ClosingWalletChoice uses actual minus expected (when positive) for cash received before finalization. It must not be reused for counted losses.
- Production erp_apply_sales_closing_wallet_settlement automatically debits the legacy branch wallet on finalized transition, then leaves an owner payable for any remainder.
- erp_record_sales_closing_owner_payment posts a separate owner receipt for an outstanding finalized shortage. It is not a debit from a selected owner wallet.
- Production and test database schemas differ. The independent BizCTRL-ERP-Test has isolated settlement helpers and support tables but still lacks the canonical finalization RPC chain.

## Requested behavior
Expose three sources in Review / Funding & Exceptions for an owner with verified scoped count and wallet balances: restaurant wallet, owner wallet, and genuinely received external owner cash only if the verified eligible owner wallet balances are all exactly zero; a positive insufficient balance cannot use this option. Never interpret missing balance data as zero. Selection is explicit; no automatic external money, no fictional receipt, no silent choice of another source.

The pure preview helper in this draft calculates full-shortage eligibility. Partial split funding is not implemented. It does not authorize or perform accounting writes.

## Release blockers
Implement a dedicated atomic counted-shortage settlement contract with explicit source, immutable original variance, exact amount, actual receipt confirmation, account/currency/owner/branch validation and idempotent request reference. Recompute balances with the canonical account ledger under lock. Ensure legacy automatic branch-wallet settlement is not also applied when a selected-source settlement is posted. Do not alter the existing overdrawn-drawer funding contract. Reconcile wallet and cash movement entries to the single shortage record. Keep next-opening cash tied to verified physical count and posted movements, never a fabricated balanced figure. Respect closed-period protection.

Before exposing any live source selector, restore a representative isolated closing/treasury schema and test the three routes, zero/insufficient/missing balances, duplicate requests, concurrent debits, wrong branch/currency, unauthorized operator, failed transaction rollback, prior finalized records, and original sales/count/variance preservation. Test both Restaurant and Retail, because the closing implementation is shared. No production database or money mutations are included in this draft.

### Finalized corrections and staging sign-off

The existing core can reopen the owner payable on a subsequent finalized correction even when the preceding explicit wallet debit is retained. The unshipped candidate guard preserves the recorded selected settlement when expected, counted and variance amounts do not change. A correction to these amounts is rejected until a formal reversal is available. Test a same-amount edit after each source, an attempted count change, a second owner receipt attempt and replay through the real finalization RPC before merging. Do not treat a stand-alone selected-helper result as this integration proof.

The independent test project's selected helper fixture is viable, but its preflight is currently missing the canonical finalizer/core and multiple source, credit, cash-review and finalized-snapshot dependencies. Restore the canonical schema and function chain from an authorized schema-only source in an isolated environment before running live-parity tests. Do not migrate production for the sake of this test.
