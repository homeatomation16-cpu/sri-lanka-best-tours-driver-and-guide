// Central analytics for GA4 + Google Ads (one gtag.js loader, Consent Mode v2).
//
// Rules this module enforces:
// - Tags are configured once, by the bootstrap script in the root layout (see buildBootstrapScript).
//   GA4 sends its own page_view on load and on client-side navigation (enhanced measurement,
//   browser-history events), so nothing here sends page_view: that keeps one page_view per navigation.
// - Every call is safe on the server, with tracking IDs missing, or with gtag blocked: it does nothing.
// - Nothing personal is sent: event parameters go through sanitizeParams() and URLs through sanitizeUrl().
// - A booking conversion needs a server-confirmed reference and is sent once per reference.
// - Explicit refusal (banner), Do Not Track and Global Privacy Control stop all events and the loader.
//
// Plain TypeScript without framework imports so `node --test` can load it directly.

export type AnalyticsConfig = {
  gaId: string;
  adsId: string;
  bookingLabel: string;
  whatsappLabel: string;
};

export type ConsentChoice = "granted" | "denied";
export type ConsentState = ConsentChoice | "unset";

type Gtag = (...args: unknown[]) => void;
type AnalyticsWindow = {
  gtag?: Gtag;
  dataLayer?: unknown[];
  location?: { pathname?: string; href?: string };
  localStorage?: Storage;
  navigator?: { doNotTrack?: string | null; globalPrivacyControl?: boolean };
  doNotTrack?: string | null;
  __slAnalytics?: { load?: () => void; loaded?: boolean };
  __slClickTracking?: boolean;
  addEventListener?: (type: string, listener: (e: unknown) => void, capture?: boolean) => void;
  document?: { addEventListener: (type: string, listener: (e: unknown) => void, capture?: boolean) => void };
  dispatchEvent?: (e: Event) => boolean;
};

const GA_ID = /^G-[A-Z0-9]{6,12}$/;
const ADS_ID = /^AW-\d{6,15}$/;
const LABEL = /^[A-Za-z0-9_-]{6,40}$/;

export const CONSENT_KEY = "sl_consent";
export const CONSENT_EVENT = "sl:consent";
export const OPEN_CONSENT_EVENT = "sl:open-consent";
const REPORTED_KEY = "sl_reported_inquiries";

/** Pages that are never tracked (staff area, sign-in), with or without a locale prefix. */
export const UNTRACKED_PATH = /^\/([a-z]{2}\/)?(admin|login)(\/|$)/;

/** Where an intentional contact click happened (GA4 parameter values; nothing free-form). */
export const LINK_LOCATIONS = [
  "header", "navbar_menu", "floating_button", "footer", "trust_bar", "tour_details", "contact",
  "booking", "home_contact", "legal_page", "destination", "excursion", "page",
] as const;
export type LinkLocation = (typeof LINK_LOCATIONS)[number];

/* ---------------------------------------------------------------- configuration */

const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * Reads and validates the public tracking IDs. Invalid or missing values become "" (that part is off).
 * The NEXT_PUBLIC_* names are written out in full so Next.js inlines them into the browser bundle.
 */
