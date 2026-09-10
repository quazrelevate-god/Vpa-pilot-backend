"use client";

import { useState } from "react";
import { Building2, Download, LogOut, RefreshCw } from "lucide-react";
import { useDeptLang } from "../_lib/i18n";
import { cn } from "@/lib/utils";
import InstallDialog from "./InstallDialog";

interface Props {
  label: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  onSignOut: () => void;
}

export default function DeptTopBar({ label, onRefresh, refreshing, onSignOut }: Props) {
  const { lang, setLang, t } = useDeptLang();
  const [installOpen, setInstallOpen] = useState(false);

  return (
    <header className="aurora-header sticky top-0 z-30 flex-shrink-0 border-b border-border pt-[env(safe-area-inset-top)]">
      <div className="flex h-16 items-center gap-2 px-4 sm:h-20 sm:px-6">
        {/* Left — dept identity */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl border border-[#CFE0FB] bg-gradient-to-br from-white to-[#EAF1FE] text-[#1E40AF] shadow-[0_2px_8px_rgba(47,111,237,0.12)]">
            <Building2 className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="type-page-title truncate text-[15px] font-bold text-foreground sm:text-base">{label || "…"}</div>
            <div className="mt-0.5 truncate text-[11px] font-medium text-muted-foreground sm:text-[12px]">
              {t("workspace")}
            </div>
          </div>
        </div>

        {/* Right — language + install + refresh + sign out */}
        <div className="flex flex-shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="flex overflow-hidden rounded-full border border-border bg-card shadow-card">
            <button
              onClick={() => setLang("ta")}
              className={cn(
                "px-2.5 py-1.5 text-[12px] font-semibold transition-colors sm:px-3",
                lang === "ta" ? "bg-brand text-white" : "text-muted-foreground hover:bg-muted",
              )}
            >
              த
            </button>
            <button
              onClick={() => setLang("en")}
              className={cn(
                "px-2.5 py-1.5 text-[12px] font-semibold transition-colors sm:px-3",
                lang === "en" ? "bg-brand text-white" : "text-muted-foreground hover:bg-muted",
              )}
            >
              EN
            </button>
          </div>

          <button
            onClick={() => setInstallOpen(true)}
            title={t("install.cta")}
            aria-label={t("install.cta")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-card transition-colors hover:bg-muted"
          >
            <Download className="h-4 w-4" />
          </button>

          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={refreshing}
              title={t("refresh")}
              aria-label={t("refresh")}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-card transition-colors hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
            </button>
          )}

          {/* inline-flex (not grid) so the icon + label sit in a ROW on sm+;
              icon-only + centered on phones. */}
          <button
            onClick={onSignOut}
            title={t("signOut")}
            aria-label={t("signOut")}
            className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-card text-muted-foreground shadow-card transition-colors hover:bg-muted sm:w-auto sm:px-3 sm:text-sm sm:font-semibold sm:text-foreground"
          >
            <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">{t("signOut")}</span>
          </button>
        </div>
      </div>

      <InstallDialog open={installOpen} onClose={() => setInstallOpen(false)} />
    </header>
  );
}
