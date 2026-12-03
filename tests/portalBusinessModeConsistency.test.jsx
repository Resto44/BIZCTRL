import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { readFile } from 'node:fs/promises';

const mode = vi.hoisted(() => ({ isRetail: false, modeLabel: 'Restaurant' }));
vi.mock('@/lib/BusinessModeContext', () => ({ useBusinessMode: () => mode }));
const { default: ModeBadge } = await import('../src/components/shared/ModeBadge.jsx');

describe('portal mode consistency', () => {
  it.each([[false, 'Restaurant'], [true, 'Retail']])('renders the %s retail flag as a non-interactive indicator', (isRetail, modeLabel) => {
    Object.assign(mode, { isRetail, modeLabel });
    const markup = renderToStaticMarkup(<ModeBadge />);
    expect(markup).toContain(modeLabel);
    expect(markup).not.toContain('<button');
  });
  it('creates the business with both identity fields in the same insert', async () => {
    const source = await readFile(new URL('../src/pages/RestaurantManager.jsx', import.meta.url), 'utf8');
    expect(source).toContain('createRestaurant({ ...restForm, business_type: restForm.business_mode })');
    expect(source).not.toContain(".order('created_date', { ascending: false })");
  });
  it('does not permit direct mode-only writes from the mode context', async () => {
    const source = await readFile(new URL('../src/lib/BusinessModeContext.jsx', import.meta.url), 'utf8');
    expect(source).not.toContain('updateRestaurant(activeRestaurant.id, { business_mode: mode })');
    expect(source).toContain('authorized workspace customization flow');
  });
});
