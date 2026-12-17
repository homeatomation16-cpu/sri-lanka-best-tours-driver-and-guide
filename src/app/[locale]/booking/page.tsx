import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckCircle2, MessageCircle } from "lucide-react";
import BookingBox from "@/components/BookingBox";
import { Link } from "@/i18n/navigation";
import { getSiteSettings } from "@/lib/siteSettings";

// General booking request (no specific tour). Kept out of search results (also sent as X-Robots-Tag in next.config.js).
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "booking.page" });
  return { title: t("title"), description: t("intro"), robots: { index: false, follow: true } };
}

export default async function BookingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("booking.page");
  const contact = await getSiteSettings();
  const steps = [t("step1"), t("step2"), t("step3"), t("step4")];

  return (
    <div className="bg-stone-50 px-4 py-10 sm:py-16">
      <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[1fr_minmax(0,28rem)] lg:gap-12">
        <section aria-labelledby="booking-title">
          <h1 id="booking-title" className="font-playfair text-3xl font-bold text-stone-900 sm:text-4xl">{t("title")}</h1>
          <p className="mt-4 text-base leading-relaxed text-stone-700 sm:text-lg">{t("intro")}</p>

          <h2 className="mt-8 text-lg font-semibold text-stone-900">{t("stepsTitle")}</h2>
          <ol className="mt-4 space-y-3">
            {steps.map((step, i) => (
              <li key={i} className="flex gap-3 text-stone-700">
                <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-700 text-sm font-bold text-white">{i + 1}</span>
                <span className="pt-0.5 leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>

          <ul className="mt-8 space-y-2 text-sm">
            <li>
              <Link href="/tours" className="inline-flex items-center gap-2 font-semibold text-orange-800 hover:underline">
                <CheckCircle2 size={16} aria-hidden="true" /> {t("browseTours")}
              </Link>
            </li>
            {contact.whatsappme && (
              <li>
                <a href={contact.whatsappme} target="_blank" rel="noopener noreferrer" data-analytics-location="booking" className="inline-flex items-center gap-2 font-semibold text-emerald-700 hover:underline">
                  <MessageCircle size={16} aria-hidden="true" /> {t("whatsappQuestion")}
                </a>
              </li>
            )}
          </ul>
        </section>

        <section aria-labelledby="booking-form-title" className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8">
          <h2 id="booking-form-title" className="text-xl font-semibold text-stone-900">{t("formTitle")}</h2>
          <BookingBox />
        </section>
      </div>
    </div>
  );
}
