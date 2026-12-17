"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  CONSENT_EVENT,
  getConsent,
  installClickTracking,
  OPEN_CONSENT_EVENT,
  setConsent,
  UNTRACKED_PATH,
} from "@/lib/analytics";

// Consent as an external store: re-read when the visitor chooses (this tab) or in another tab.
function subscribe(onChange: () => void) {
  window.addEventListener(CONSENT_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CONSENT_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
// On the server and during hydration the banner is hidden ("denied" here only means "do not show").
const serverConsent = () => "denied" as const;

/**
 * Browser side of analytics: one delegated listener for WhatsApp / phone link clicks, and the cookie
 * consent banner (Accept / Reject). Renders nothing on the server, so there is no hydration mismatch.
 */
export default function AnalyticsClient({ enabled }: { enabled: boolean }) {
  const t = useTranslations("consent");
  const pathname = usePathname() || "";
  // Do Not Track / Global Privacy Control count as "reject", so the banner is not shown for them.
  const consent = useSyncExternalStore(subscribe, () => getConsent(), serverConsent);
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    installClickTracking();
    const reopen = () => setReopened(true);
    window.addEventListener(OPEN_CONSENT_EVENT, reopen);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, reopen);
  }, [enabled]);

  const open = consent === "unset" || reopened;
  if (!enabled || !open || UNTRACKED_PATH.test(pathname)) return null;

  const choose = (choice: "granted" | "denied") => {
    setReopened(false);
    setConsent(choice);
  };

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="consent-title"
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-700 shadow-2xl sm:bottom-6 sm:p-5 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
    >
      <h2 id="consent-title" className="font-semibold text-stone-900 dark:text-white">{t("title")}</h2>
      <p className="mt-1.5 leading-relaxed">
        {t("message")}{" "}
        <Link href="/cookie-policy" className="font-semibold text-orange-700 underline dark:text-orange-400">{t("policy")}</Link>
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => choose("denied")} className="min-h-11 rounded-full border border-stone-300 px-5 font-semibold hover:bg-stone-100 dark:border-stone-600 dark:hover:bg-stone-800">
          {t("reject")}
        </button>
        <button type="button" onClick={() => choose("granted")} className="min-h-11 rounded-full bg-orange-700 px-5 font-semibold text-white hover:bg-orange-600">
          {t("accept")}
        </button>
      </div>
    </section>
  );
}

/** Footer link that opens the banner again so a visitor can change their choice. */
export function ConsentSettingsButton({ className }: { className?: string }) {
  const t = useTranslations("consent");
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))}>
      {t("settings")}
    </button>
  );
}
