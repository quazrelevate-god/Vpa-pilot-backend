import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui/sonner";
import { DeptLangProvider } from "./_lib/i18n";
import SwRegister from "./_components/SwRegister";

export const metadata: Metadata = {
  title: "Manu — Department Desk",
  description: "Accept, work, forward and resolve the petitions routed to your department.",
  manifest: "/department/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Dept Desk",
  },
  icons: {
    apple: "/department/apple-touch-icon.png",
    icon: "/department/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#14233F",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function DeptLayout({ children }: { children: React.ReactNode }) {
  return (
    <DeptLangProvider>
      {/* Lock html + body to the visible viewport so the fixed app shell never
          leaves an iOS gray strip below the nav (dvh alone falls short on some
          Safari builds — the fallback ladder + h-full wrapper is the reliable
          combination). overflow-hidden kills page scroll; only inner regions
          scroll. overscroll-behavior:none kills the rubber-band. Scoped to
          /department because the style tag mounts with this layout. */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
            html,body{
              height:100%;
              height:-webkit-fill-available;
              height:100dvh;
              margin:0;
              overflow:hidden;
              overscroll-behavior:none;
            }
          `,
        }}
      />
      {/* Full-bleed shell. The width cap lives on the app column inside
          page.tsx (so the app is a centered column on desktop) — NOT here,
          so the login can render edge-to-edge and center properly on any
          screen instead of being clipped into a 720px band. */}
      <div className="flex h-full flex-col overflow-hidden bg-background text-foreground [--nav-h:60px]">
        {children}
        <Toaster />
      </div>
      <SwRegister />
    </DeptLangProvider>
  );
}
