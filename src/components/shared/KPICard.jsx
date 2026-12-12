import React, { memo } from 'react';
import { Card } from '@/components/ui/card';

const KPICardView = function KPICard({ label, value, sublabel = undefined, icon: Icon, color = 'text-primary' }) {
  return (
    <Card className="min-w-0 p-3 flex flex-col items-start gap-2 lg:flex-row lg:gap-3 bg-card border-border/50 shadow-sm">
      {Icon && (
        <div className={`shrink-0 p-2 rounded-xl bg-primary/10 ${color}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}
      <div className="flex-1 min-w-0">
        <p className="owner-kpi-label text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{label}</p>
        <p className="text-lg font-bold text-foreground mt-0.5 tabular-nums [overflow-wrap:anywhere]">{value}</p>
        {sublabel && <p className="text-xs text-muted-foreground mt-0.5">{sublabel}</p>}
      </div>
    </Card>
  );
};

const KPICard = memo(KPICardView);

export default KPICard;