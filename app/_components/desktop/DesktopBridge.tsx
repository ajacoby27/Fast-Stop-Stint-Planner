"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import { getDesktop, isOlderVersion, MIN_DESKTOP_VERSION, type DesktopAuth } from "@/app/_lib/desktop";

function toAuth(s: Session): DesktopAuth {
  const name = s.user.user_metadata?.full_name;
  return {
    accessToken: s.access_token,
    userId: s.user.id,
    driverName: typeof name === "string" && name ? name : s.user.email?.split("@")[0] || null,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  };
}

/** Only does anything inside the Fast Stop desktop app: hands the current
 *  session to the uploader and warns when the app is too old. */
export default function DesktopBridge() {
  const t = useT();
  const pathname = usePathname();
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    const d = getDesktop();
    if (d) setOutdated(d.version !== null && isOlderVersion(d.version, MIN_DESKTOP_VERSION));
  }, []);

  useEffect(() => {
    const d = getDesktop();
    if (!d) return;
    const supabase = createClient();
    // The tray window is hidden; auth-js pauses token refresh when the document is hidden.
    void supabase.auth.startAutoRefresh();
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session) void d.setAuth(toAuth(data.session));
      else void d.clearAuth();
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) void d.setAuth(toAuth(session));
      else void d.clearAuth();
    });
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, [pathname]);

  if (!outdated) return null;
  return <div className="bg-amber-900/60 px-4 py-2 text-center text-sm text-amber-100">{t("desktopUpdate")}</div>;
}
