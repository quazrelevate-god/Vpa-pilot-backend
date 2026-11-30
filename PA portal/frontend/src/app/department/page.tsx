"use client";

/**
 * Department Desk — one route, two layouts.
 *
 *   Desktop (lg+, ≥1024px)  · the original full-width workspace: DeptTopBar +
 *                             a table ticket list beside a KPI sidebar, and a
 *                             wide slide-in detail drawer. No bottom nav, no
 *                             view split — power-user density.
 *   Phone / tablet (<1024px)· installable PWA: Overview / Tickets bottom-nav
 *                             views, card rows, full-screen detail drawer.
 *
 * Both share ALL data + state below; only the presentation differs. SLA +
 * resolved-this-week are derived client-side; auto-refresh every 30s (paused
 * while a drawer is open).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import DeptTopBar from "./_components/DeptTopBar";
import BottomNav, { type DeptView } from "./_components/BottomNav";
import OverviewScreen from "./_components/OverviewScreen";
import TicketList from "./_components/TicketList";
import TicketDetail from "./_components/TicketDetail";
import DesktopTicketList from "./_components/DesktopTicketList";
import DesktopTicketDetail from "./_components/DesktopTicketDetail";
import KpiHero from "./_components/KpiHero";
import {
  fetchSession, listTickets, fetchCounts, fetchTicket,
  fetchDepartments, logout, slaFor,
  type DeptTicket, type DeptTicketDetail, type DeptOption,
} from "./_lib/api";

const REFRESH_MS = 30_000;

/** true = desktop workspace (≥1024px); false = phone/tablet PWA; null until
 *  measured on the client. */
function useIsDesktop(): boolean | null {
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setIsDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return isDesktop;
}

