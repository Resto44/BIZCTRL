import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LABEL_SIZES } from '@/lib/barcodeLabels';

// The preview remains inside the existing product dialog. A dedicated print-only
// body portal avoids opening a new tab or navigating the installed iOS PWA.
export default function LabelPrintPreview({ html, size, lang, onBack }) {
  const [width, height] = LABEL_SIZES[size];
  const [error, setError] = useState(false);
  const backRef = useRef(null);
  const portal = useRef(null);
  const c = lang === 'ar' ? ['رجوع','معاينة الطباعة','طباعة الملصقات','تعذرت الطباعة. حاول مجدداً.'] : lang === 'fa' ? ['بازگشت','پیش‌نمایش چاپ','چاپ لیبل‌ها','چاپ انجام نشد. دوباره کوشش کنید.'] : ['Back','Print preview','Print labels','Unable to print. Please try again.'];
  const markup = useMemo(() => {
    // Only accept HTML from the internal escaped barcode-label generator.
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    return parsed.querySelector('main')?.innerHTML || '';
  }, [html]);
  useEffect(() => {
    backRef.current?.focus();
  }, []);
  const css = `
    .biz-label-preview .label,.biz-label-print-root .label{box-sizing:border-box;background:#fff;color:#000;width:${width}mm;height:${height}mm;padding:2mm;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;break-inside:avoid;font-family:Arial,Tahoma,sans-serif}
    .biz-label-preview .name,.biz-label-print-root .name{font-size:${size==='50x30'?8:10}pt;line-height:1.15;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .biz-label-preview .label img,.biz-label-print-root .label img{width:100%;height:${height-16}mm;object-fit:contain;flex-shrink:0}
    .biz-label-preview .label strong,.biz-label-print-root .label strong{font-size:10pt}
    @media screen{.biz-label-print-root{display:none!important}}
    @media print{
      @page{size:${width}mm ${height}mm;margin:0}
      html,body{margin:0!important;padding:0!important;width:auto!important;height:auto!important;overflow:visible!important;background:#fff!important}
      body>*:not(.biz-label-print-root){display:none!important}
      body>.biz-label-print-root{display:block!important;visibility:visible!important;position:static!important;margin:0!important;padding:0!important;overflow:visible!important}
      .biz-label-print-root *{visibility:visible!important}
      .biz-label-print-root .label{break-after:page;page-break-after:always}
      .biz-label-print-root .label:last-child{break-after:auto;page-break-after:auto}
    }`;
  const print = () => {
    if (!markup || !portal.current) return;
    setError(false);
    try { window.print(); } catch { setError(true); }
  };
  return <section aria-label={c[1]} className="space-y-3">
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-2">
      <Button ref={backRef} type="button" variant="outline" onClick={onBack}><ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />{c[0]}</Button>
      <strong className="flex-1 text-sm">{c[1]}</strong>
      <Button type="button" disabled={!markup} onClick={print}><Printer className="me-2 h-4 w-4" />{c[2]}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-red-600">{c[3]}</p>}
    <div className="biz-label-preview flex max-h-[55dvh] flex-wrap justify-center gap-3 overflow-auto rounded-xl bg-slate-100 p-3 dark:bg-slate-800" dangerouslySetInnerHTML={{__html:markup}} />
    {createPortal(<div ref={portal} className="biz-label-print-root" aria-hidden="true"><style>{css}</style><div dangerouslySetInnerHTML={{__html:markup}} /></div>,document.body)}
  </section>;
}
