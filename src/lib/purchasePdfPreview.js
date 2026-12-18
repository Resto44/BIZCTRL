// iOS can replace a standalone app with the PDF when FileSaver opens a blob.
export function needsPurchasePreview() {
  return typeof window !== 'undefined' && (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    (/Android/.test(navigator.userAgent) && window.matchMedia?.('(display-mode: standalone)').matches)
  );
}

const labels = {
  en: ['Back', 'Save / Share', 'Purchase invoice', 'File sharing unavailable. Try Safari.', 'For all pages, save to Files.'],
  fa: ['برگشت', 'ذخیره / اشتراک', 'فاکتور خرید', 'اشتراک فایل در دسترس نیست. از سافاری استفاده کنید.', 'برای دیدن همه صفحات، فایل را در Files ذخیره کنید.'],
  ar: ['رجوع', 'حفظ / مشاركة', 'فاتورة الشراء', 'مشاركة الملف غير متاحة. جرّب سفاري.', 'لعرض كل الصفحات احفظ المستند في الملفات.'],
};

export function previewPurchasePdf(blob, filename, lang, pages) {
  if (document.querySelector('dialog[data-purchase-pdf]')) return;
  const [back, save, title, unavailable, multiple] = labels[lang] || labels.en;
  const dialog = document.createElement('dialog');
  dialog.dataset.purchasePdf = '';
  dialog.dir = ['ar', 'fa'].includes(lang) ? 'rtl' : 'ltr';
  dialog.setAttribute('aria-label', title);
  dialog.style.cssText = 'position:fixed;inset:0;margin:0;border:0;width:100%;height:100%;height:100dvh;max-width:none;max-height:none;box-sizing:border-box;display:flex;flex-direction:column;background:#eef3fb;pointer-events:auto;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;justify-content:space-between;gap:8px;padding:10px;background:white;flex:none';
  function button(text) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    el.style.cssText = 'min-height:44px;padding:6px 16px;border-radius:10px;background:#155eef;color:white;font:bold 16px system-ui';
    bar.append(el);
    return el;
  }
  const close = button((dialog.dir === 'rtl' ? '→ ' : '← ') + back);
  const share = button(save);
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.style.cssText = 'text-align:center;color:#172554;background:white;font:14px system-ui';
  if (pages > 1) status.textContent = multiple;
  const frame = document.createElement('iframe');
  frame.title = title;
  frame.style.cssText = 'width:100%;min-height:0;flex:1;border:0';
  dialog.append(bar, status, frame);
  const previous = document.activeElement;
  const url = URL.createObjectURL(blob);
  function cleanup() {
    window.removeEventListener('pagehide', cleanup);
    dialog.remove();
    URL.revokeObjectURL(url);
    if (previous?.isConnected && 'focus' in previous && typeof previous.focus === 'function') previous.focus({preventScroll:true});
  }
  close.onclick = () => dialog.close();
  dialog.addEventListener('close', cleanup, {once:true});
  window.addEventListener('pagehide', cleanup, {once:true});
  share.onclick = async () => {
    try {
      const files = [new File([blob], filename, {type:'application/pdf'})];
      if (!navigator.canShare?.({files})) {
        status.textContent = unavailable;
        return;
      }
      await navigator.share({files, title});
    } catch (error) {
      if (error?.name !== 'AbortError') status.textContent = unavailable;
    }
  };
  try {
    frame.src = url;
    const host = document.querySelector('[role="dialog"][data-state="open"]') || document.body;
    host.append(dialog);
    dialog.showModal();
    close.focus();
  } catch (error) {
    cleanup();
    throw error;
  }
}