export function readAnalyticsConfig(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_GA_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
    NEXT_PUBLIC_GOOGLE_ADS_ID: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
    NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL: process.env.NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL,
    NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL: process.env.NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL,
  },
): AnalyticsConfig {
  const gaId = clean(env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
  const adsId = clean(env.NEXT_PUBLIC_GOOGLE_ADS_ID);
  const bookingLabel = clean(env.NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL);
  const whatsappLabel = clean(env.NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL);
  const ads = ADS_ID.test(adsId) ? adsId : "";
  return {
    gaId: GA_ID.test(gaId) ? gaId : "",
    adsId: ads,
    bookingLabel: ads && LABEL.test(bookingLabel) ? bookingLabel : "",
    whatsappLabel: ads && LABEL.test(whatsappLabel) ? whatsappLabel : "",
  };
}

/** Human-readable problems with the configuration (for build logs; never thrown). */
export function analyticsConfigProblems(env: Record<string, string | undefined>): string[] {
  const config = readAnalyticsConfig(env);
  const problems: string[] = [];
  const check = (name: string, raw: string | undefined, ok: boolean, format: string) => {
    if (!clean(raw)) problems.push(`${name} is not set`);
    else if (!ok) problems.push(`${name} must look like ${format}`);
  };
  check("NEXT_PUBLIC_GA_MEASUREMENT_ID", env.NEXT_PUBLIC_GA_MEASUREMENT_ID, Boolean(config.gaId), "G-XXXXXXXXXX");
  check("NEXT_PUBLIC_GOOGLE_ADS_ID", env.NEXT_PUBLIC_GOOGLE_ADS_ID, Boolean(config.adsId), "AW-123456789");
  check("NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL", env.NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL, Boolean(config.bookingLabel), "a conversion label (and a valid Ads ID)");
  check("NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL", env.NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL, Boolean(config.whatsappLabel), "a conversion label (and a valid Ads ID)");
  return problems;
}

/* ---------------------------------------------------------------- privacy */

const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_LIKE = /\+?\d[\d\s().-]{6,}\d/;

/**
 * Removes query parameters that may carry personal data or secrets (tokens, e-mail addresses, phone numbers...) and the URL fragment.
 * Campaign parameters (utm_*, gclid, gbraid, wbraid) are kept for attribution.
 * Self-contained on purpose: its source is also inlined into the bootstrap script.
 */
export function sanitizeUrl(input: string): string {
  if (!input) return "";
  try {
    const url = new URL(input);
    const remove: string[] = [];
    url.searchParams.forEach((value, key) => {
      if (/^(token|code|otp|proof|email|e-mail|mail|phone|tel|mobile|whatsapp|name|first_?name|last_?name|password|pass|pwd|secret|key|auth|session|sid|passport|address|reset|verify|verification)$/i.test(key)
        || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(value) || /[^\s@]+%40[^\s@]+/i.test(value)) remove.push(key);
    });
    remove.forEach((key) => url.searchParams.delete(key));
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

/** Parameter names that are never sent, whatever their value. */
const BLOCKED_PARAM = /name|email|e_mail|phone|tel|mobile|whatsapp|passport|note|message|otp|code|token|proof|address|pickup|password/i;
/** Parameter names that are allowed to look like identifiers (they are checked by format, not by name). */
const ALLOWED_ID_PARAM = new Set(["send_to", "transaction_id"]);

/** Keeps only short, non-personal values. Exported for tests. */
export function sanitizeParams(params: Record<string, unknown> = {}): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) continue;
    if (BLOCKED_PARAM.test(key) && !ALLOWED_ID_PARAM.has(key)) continue;
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "string") {
      const text = value.trim().slice(0, 100);
      if (!text || EMAIL_LIKE.test(text) || (PHONE_LIKE.test(text) && !ALLOWED_ID_PARAM.has(key))) continue;
      out[key] = text;
    }
  }
  return out;
}

/* ---------------------------------------------------------------- browser state */

function win(): AnalyticsWindow | undefined {
  return typeof window === "undefined" ? undefined : (window as unknown as AnalyticsWindow);
}

function storage(w: AnalyticsWindow | undefined): Storage | undefined {
  try {
    return w?.localStorage ?? undefined;
  } catch {
    return undefined; // storage blocked (Safari private mode, sandboxed iframes)
  }
}

/** Do Not Track or Global Privacy Control is switched on in the browser. */
export function privacySignalOn(w: AnalyticsWindow | undefined = win()): boolean {
  if (!w) return false;
  const nav = w.navigator;
  return nav?.globalPrivacyControl === true || nav?.doNotTrack === "1" || nav?.doNotTrack === "yes" || w.doNotTrack === "1";
}

export function getConsent(w: AnalyticsWindow | undefined = win()): ConsentState {
  if (!w) return "unset";
  if (privacySignalOn(w)) return "denied";
  try {
    const value = storage(w)?.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : "unset";
  } catch {
    return "unset";
  }
}

const consentFields = (choice: ConsentChoice) => ({
  ad_storage: choice,
  ad_user_data: choice,
  ad_personalization: choice,
  analytics_storage: choice,
});

