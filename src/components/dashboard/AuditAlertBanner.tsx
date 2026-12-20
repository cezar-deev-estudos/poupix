'use client';

import React, { useEffect, useState } from 'react';
import {
  fetchRecentAuditLogs,
  fetchDismissedAuditFindings,
  AuditLogEntry,
} from '@/lib/supabase/auditLogService';
import { AlertTriangle, X, ShieldCheck } from 'lucide-react';

interface AuditAlertBannerProps {
  onOpenMonitoring: () => void;
}

export const AuditAlertBanner: React.FC<AuditAlertBannerProps> = ({ onOpenMonitoring }) => {
  const [latestLog, setLatestLog] = useState<AuditLogEntry | null>(null);
  const [activeCount, setActiveCount] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchRecentAuditLogs(1), fetchDismissedAuditFindings()]).then(([logs, ignored]) => {
      if (!mounted || logs.length === 0) return;
      const log = logs[0];
      const ignoredSet = new Set(ignored.map(i => i.findingId));
      const remaining = (log.findings || []).filter(f => !ignoredSet.has(f.id));
      setLatestLog(log);
      setActiveCount(remaining.length);
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (dismissed || !latestLog || latestLog.status !== 'warning' || activeCount === 0) {
    return null;
  }

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-amber-950/40 border border-amber-500/35 text-amber-200 text-xs animate-fadeIn">
      <div className="flex items-center gap-2.5 min-w-0">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="truncate">
          <strong>Auditoria ({latestLog.periodKey})</strong> encontrou{' '}
          <strong>
            {activeCount}{' '}
            {activeCount === 1 ? 'possível inconsistência' : 'possíveis inconsistências'}
          </strong>{' '}
          nos seus lançamentos.
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenMonitoring}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold transition-colors cursor-pointer"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Revisar</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="p-1 text-amber-300/70 hover:text-amber-100 transition-colors cursor-pointer"
          title="Dispensar aviso"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
