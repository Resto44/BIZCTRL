/**
 * POSReconciliation — Per-device POS reconciliation.
 * Shows expected amount (from sales), actual settlement, and mismatch warnings.
 */
import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { networkSummary, networkDifference } from '@/lib/closing/sessionChecks';
import { useLanguage } from '@/lib/LanguageContext';

import { Input } from '@/components/ui/input';

import { Wifi, AlertTriangle, CheckCircle2 } from 'lucide-react';

const LABELS = {
  en: {
    title: 'POS Reconciliation',
    device: 'Device',
    expected: 'Expected',
    actual: 'Actual Settlement',
    difference: 'Difference',
    mismatch: 'Mismatch',
    balanced: 'Balanced',
    no_pos: 'No POS transactions today',
  },
  ar: {
    title: 'مطابقة نقاط البيع',
    device: 'الجهاز',
    expected: 'المتوقع',
    actual: 'التسوية الفعلية',
    difference: 'الفرق',
    mismatch: 'عدم تطابق',
    balanced: 'متوازن',
    no_pos: 'لا توجد معاملات POS اليوم',
  },
  fa: {
    title: 'تطبیق POS',
    device: 'دستگاه',
    expected: 'مورد انتظار',
    actual: 'تسویه واقعی',
    difference: 'تفاوت',
    mismatch: 'عدم تطابق',
    balanced: 'متعادل',
    no_pos: 'تراکنش POS امروز ندارد',
  },
};

export default function POSReconciliation({ sales, restaurantId }) {
  const { lang, currency } = useLanguage();
  const lbl = LABELS[lang] || LABELS.en;
  const [actualAmounts, setActualAmounts] = useState({});
  const posDeviceTotals = useMemo(() => networkSummary(sales), [sales]);
  const { data: networkAccounts = [] } = useQuery({
    queryKey: ['network_accounts', 'closing', restaurantId],
    queryFn: async () => {
      const {data,error} = await supabase.from('network_accounts').select('id,account_name').eq('restaurant_id', restaurantId);
      if (error) throw error;
      return data || [];
    },
    enabled: Boolean(restaurantId && Object.keys(posDeviceTotals).length),
    staleTime: 60000,
  });

  const deviceIds = Object.keys(posDeviceTotals);

  const getDeviceName = (id) => {
    if (id === 'unassigned') return lang === 'fa' ? 'بدون تخصیص' : lang === 'ar' ? 'غير مخصص' : 'Unassigned';
    const acc = networkAccounts.find(a => a.id === id);
    return acc?.account_name || id || 'Unknown Device';
  };

  if (deviceIds.length === 0) {
    return (
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2.5 bg-secondary/60">
          <Wifi className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold">{lbl.title}</span>
        </div>
        <p className="text-xs text-muted-foreground text-center py-4">{lbl.no_pos}</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5 bg-secondary/60">
        <Wifi className="w-4 h-4 text-primary" />
        <span className="text-sm font-semibold">{lbl.title}</span>
      </div>

      <div className="p-3 space-y-3">
        {/* Header row */}
        <div className="grid grid-cols-4 gap-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-wide px-1">
          <span>{lbl.device}</span>
          <span className="text-right">{lbl.expected}</span>
          <span className="text-right">{lbl.actual}</span>
          <span className="text-right">{lbl.difference}</span>
        </div>

        {deviceIds.map(deviceId => {
          const expected = posDeviceTotals[deviceId] || 0;
          const diff = networkDifference(actualAmounts[deviceId], expected);
          const hasActual = diff !== null;
          const hasMismatch = hasActual && diff !== 0;

          return (
            <div key={deviceId} className={`rounded-lg border p-2.5 ${hasMismatch ? 'border-red-200 bg-red-50/50' : hasActual ? 'border-emerald-200 bg-emerald-50/50' : 'border-border bg-muted/20'}`}>
              <div className="grid grid-cols-4 gap-2 items-center">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Wifi className="w-3 h-3 text-primary shrink-0" />
                  <span className="text-xs font-medium truncate">{getDeviceName(deviceId)}</span>
                </div>
                <span className="text-xs font-bold text-right">{currency}{expected.toLocaleString()}</span>
                <Input
                  aria-label={getDeviceName(deviceId)} type="number" inputMode="decimal" step="0.01" min="0"
                  value={actualAmounts[deviceId] || ''}
                  onChange={e => setActualAmounts(prev => ({ ...prev, [deviceId]: e.target.value }))}
                  placeholder="0"
                  className="h-10 text-base md:text-sm text-right"
                />
                <div className="flex items-center justify-end gap-1">
                  {hasActual ? (
                    hasMismatch ? (
                      <>
                        <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />
                        <span className="text-xs font-bold text-red-600">{diff >= 0 ? '+' : ''}{currency}{diff.toLocaleString()}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span className="text-xs font-bold text-emerald-600">OK</span>
                      </>
                    )
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </div>
              </div>
              {hasMismatch && (
                <p className="text-[10px] text-red-600 mt-1.5 font-medium">
                  {lbl.mismatch}: {currency}{Math.abs(diff).toLocaleString()} {diff > 0 ? '(surplus)' : '(shortage)'}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
