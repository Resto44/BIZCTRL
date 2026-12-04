import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { buildOwnerReportPeriod } from '../src/lib/ownerReportCenter';

describe('owner ERP report period labels', () => {
  it('keeps all seven existing range keys and shows their localized financial labels', async () => {
    const page = await readFile(new URL('../src/pages/OwnerDashboard.jsx', import.meta.url), 'utf8');
    for (const label of ['Daily', 'Week to date (WTD)', 'Month to date (MTD)', '3-month period', '6-month period', '9-month period', 'Year to date (YTD)', 'التقرير اليومي', 'الأسبوع حتى اليوم', 'الشهر حتى اليوم', 'فترة ٣ أشهر', 'فترة ٦ أشهر', 'فترة ٩ أشهر', 'السنة حتى اليوم', 'گزارش روزانه', 'هفته تا امروز', 'ماه تا امروز', 'دوره سه‌ماهه', 'دوره شش‌ماهه', 'دوره نه‌ماهه', 'سال تا امروز']) {
      expect(page).toContain(label);
    }
    expect(page).toContain('data-testid="owner-report-date-range"');
    expect(page).toContain('{period.currentStart} — {period.currentEnd}');
    expect(page).toContain('from: period.currentStart, to: period.currentEnd');
  });
  it('preserves the existing calendar ranges, not fiscal quarters', () => {
    const now = new Date(2026, 11, 4, 12);
    const cases = [['today','2026-12-04'],['week','2026-11-29'],['month','2026-12-01'],['three-months','2026-10-01'],['six-months','2026-07-01'],['nine-months','2026-04-01'],['year','2026-01-01']];
    for (const [key, currentStart] of cases) {
      expect(buildOwnerReportPeriod(key, now)).toMatchObject({ key, currentStart, currentEnd: '2026-12-04' });
    }
  });
});
