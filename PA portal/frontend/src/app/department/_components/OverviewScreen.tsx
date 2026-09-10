"use client";

import { useMemo } from "react";
import { Layers } from "lucide-react";
import { useDeptLang } from "../_lib/i18n";
import KpiHero from "./KpiHero";
import { type DeptTicket } from "../_lib/api";

interface Props {
  counts: Record<string, number>;
  allTickets: DeptTicket[];
  onJump: (segment: string) => void;
}

const OPEN_STATUSES = new Set(["assigned", "awaiting_department", "in_progress", "reopened"]);

export default function OverviewScreen({ counts, allTickets, onJump }: Props) {
  const { t } = useDeptLang();

  // Open workload grouped by category — a quick "where's my load" read that
  // the flat ticket list can't give at a glance. Only counts live work
  // (resolved/closed/forwarded-out don't sit on this desk any more).
  const workload = useMemo(() => {
    const map = new Map<string, number>();
    for (const tk of allTickets) {
      if (!OPEN_STATUSES.has(tk.status)) continue;
      const key = tk.category_label || t("category.other");
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    const rows = [...map.entries()].sort((a, b) => b[1] - a[1]);
    const max = rows.length ? rows[0][1] : 0;
    return { rows, max };
  }, [allTickets, t]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-none">
      <div className="mx-auto flex max-w-[560px] flex-col gap-5 px-4 py-4 sm:px-6">
        {/* KPI cards */}
        <section>
          <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            {t("overview.attention")}
          </h2>
          <KpiHero counts={counts} allTickets={allTickets} onJump={onJump} activeSeg="" />
        </section>

        {/* Open workload by category */}
        <section className="rounded-2xl border border-border bg-card p-4 shadow-card sm:p-5">
          <div className="mb-4 flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-md bg-brand/10 text-brand">
              <Layers className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-foreground/70">
              {t("overview.workload")}
            </h3>
          </div>

          {workload.rows.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">{t("category.empty")}</div>
          ) : (
            <ul className="space-y-3">
              {workload.rows.map(([label, n]) => (
                <li key={label}>
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{label}</span>
                    <span className="font-mono text-[13px] font-bold tabular-nums text-brand">{n}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${workload.max ? Math.max(6, (n / workload.max) * 100) : 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
