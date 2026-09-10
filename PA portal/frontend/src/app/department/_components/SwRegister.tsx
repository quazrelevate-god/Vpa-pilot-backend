"use client";

import { useEffect } from "react";

// Registers the department service worker (cache-first shell, network-only for
// the /department/api/* calls). Scope is `/department/` — the maximum default
// scope for a SW file served at /department/sw.js. A wider scope would need a
// Service-Worker-Allowed header, which Next.js doesn't set for /public files,
// so the browser would silently reject it.
//
// The trailing slash on scope means the SW controls `/department/` and below,
// which is why the manifest's start_url is `/department/` — iOS launches the
// PWA at a URL under scope so navigator.serviceWorker.ready resolves.
//
// Registration failures surface via console.error (not a silent .catch) so an
// iOS-specific failure (bad MIME, HTTPS, cross-origin, quota) is diagnosable.
export default function SwRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onLoad = () => {
      navigator.serviceWorker
        .register("/department/sw.js", { scope: "/department/" })
        .catch((err) => {
          // eslint-disable-next-line no-console
          console.error("[department] SW registration failed:", err);
        });
    };
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad);
    return () => window.removeEventListener("load", onLoad);
  }, []);
  return null;
}
