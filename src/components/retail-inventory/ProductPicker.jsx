import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { searchMasterProducts } from '@/lib/productCatalogRepository';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { fieldClass, Empty, ErrorNotice, Pagination, ProductIdentity } from './InventoryUI';
import { useInventoryCopy } from './inventoryCopy';
export function ProductPicker({ ctx, open, onClose, onSelect, multiple = true }) {
  const c = useInventoryCopy(); const [search, setSearch] = useState(''); const [query, setQuery] = useState(''); const [page, setPage] = useState(1); const [selected, setSelected] = useState({});
  useEffect(() => { const timer = setTimeout(() => { setQuery(search); setPage(1); }, 250); return () => clearTimeout(timer); }, [search]);
  useEffect(() => { if (open) setSelected({}); }, [open]);
  const data = useQuery({ queryKey: ['retail-inventory', ctx.restaurantId, 'picker', query, page], queryFn: () => searchMasterProducts({ restaurantId: ctx.restaurantId, query, page, pageSize: 30, status: 'active' }), enabled: open && ctx.enabled, staleTime: 30000 });
  const selectedCount = Object.keys(selected).length;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col gap-3 overflow-hidden p-4 sm:p-6">
        <DialogHeader className="shrink-0">
          <DialogTitle>{c.selectProduct}</DialogTitle>
          <DialogDescription>{c.search}</DialogDescription>
        </DialogHeader>
        <div className="relative shrink-0">
          <Search className="absolute start-3 top-3 h-4 w-4 text-muted-foreground" />
          <input autoFocus className={`${fieldClass} ps-9`} placeholder={c.search} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div data-testid="master-picker-scroll-region" className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-0.5">
          {data.error ? <ErrorNotice error={data.error} retry={data.refetch} /> : <>
            {(data.data?.rows || []).map((p) => (
              <button type="button" key={p.id} className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-start ${selected[p.id] ? 'border-primary bg-blue-50 dark:bg-blue-950' : ''}`}
                onClick={() => {
                  if (!multiple) { onSelect([{ ...p.product_data, ...p }]); onClose(); }
                  else setSelected((s) => {
                    const next = { ...s };
                    if (next[p.id]) delete next[p.id]; else next[p.id] = { ...p.product_data, ...p };
                    return next;
                  });
                }}>
                <ProductIdentity product={p} />
                <input type="checkbox" checked={Boolean(selected[p.id])} readOnly tabIndex={-1} aria-label={p.name} />
              </button>
            ))}
            {!data.isFetching && !data.data?.rows?.length && <Empty>{c.noMaster}</Empty>}
          </>}
        </div>
        <div className="shrink-0 space-y-2 border-t bg-background pt-2">
          <Pagination page={page} total={data.data?.total || 0} onChange={setPage} busy={data.isFetching} />
          {multiple && <Button className="min-h-11 w-full" disabled={!selectedCount || ctx.busy}
            onClick={async () => {
              try { await onSelect(Object.values(selected)); onClose(); }
              catch { /* The command owner reports the error and keeps the selection available for retry. */ }
            }}>{c.add} · {selectedCount}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