/** Stores the visitor's choice, tells Google about it and loads the tags after an "accept". */
export function setConsent(choice: ConsentChoice, w: AnalyticsWindow | undefined = win()): void {
  if (!w) return;
  const effective: ConsentChoice = privacySignalOn(w) ? "denied" : choice;
  try {
    storage(w)?.setItem(CONSENT_KEY, effective);
  } catch {}
  try {
    w.gtag?.("consent", "update", consentFields(effective));
    if (effective === "granted") w.__slAnalytics?.load?.();
    w.dispatchEvent?.(new CustomEvent(CONSENT_EVENT, { detail: effective }));
  } catch {}
}

/** Loads the tags if the visitor has not refused them (no-op when already loaded or not configured). */
export function initializeAnalytics(w: AnalyticsWindow | undefined = win()): void {
  if (!w || getConsent(w) === "denied") return;
  try {
    w.__slAnalytics?.load?.();
  } catch {}
}

function untrackedPage(w: AnalyticsWindow): boolean {
  return UNTRACKED_PATH.test(w.location?.pathname || "");
}

/** Sends one event through gtag. Never throws; returns whether it was handed to gtag. */
function send(name: string, params: Record<string, unknown>, w: AnalyticsWindow | undefined = win()): boolean {
  if (!w || typeof w.gtag !== "function" || getConsent(w) === "denied" || untrackedPage(w)) return false;
  try {
    w.gtag("event", name, sanitizeParams(params));
    return true;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------- events */

/** Prevents the same event being sent twice within a short window (double clicks, React re-mounts). */
const recent = new Map<string, number>();
function once(key: string, windowMs: number): boolean {
  const now = Date.now();
  const last = recent.get(key);
  if (last !== undefined && now - last < windowMs) return false;
  recent.set(key, now);
  if (recent.size > 200) recent.delete(recent.keys().next().value as string);
  return true;
}

/** Test helper: forget the short-term duplicate guard. */
export function resetAnalyticsMemory(): void {
  recent.clear();
}

export function trackTourView(
  tour: { tourId?: string; tourType?: "tour" | "excursion" | "destination" | "vehicle" },
  config: AnalyticsConfig = readAnalyticsConfig(),
  w: AnalyticsWindow | undefined = win(),
): boolean {
  const id = clean(tour.tourId).slice(0, 80);
  if (!config.gaId || !id || !once(`view:${tour.tourType}:${id}`, 2000)) return false;
  return send("view_tour", { send_to: config.gaId, tour_id: id, tour_type: tour.tourType || "tour" }, w);
}

/** The visitor started filling in a booking form (once per form). */
export function trackBookingStart(
  details: { tourId?: string; bookingType: string },
  config: AnalyticsConfig = readAnalyticsConfig(),
  w: AnalyticsWindow | undefined = win(),
): boolean {
  if (!config.gaId || !once(`booking_start:${details.bookingType}:${details.tourId || ""}`, 30 * 60 * 1000)) return false;
  return send("booking_start", { send_to: config.gaId, booking_type: details.bookingType, tour_id: clean(details.tourId).slice(0, 80) }, w);
}

/** Server reference from a booking response, or "" when the booking was not created. */
export function bookingReferenceFrom(status: number, data: unknown): string {
  if (status < 200 || status >= 300 || !data || typeof data !== "object") return "";
  const body = data as { success?: unknown; id?: unknown };
  if (body.success !== true) return "";
  const id = typeof body.id === "string" ? body.id.trim() : "";
  return /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : "";
}

function alreadyReported(reference: string, w: AnalyticsWindow): boolean {
  try {
    const list = JSON.parse(storage(w)?.getItem(REPORTED_KEY) || "[]");
    return Array.isArray(list) && list.includes(reference);
  } catch {
    return false;
  }
}

function rememberReported(reference: string, w: AnalyticsWindow): void {
  try {
    const raw = JSON.parse(storage(w)?.getItem(REPORTED_KEY) || "[]");
    const list = Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
    list.push(reference);
    storage(w)?.setItem(REPORTED_KEY, JSON.stringify(list.slice(-50)));
  } catch {}
}

/**
 * A booking inquiry the server saved (after form checks and the e-mail code). Sends the Google Ads
 * "Booking Inquiry Submitted" conversion and the GA4 generate_lead event, once per reference.
 * An inquiry is a lead, not a purchase: no purchase event and no revenue value is sent.
 */
export function trackBookingInquiry(
  details: { reference: string; bookingType: string; tourId?: string },
  config: AnalyticsConfig = readAnalyticsConfig(),
  w: AnalyticsWindow | undefined = win(),
): boolean {
  const reference = clean(details.reference);
  if (!w || !/^[A-Za-z0-9_-]{6,64}$/.test(reference)) return false;
  if (alreadyReported(reference, w) || !once(`lead:${reference}`, 24 * 60 * 60 * 1000)) return false;
  if (getConsent(w) === "denied" || typeof w.gtag !== "function") return false;
  let sent = false;
  if (config.adsId && config.bookingLabel) {
    sent = send("conversion", { send_to: `${config.adsId}/${config.bookingLabel}`, transaction_id: reference }, w) || sent;
  }
  if (config.gaId) {
    sent = send("generate_lead", {
      send_to: config.gaId,
      lead_type: "booking_inquiry",
      booking_type: details.bookingType,
      tour_id: clean(details.tourId).slice(0, 80),
      transaction_id: reference,
    }, w) || sent;
  }
  if (sent) rememberReported(reference, w);
  return sent;
}

/** An intentional click on a WhatsApp chat link: an engagement, not a confirmed booking. */
export function trackWhatsAppClick(
  location: LinkLocation,
  config: AnalyticsConfig = readAnalyticsConfig(),
  w: AnalyticsWindow | undefined = win(),
): boolean {
  if (!once(`whatsapp:${location}`, 1000)) return false;
  let sent = false;
  if (config.adsId && config.whatsappLabel) {
    sent = send("conversion", { send_to: `${config.adsId}/${config.whatsappLabel}`, transport_type: "beacon" }, w) || sent;
  }
  if (config.gaId) sent = send("whatsapp_click", { send_to: config.gaId, link_location: location, transport_type: "beacon" }, w) || sent;
  return sent;
}

export function trackPhoneClick(location: LinkLocation, config: AnalyticsConfig = readAnalyticsConfig(), w: AnalyticsWindow | undefined = win()): boolean {
  if (!config.gaId || !once(`phone:${location}`, 1000)) return false;
  return send("phone_click", { send_to: config.gaId, link_location: location, transport_type: "beacon" }, w);
}

/** The contact form message was saved or delivered (server answered success). */
export function trackContactInquiry(formLocation: "contact_page" | "home", config: AnalyticsConfig = readAnalyticsConfig(), w: AnalyticsWindow | undefined = win()): boolean {
  if (!config.gaId || !once(`contact:${formLocation}`, 3000)) return false;
  return send("contact_inquiry_success", { send_to: config.gaId, form_location: formLocation }, w);
}

/** The tailor-made request was saved (server answered success). */
export function trackTailorMadeInquiry(config: AnalyticsConfig = readAnalyticsConfig(), w: AnalyticsWindow | undefined = win()): boolean {
  if (!config.gaId || !once("tailor_made", 3000)) return false;
  return send("tailor_made_inquiry_success", { send_to: config.gaId }, w);
}

/* ---------------------------------------------------------------- link clicks */

export type ContactLinkKind = "whatsapp" | "phone" | null;

/** WhatsApp chat links (wa.me, api.whatsapp.com/send, whatsapp://send) and tel: links. */
export function classifyContactHref(href: string | null | undefined): ContactLinkKind {
  const value = clean(href);
  if (!value) return null;
  if (/^tel:/i.test(value)) return "phone";
  if (/^whatsapp:\/\/send/i.test(value)) return "whatsapp";
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "wa.me") return url.pathname.length > 1 ? "whatsapp" : null;
    if ((host === "api.whatsapp.com" || host === "web.whatsapp.com") && /^\/send\/?$/.test(url.pathname)) return "whatsapp";
  } catch {}
  return null;
}

