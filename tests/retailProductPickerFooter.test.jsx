// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProductPicker } from '@/components/retail-inventory/ProductPicker';
import { searchMasterProducts } from '@/lib/productCatalogRepository';

vi.mock('@/lib/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en' }) }));
vi.mock('@/lib/productCatalogRepository', () => ({ searchMasterProducts: vi.fn() }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root, host, client;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  searchMasterProducts.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
});

async function openPicker({ multiple = true, onSelect = vi.fn(), onClose = vi.fn() } = {}) {
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: String(index + 1), name: 'Product ' + (index + 1), sku: 'SKU-' + index }));
  searchMasterProducts.mockResolvedValue({ rows, total: 60 });
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <ProductPicker ctx={{ restaurantId: 'test-retail', enabled: true }} open multiple={multiple} onSelect={onSelect} onClose={onClose} />
    </QueryClientProvider>
  ));
  const dialog = document.querySelector('[role="dialog"]');
  const list = dialog.querySelector('[data-testid="master-picker-scroll-region"]');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  await vi.waitFor(() => expect(list.querySelectorAll('button')).toHaveLength(30));
  return { dialog, list, onSelect, onClose };
}

it('keeps Add from master and the page controls outside the scrolling list and submits a selection', async () => {
  const { dialog, list, onSelect, onClose } = await openPicker();
  const add = [...dialog.querySelectorAll('button')].find(b => b.textContent.includes('Add from master'));
  const search = dialog.querySelector('input[placeholder]');
  const next = dialog.querySelector('button[aria-label="Next"]');
  expect(dialog.className).toContain('overflow-hidden');
  expect(list.className).toContain('overflow-y-auto');
  expect(list.contains(add)).toBe(false);
  expect(list.contains(next)).toBe(false);
  expect(list.contains(search)).toBe(false);
  expect(add.parentElement.className).toContain('shrink-0');
  expect(add.disabled).toBe(true);
  await act(async () => list.querySelector('button').click());
  expect(add.textContent).toContain('· 1');
  expect(add.disabled).toBe(false);
  await act(async () => add.click());
  expect(onSelect).toHaveBeenCalledWith([expect.objectContaining({ id: '1' })]);
  expect(onClose).toHaveBeenCalledOnce();
});

it('keeps single-select behavior unchanged without adding a confirmation button', async () => {
  const { dialog, list, onSelect, onClose } = await openPicker({ multiple: false });
  expect(dialog.textContent).not.toContain('Add from master');
  await act(async () => list.querySelector('button').click());
  expect(onSelect).toHaveBeenCalledWith([expect.objectContaining({ id: '1' })]);
  expect(onClose).toHaveBeenCalledOnce();
});
