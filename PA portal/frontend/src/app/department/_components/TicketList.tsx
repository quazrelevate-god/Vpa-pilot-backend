"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Ticket } from "lucide-react";
import { cn } from "@/lib/utils";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useDeptLang } from "../_lib/i18n";
import { PriorityPill, SlaPill, EmptyState } from "./parts";
import { type DeptTicket } from "../_lib/api";

interface Props {
  rows: DeptTicket[];
  loading: boolean;
  segment: string;                // the active status segment
  counts: Record<string, number>;
  onOpen: (id: number) => void;
  onSegmentChange: (s: string) => void;
  query: string;
  onQuery: (q: string) => void;
  priority: string;               // "" or "critical" | "high" | "medium" | "low"
  onPriority: (p: string) => void;
}

// Order matches the department workflow: Accept (new arrivals) →
// In Progress (working on) → Reopened → Forwarded (audit trail) → Resolved.
const SEGMENTS = ["assigned", "in_progress", "reopened", "forwarded_out", "resolved"] as const;
const SEG_KEY: Record<string, string> = {
  assigned:      "seg.toAccept",
  in_progress:   "seg.inProgress",
  reopened:      "seg.reopened",
  forwarded_out: "seg.forwarded",
  resolved:      "seg.resolved",
};

const PRIORITY_KEYS = [
  { k: "",         tKey: "priority.all" },
  { k: "critical", tKey: "priority.critical" },
  { k: "high",     tKey: "priority.high" },
  { k: "medium",   tKey: "priority.medium" },
  { k: "low",      tKey: "priority.low" },
] as const;

const PRIORITY_RAIL: Record<string, string> = {
  critical: "bg-red-500",
  high:     "bg-orange-500",
  medium:   "bg-amber-400",
  low:      "bg-slate-300",
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "2-digit", year: "numeric" });

export default function TicketList({
  rows, loading, segment, counts, onOpen, onSegmentChange,
  query, onQuery, priority, onPriority,
}: Props) {
  const { t, lang } = useDeptLang();

  // "2h ago" / Tamil equivalent — Intl handles both locales natively.
  const ago = (iso?: string | null): string => {
    if (!iso) return "";
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    const rtf = new Intl.RelativeTimeFormat(lang === "ta" ? "ta-IN" : "en-IN", { numeric: "auto", style: "short" });
    if (Math.abs(mins) < 60) return rtf.format(-mins, "minute");
    const hrs = Math.round(mins / 60);
    if (Math.abs(hrs) < 24) return rtf.format(-hrs, "hour");
    return rtf.format(-Math.round(hrs / 24), "day");
  };

  const PAGE_SIZE = 8;
  const [page, setPage] = useState(1);

  // Client-side filter — search + priority.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (priority && (r.priority ?? "").toLowerCase() !== priority) return false;
      if (!q) return true;
      const haystack = [
        r.ticket_number, r.token, r.citizen_name, r.citizen_mobile,
        r.citizen_ask, r.category_label,
      ].filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, query, priority]);

  // Reset to page 1 whenever the filtered set changes shape.
  useEffect(() => { setPage(1); }, [query, priority, segment]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const rangeStart = filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * PAGE_SIZE, filtered.length);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Search */}
      <div className="flex shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 shadow-card">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={t("search")}
          className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
        />
      </div>

      {/* Status + priority as dropdowns (mobile) — a compact pair of selects
          instead of two scrolling chip rails. Status shows its live count in
          the option; the trigger reflects the current selection. */}
      <div className="flex shrink-0 gap-2">
        <Select value={segment} onValueChange={onSegmentChange}>
          <SelectTrigger className="h-10 flex-1 bg-card text-[13px] font-semibold shadow-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SEGMENTS.map((s) => (
              <SelectItem key={s} value={s}>
                {t(SEG_KEY[s])} ({counts[s] ?? 0})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Radix Select forbids an empty-string value, so "all" stands in for
            the no-filter option and is mapped back to "" for onPriority. */}
        <Select value={priority || "all"} onValueChange={(v) => onPriority(v === "all" ? "" : v)}>
          <SelectTrigger className="h-10 flex-1 bg-card text-[13px] font-semibold shadow-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRIORITY_KEYS.map(({ k, tKey }) => (
              <SelectItem key={k || "all"} value={k || "all"}>
                {t(tKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Card list — internally scrolling */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-none">
        {loading && rows.length === 0 ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4, 5].map((k) => <Skeleton key={k} className="h-[104px] w-full rounded-2xl" />)}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={Ticket} title={t("empty")} sub={rows.length ? "Nothing matches these filters." : undefined} />
        ) : (
          <ul className="space-y-2.5">
            {paged.map((r) => {
              const rail = PRIORITY_RAIL[(r.priority ?? "").toLowerCase()] ?? "bg-transparent";
              return (
                <li key={r.id}>
                  <button
                    onClick={() => onOpen(r.id)}
                    className="relative w-full overflow-hidden rounded-2xl border border-border bg-card p-3.5 pl-4 text-left shadow-card transition-shadow hover:shadow-card-md active:bg-muted/40"
                  >
                    <span className={cn("absolute left-0 top-0 h-full w-1", rail)} />

                    {/* line 1: ticket # + created · SLA */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[12.5px] font-bold text-brand">{r.ticket_number}</span>
                        <span className="ml-2 text-[11px] text-muted-foreground">{fmtDate(r.created_at)}</span>
                      </div>
                      <SlaPill created_at={r.created_at} priority={r.priority} className="shrink-0" />
                    </div>

                    {/* line 2: subject */}
                    <div className="mt-1.5 line-clamp-2 text-[14px] font-semibold leading-snug text-foreground">
                      {r.citizen_ask ?? "Petition"}
                    </div>

                    {/* line 3: citizen · priority */}
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <InitialsAvatar name={r.citizen_name} />
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-foreground">{r.citizen_name}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">{r.citizen_mobile}</div>
                        </div>
                      </div>
                      {r.priority && <PriorityPill p={r.priority} className="shrink-0" />}
                    </div>

                    {/* progress — only meaningful while work is underway */}
                    {r.status === "in_progress" && (
                      <div className="mt-2.5 flex items-center gap-2 border-t border-border/60 pt-2.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, r.progress_pct)}%` }} />
                        </div>
                        <span className="font-mono text-[11px] font-bold text-brand">{r.progress_pct}%</span>
                        {r.last_progress_at && (
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            · {t("col.updated")} {ago(r.last_progress_at)}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Pagination footer */}
      {filtered.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border pt-2.5">
          <div className="text-[12px] text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">{rangeStart}–{rangeEnd}</span> / <span className="font-mono">{filtered.length}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-mono text-[12px] font-semibold tabular-nums text-foreground">
              {safePage} / {pageCount}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              disabled={safePage >= pageCount}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
