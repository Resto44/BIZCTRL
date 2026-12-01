// Keep older links working without a second, non-ledger stock mutation path.
import RetailInventoryRoute from '@/components/retail-inventory/RetailInventoryRoute';

export default function BarcodeScanner() {
  return <RetailInventoryRoute page="stock" scanOnOpen />;
}
