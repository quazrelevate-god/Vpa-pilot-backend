"use client";

import { LayoutDashboard, Ticket } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDeptLang } from "../_lib/i18n";

export type DeptView = "overview" | "tickets";

/**
 * Bottom tab bar for the phone/tablet PWA layout. Desktop (lg+) renders the
 * original full-width workspace instead (no bottom nav), so the parent only
 * mounts this below the lg breakpoint — no responsive hiding needed here.
 */
export default function BottomNav({ view, toAccept, onChange }: {
  view: DeptView;
  toAccept: number;
  onChange: (v: DeptView) => void;
}) {
  const { t } = useDeptLang();
  const items = [
    { key: "overview" as const, label: t("nav.overview"), icon: LayoutDashboard, badge: 0 },
    { key: "tickets"  as const, label: t("nav.tickets"),  icon: Ticket,          badge: toAccept },
  ];
  return (
    <nav
      className="flex shrink-0 border-t border-border bg-card/95 backdrop-blur"
      style={{
        height: "calc(var(--nav-h) + min(env(safe-area-inset-bottom), 8px))",
        paddingBottom: "min(env(safe-area-inset-bottom), 8px)",
      }}
    >
      {items.map((it) => {
        const active = view === it.key;
        const Icon = it.icon;
        return (
          <button
            key={it.key}
            onClick={() => onChange(it.key)}
            className={cn(
              "relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[0.72rem] font-bold transition-colors",
              active ? "text-brand" : "text-muted-foreground",
            )}
          >
            <span className={cn(
              "relative flex h-8 w-14 items-center justify-center rounded-full transition-colors [&_svg]:h-[22px] [&_svg]:w-[22px]",
              active ? "bg-brand/10" : "",
            )}>
              <Icon strokeWidth={1.75} />
              {!!it.badge && (
                <span className="absolute -right-1 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-black leading-[18px] text-white">
                  {it.badge > 99 ? "99+" : it.badge}
                </span>
              )}
            </span>
            <span>{it.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
