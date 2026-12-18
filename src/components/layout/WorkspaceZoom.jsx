import React, { useState } from 'react';
import { Minus, Plus, RotateCcw, ZoomIn } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const key = 'bizctrl.workspace.zoom.v1';
const levels = [80, 90, 100, 110, 125, 150];
const labels = {
  en: ['Page zoom', 'Zoom out', 'Zoom in', 'Reset to 100%', 'Applies to all workspace pages on this device.'],
  ar: ['تكبير الصفحة', 'تصغير', 'تكبير', 'العودة إلى 100٪', 'ينطبق على جميع صفحات العمل على هذا الجهاز.'],
  fa: ['اندازهٔ صفحه', 'کوچک‌تر', 'بزرگ‌تر', 'بازگشت به ۱۰۰٪', 'برای تمام صفحه‌های کاری در این دستگاه.'],
};

export function useWorkspaceZoom() {
  const [percent, setPercent] = useState(() => {
    try {
      const stored = Number(window.localStorage.getItem(key));
      return levels.includes(stored) ? stored : 100;
    } catch { return 100; }
  });
  function change(value) {
    if (!levels.includes(value)) return;
    setPercent(value);
    try {
      if (value === 100) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, String(value));
    } catch { /* Session-only on restricted devices. */ }
  }
  return { percent, change };
}

export default function WorkspaceZoom({ lang, percent, change }) {
  const [title, less, more, reset, note] = labels[lang] || labels.en;
  const index = levels.indexOf(percent);
  const step = 'grid h-11 w-11 place-items-center rounded-xl border bg-background hover:bg-muted disabled:opacity-35 touch-manipulation';
  return (
    <Popover modal={false}>
      <PopoverTrigger asChild>
        <button type="button" title={title} aria-label={title + ' ' + percent + '%'}
          className="inline-flex h-11 min-w-11 flex-col 2xl:flex-row touch-manipulation items-center justify-center gap-1 rounded-xl text-primary hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring">
          <ZoomIn className={percent === 100 ? "h-5 w-5" : "h-4 w-4"} aria-hidden="true" />
          <span dir="ltr" className={percent === 100 ? 'hidden text-xs font-semibold tabular-nums 2xl:inline' : 'text-[11px] font-bold leading-none tabular-nums'}>{percent}%</span>
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={title} collisionPadding={10} align="center" dir={['fa','ar'].includes(lang) ? 'rtl' : 'ltr'}
        className="z-[150] w-72 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain max-w-[calc(100vw-20px)] rounded-2xl p-4 shadow-xl">
        <div className="text-sm font-bold">{title}</div>
        <div dir="ltr" className="my-3 flex items-center justify-between gap-2 rounded-2xl bg-muted/60 p-2">
          <button type="button" className={step} disabled={index === 0} aria-label={less} onClick={() => change(levels[index-1])}><Minus size={18} /></button>
          <output aria-live="polite" className="text-xl font-bold tabular-nums text-primary">{percent}%</output>
          <button type="button" className={step} disabled={index === levels.length-1} aria-label={more} onClick={() => change(levels[index+1])}><Plus size={18} /></button>
        </div>
        <button type="button" onClick={() => change(100)} disabled={percent === 100}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">
          <RotateCcw size={16} />{reset}
        </button>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{note}</p>
      </PopoverContent>
    </Popover>
  );
}