export default function DepartmentPage() {
  const router = useRouter();
  const isDesktop = useIsDesktop();

  const [ready, setReady]         = useState(false);
  const [label, setLabel]         = useState("");
  const [myDept, setMyDept]       = useState("");
  const [view, setView]           = useState<DeptView>("overview");
  // Default ticket segment is In Progress — the desk's live work.
  const [seg, setSeg]             = useState("in_progress");
  const [tickets, setTickets]     = useState<DeptTicket[]>([]);
  const [allTickets, setAllTickets] = useState<DeptTicket[]>([]);
  const [counts, setCounts]       = useState<Record<string, number>>({});
  const [departments, setDepartments] = useState<DeptOption[]>([]);
  const [detail, setDetail]       = useState<DeptTicketDetail | null>(null);
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery]         = useState("");
  const [priority, setPriority]   = useState("");

  // Bootstrap session + departments.
  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      const sess = await fetchSession(ac.signal).catch(() => null);
      if (!sess) { router.replace("/department/login"); return; }
      setLabel(sess.label);
      setMyDept(sess.department);
      setReady(true);
      try {
        setDepartments(await fetchDepartments());
      } catch { /* fine — Forward will just show empty */ }
    })();
    return () => ac.abort();
  }, [router]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const [rows, cts, allRows] = await Promise.all([
        listTickets(seg),
        fetchCounts(),
        listTickets(""),   // everything, for SLA-breached + resolved-this-week + workload
      ]);
      setTickets(rows);
      setCounts(cts);
      setAllTickets(allRows);
    } catch (e) {
      if (!silent) toast.error("Couldn't load tickets", { description: (e as Error).message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [seg]);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  useEffect(() => {
    if (!ready || detail) return;
    const id = setInterval(() => load(true), REFRESH_MS);
    return () => clearInterval(id);
  }, [ready, detail, load]);

  const open = async (id: number) => {
    try {
      setDetail(await fetchTicket(id));
    } catch (e) {
      toast.error("Couldn't load ticket", { description: (e as Error).message });
    }
  };

  const doLogout = async () => {
    await logout();
    router.replace("/department/login");
  };

  const jumpFromKpi = (segment: string) => {
    if (segment === "__breached") {
      setPriority(""); setQuery("");
      if (!isDesktop) setView("tickets");
      toast.info("Breached tickets are at the top of your list.");
      return;
    }
    setSeg(segment);
    setPriority(""); setQuery("");
    if (!isDesktop) setView("tickets");
  };

  // Breached-first everywhere. Then: In Progress → most recently updated
  // first (ties → higher %); every other segment → newest-created first.
  const sorted = useMemo(() => {
    const ts = (v?: string | null) => (v ? new Date(v).getTime() : 0);
    return [...tickets].sort((a, b) => {
      const aBreached = slaFor(a.created_at, a.priority)?.breached ? 1 : 0;
      const bBreached = slaFor(b.created_at, b.priority)?.breached ? 1 : 0;
      if (aBreached !== bBreached) return bBreached - aBreached;
      if (seg === "in_progress") {
        const byUpdate = ts(b.last_progress_at) - ts(a.last_progress_at);
        if (byUpdate !== 0) return byUpdate;
        return (b.progress_pct ?? 0) - (a.progress_pct ?? 0);
      }
      return ts(b.created_at) - ts(a.created_at);
    });
  }, [tickets, seg]);

  const toAccept = counts.assigned ?? counts.awaiting_department ?? 0;

  // Wait for both the session AND the breakpoint measurement so we never
  // flash the wrong layout.
  if (!ready || isDesktop === null) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      </div>
    );
  }

  const topBar = (
    <DeptTopBar label={label} onRefresh={() => load(true)} refreshing={refreshing} onSignOut={doLogout} />
  );

  // ── Desktop (≥1024px): original full-width workspace ────────────────────────
  if (isDesktop) {
    return (
      <>
        {topBar}
        <main className="min-h-0 flex-1 overflow-hidden">
          <div className="flex h-full flex-col gap-4 px-5 py-4 sm:px-6">
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
              <div className="min-h-0 min-w-0">
                <DesktopTicketList
                  rows={sorted}
                  loading={loading}
                  segment={seg}
                  counts={counts}
                  onOpen={open}
                  onSegmentChange={(s) => { setSeg(s); setPriority(""); setQuery(""); }}
                  query={query}
                  onQuery={setQuery}
                  priority={priority}
                  onPriority={setPriority}
                />
              </div>
              <aside className="min-h-0 space-y-3 overflow-auto">
                <KpiHero counts={counts} allTickets={allTickets} onJump={jumpFromKpi} activeSeg={seg} />
              </aside>
            </div>
          </div>
        </main>

        {detail && (
          <DesktopTicketDetail
            detail={detail}
            departments={departments}
            myDept={myDept}
            onClose={() => setDetail(null)}
            onDone={() => { setDetail(null); load(); }}
          />
        )}
      </>
    );
  }

  // ── Phone / tablet (<1024px): installable PWA ───────────────────────────────
  return (
    <>
      <div className="flex h-full w-full flex-col overflow-hidden">
        {topBar}

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {view === "overview" && (
            <OverviewScreen counts={counts} allTickets={allTickets} onJump={jumpFromKpi} />
          )}
          {view === "tickets" && (
            <div className="flex min-h-0 flex-1 flex-col px-4 py-3 sm:px-6">
              <TicketList
                rows={sorted}
                loading={loading}
                segment={seg}
                counts={counts}
                onOpen={open}
                onSegmentChange={(s) => { setSeg(s); setPriority(""); setQuery(""); }}
                query={query}
                onQuery={setQuery}
                priority={priority}
                onPriority={setPriority}
              />
            </div>
          )}
        </main>

        <BottomNav view={view} toAccept={toAccept} onChange={setView} />
      </div>

      {detail && (
        <TicketDetail
          detail={detail}
          departments={departments}
          myDept={myDept}
          onClose={() => setDetail(null)}
          onDone={() => { setDetail(null); load(); }}
        />
      )}
    </>
  );
}