type ClickTarget = { closest?: (selector: string) => ElementLike | null };
type ElementLike = { getAttribute: (name: string) => string | null; closest: (selector: string) => ElementLike | null };

/** Where on the page a link sits: an explicit data-analytics-location, else the header/footer, else the page type. */
export function linkLocation(link: ElementLike, pathname: string): LinkLocation {
  const marked = link.closest("[data-analytics-location]")?.getAttribute("data-analytics-location");
  if (marked && (LINK_LOCATIONS as readonly string[]).includes(marked)) return marked as LinkLocation;
  if (link.closest("header")) return "header";
  if (link.closest("footer")) return "footer";
  const path = pathname.replace(/^\/[a-z]{2}(?=\/|$)/, "") || "/";
  if (/^\/(tours)\//.test(path)) return "tour_details";
  if (/^\/excursions\//.test(path)) return "excursion";
  if (/^\/destinations\//.test(path)) return "destination";
  if (/^\/contact/.test(path)) return "contact";
  if (/^\/booking/.test(path)) return "booking";
  if (path === "/") return "home_contact";
  return "page";
}

/** Document click listener: reports WhatsApp and phone link clicks, never blocks the navigation. */
export function handleContactClick(event: { target?: unknown; button?: number }, w: AnalyticsWindow | undefined = win()): ContactLinkKind {
  try {
    if (!w || (event.button !== undefined && event.button > 1)) return null;
    const pathname = w.location?.pathname || "";
    if (UNTRACKED_PATH.test(pathname)) return null; // staff contacting customers is not a lead
    const target = event.target as ClickTarget | null;
    const link = target?.closest?.("a[href]");
    if (!link) return null;
    const kind = classifyContactHref(link.getAttribute("href"));
    if (kind === "whatsapp") trackWhatsAppClick(linkLocation(link, pathname), readAnalyticsConfig(), w);
    else if (kind === "phone") trackPhoneClick(linkLocation(link, pathname), readAnalyticsConfig(), w);
    return kind;
  } catch {
    return null;
  }
}

/** Installs the click listener once per page (safe to call on every render). */
export function installClickTracking(w: AnalyticsWindow | undefined = win()): void {
  if (!w?.document || w.__slClickTracking) return;
  w.__slClickTracking = true;
  const listener = (e: unknown) => handleContactClick(e as { target?: unknown; button?: number }, w);
  w.document.addEventListener("click", listener, true);
  w.document.addEventListener("auxclick", listener, true); // middle-click "open in new tab"
}

/* ---------------------------------------------------------------- bootstrap */

/** EEA, UK and Switzerland: analytics and ads storage stay off until the visitor accepts. */
export const CONSENT_REQUIRED_REGIONS = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "GB", "CH",
];

/**
 * Inline script for the root layout: dataLayer + gtag stub, Consent Mode defaults, the visitor's stored
 * choice, then one gtag.js loader configuring GA4 and Google Ads. Returns "" when no ID is configured.
 */
export function buildBootstrapScript(config: AnalyticsConfig): string {
  const loaderId = config.gaId || config.adsId;
  if (!loaderId) return "";
  const json = JSON.stringify;
  return `(function(w,d){
if(w.__slAnalytics)return;
var sanitizeUrl=${sanitizeUrl.toString()};
w.dataLayer=w.dataLayer||[];
w.gtag=w.gtag||function(){w.dataLayer.push(arguments);};
var gtag=w.gtag,nav=w.navigator||{};
var signal=nav.globalPrivacyControl===true||nav.doNotTrack==="1"||nav.doNotTrack==="yes"||w.doNotTrack==="1";
var stored=null;try{stored=w.localStorage.getItem(${json(CONSENT_KEY)});}catch(e){}
var off={ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",analytics_storage:"denied"};
var on={ad_storage:"granted",ad_user_data:"granted",ad_personalization:"granted",analytics_storage:"granted"};
if(signal){gtag("consent","default",off);}
else{
gtag("consent","default",Object.assign({region:${json(CONSENT_REQUIRED_REGIONS)},wait_for_update:500},off));
gtag("consent","default",on);
if(stored==="granted"||stored==="denied")gtag("consent","update",stored==="granted"?on:off);
}
gtag("set","ads_data_redaction",true);
var state=w.__slAnalytics={loaded:false,load:function(){
if(state.loaded)return;
if(${UNTRACKED_PATH.toString()}.test(w.location.pathname))return;
state.loaded=true;
var s=d.createElement("script");s.async=true;s.src="https://www.googletagmanager.com/gtag/js?id="+encodeURIComponent(${json(loaderId)});
d.head.appendChild(s);
gtag("js",new Date());
var page={page_location:sanitizeUrl(w.location.href),page_referrer:sanitizeUrl(d.referrer)};
${config.gaId ? `gtag("config",${json(config.gaId)},page);` : ""}
${config.adsId ? `gtag("config",${json(config.adsId)},page);` : ""}
}};
if(!signal&&stored!=="denied")state.load();
})(window,document);`;
}
