import React, { memo } from 'react';

const PageHeader = memo(/** @param {{ title: React.ReactNode, action?: React.ReactNode, subtitle?: React.ReactNode, icon?: React.ReactNode }} props */ function PageHeader({ title, action, subtitle, icon }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {icon && <span aria-hidden="true" className="shrink-0 text-muted-foreground">{icon}</span>}
          <h1 data-erp-title="true" className="min-w-0 break-words text-xl font-bold leading-snug text-foreground tracking-tight">{title}</h1>
        </div>
        {subtitle && <p className="mt-1 break-words text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="w-full sm:w-auto overflow-x-hidden">
        {action}
      </div>
    </div>
  );
});

export default PageHeader;
