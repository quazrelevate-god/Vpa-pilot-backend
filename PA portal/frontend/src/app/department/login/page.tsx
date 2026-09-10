"use client";

// In-scope department login. Lives at /department/login so the installed PWA
// stays inside its /department/ scope (launching to the out-of-scope /login
// would bounce an iOS standalone app back into Safari). Posts to the same
// backend endpoint the unified /login uses for department accounts.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, type Variants } from "framer-motion";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useDeptLang } from "../_lib/i18n";

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.085, delayChildren: 0.04 } },
};
const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } },
};

export default function DepartmentLoginPage() {
  const router = useRouter();
  const { lang, setLang } = useDeptLang();
  const L = (en: string, ta: string) => (lang === "ta" ? ta : en);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const body = new URLSearchParams();
      body.set("username", username.trim());
      body.set("password", password);
      const r = await fetch("/department/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        credentials: "include",
      });
      if (r.ok) {
        router.push("/department");
        router.refresh();
      } else {
        const d = await r.json().catch(() => ({}));
        setError(d.error || L("Invalid username or password.", "தவறான பயனர்பெயர் அல்லது கடவுச்சொல்."));
      }
    } catch {
      setError(L("Network error. Please try again.", "பிணைய பிழை. மீண்டும் முயற்சிக்கவும்."));
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    "h-12 rounded-xl text-base transition-shadow focus-visible:border-[#2F6FED] focus-visible:ring-2 focus-visible:ring-[#2F6FED]/30";

  return (
    <div className="relative h-full overflow-y-auto overflow-x-hidden overscroll-none bg-gradient-to-b from-[#E8F0FB] via-[#F3F5F8] to-[#EDEFF6]">
      {/* ambient drifting glows — span the whole viewport so the login reads
          as a full-bleed screen at any width (previously clipped to a 720px
          band because the layout capped width). */}
      <motion.span aria-hidden
        className="pointer-events-none absolute -left-24 -top-10 h-72 w-72 rounded-full bg-[#94CCEE]/35 blur-3xl sm:h-96 sm:w-96"
        animate={{ y: [0, 22, 0], x: [0, 12, 0], scale: [1, 1.1, 1] }}
        transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }} />
      <motion.span aria-hidden
        className="pointer-events-none absolute -right-28 bottom-6 h-80 w-80 rounded-full bg-[#CBB8F2]/35 blur-3xl sm:h-[26rem] sm:w-[26rem]"
        animate={{ y: [0, -20, 0], x: [0, -10, 0], scale: [1, 1.12, 1] }}
        transition={{ duration: 12, repeat: Infinity, ease: "easeInOut", delay: 1 }} />

      {/* min-h-full + justify-center vertically centers the card when there's
          room, and lets it scroll instead of clipping on short screens
          (landscape phones). */}
      <div className="relative flex min-h-full flex-col justify-center px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(2rem+env(safe-area-inset-top))]">
        <motion.div variants={container} initial="hidden" animate="show"
          className="mx-auto w-full max-w-[420px]">
        {/* Brand — the Nam Kural mark (carries its own navy background). */}
        <motion.div variants={item} className="flex flex-col items-center gap-3 text-center">
          <motion.img
            src="/department/namkural-icon.svg" alt="நம் குரல்"
            className="h-24 w-24 rounded-3xl shadow-xl shadow-[#14233F]/25"
            initial={{ scale: 0.6, rotate: -8, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 320, damping: 18, delay: 0.1 }} />
          <div className="text-[0.95rem] font-bold text-slate-500">
            {L("Department Desk", "துறை மேசை")}
          </div>
        </motion.div>

        {/* Login card */}
        <motion.div variants={item}
          className="mt-8 rounded-3xl border border-white/70 bg-white/80 p-6 shadow-[0_18px_46px_-24px_rgba(28,30,41,0.35)] backdrop-blur-xl">
          <h1 className="text-lg font-extrabold text-slate-900">{L("Sign in", "உள்நுழைக")}</h1>
          <p className="mt-1 text-sm leading-relaxed text-slate-500">
            {L(
              "Work the petitions routed to your department.",
              "உங்கள் துறைக்கு அனுப்பப்பட்ட மனுக்களை நிர்வகிக்கவும்.",
            )}
          </p>

          {/* Language toggle */}
          <div className="mt-4 inline-flex items-center rounded-lg border border-[#E1E5EB] bg-[#EAEEF3] p-0.5">
            {(["en", "ta"] as const).map((l) => (
              <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
                className={cn("rounded-md px-3 py-1 text-xs font-bold transition-colors",
                  lang === l ? "bg-white text-[#21395B] shadow-sm" : "text-[#5A6472]")}>
                {l === "en" ? "EN" : "தமிழ்"}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="mt-4 space-y-4">
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700">
                {error}
              </motion.div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-slate-500">{L("Username", "பயனர்பெயர்")}</Label>
              <Input value={username} autoFocus autoComplete="username" onChange={(e) => setUsername(e.target.value)}
                className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-slate-500">{L("Password", "கடவுச்சொல்")}</Label>
              <Input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)}
                className={inputCls} />
            </div>
            <Button type="submit" disabled={busy || !username || !password}
              className="h-12 w-full gap-2 rounded-xl bg-[#2F6FED] text-base font-bold text-white transition-transform hover:bg-[#2558C4] active:scale-[0.99] disabled:opacity-60">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? L("Signing in…", "உள்நுழைகிறது…") : L("Sign In", "உள்நுழை")}
            </Button>
          </form>
        </motion.div>

        <motion.div variants={item} className="pt-5 text-center text-xs text-slate-400">
          {L("Authorised department staff only.", "அங்கீகரிக்கப்பட்ட துறை ஊழியர்களுக்கு மட்டும்.")}
        </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
