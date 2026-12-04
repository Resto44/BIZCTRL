import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
const read = file => readFile(new URL(file, import.meta.url), 'utf8');
describe('Executive Snapshot KPI alignment', () => {
  it('uses the same ordered title, amount, comparison and description slots for all four cards', async () => {
    const source = await read('../src/components/dashboard/ExecutiveSnapshotV2.jsx');
    const ids = ['snapshot-sales', 'snapshot-purchases-primary', 'snapshot-profit', 'snapshot-expenses'];
    for (const id of ids) expect(source).toContain('<StatCard primary testId="'+id+'"');
    const slots = ['title','amount','comparison','description'].map(slot => source.indexOf('data-kpi-slot="'+slot+'"'));
    expect(slots.every(index => index >= 0)).toBe(true);
    expect(slots).toEqual([...slots].sort((a,b)=>a-b));
    expect(source).toContain('tabular-nums text-slate-950 dark:text-white');
    expect(source).toContain('title={String(value)}');
  });
  it('shares grid rows, uses actual available panel width, and preserves full values', async () => {
    const css = await read('../src/components/dashboard/ExecutiveSnapshotKpi.css');
    expect(css).toContain('container: executive-kpis / inline-size');
    expect(css).toContain('grid-row: span 4');
    expect(css).toContain('grid-template-rows: subgrid');
    expect(css).toContain('repeat(2, minmax(0, 1fr))');
    expect(css).toContain('repeat(4, minmax(0, 1fr))');
    expect(css).toContain('@container executive-kpis (min-width: 640px)');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).not.toContain('text-overflow: ellipsis');
  });
});
