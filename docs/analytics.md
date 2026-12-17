# Analytics and Google Ads conversion tracking

## Architecture

One Google tag loader (gtag.js) in the root layout (`src/app/[locale]/layout.tsx`) configures:

- the GA4 web stream `G-CP10MFQMXL` of property 537920779, the one linked to Google Ads (`NEXT_PUBLIC_GA_MEASUREMENT_ID`), and
- Google Ads (`NEXT_PUBLIC_GOOGLE_ADS_ID`, conversion ID `AW-18592242294`).

Google Tag Manager (`GTM-WZFP43TS`) is **no longer loaded** by the site. The container is not deleted.
Its published version 3 held only a Google tag for `G-CP10MFQMXL`, so loading it as well as gtag.js would
duplicate tracking. All logic lives in `src/lib/analytics.ts`; `src/components/AnalyticsClient.tsx`
adds the click listener and the consent banner.

| Event | Sent to | When |
|---|---|---|
| `page_view` | GA4 | By GA4 itself: on page load, and on client-side navigation through the stream's enhanced measurement ("Page changes based on browser history events" must be ON). The site sends no `page_view` of its own. |
| `view_tour` | GA4 | A tour or excursion detail page is shown |
| `booking_start` | GA4 | First edit in a booking form |
| `conversion` → `AW-18592242294/9oArCL77ks4dEPa0vKFF` | Google Ads | Booking inquiry **saved by the server** (form checks + e-mail code + `201` with a booking id). `transaction_id` = booking id; sent once per id. |
| `generate_lead` | GA4 | The same moment as the booking conversion |
| `conversion` → `AW-18592242294/YYaHCLn8ks4dEPa0vKFF` (beacon) | Google Ads | Click on a `wa.me`, `api.whatsapp.com/send` or `whatsapp://send` link (not on staff pages) |
| `whatsapp_click` (`link_location`) | GA4 | The same click |
| `phone_click` (`link_location`) | GA4 | Click on a `tel:` link |
| `contact_inquiry_success` | GA4 | Contact form saved/delivered (server success) |
| `tailor_made_inquiry_success` | GA4 | Tailor-made request saved (server success) |

`link_location` comes from `data-analytics-location` on the link or an ancestor, otherwise header / footer / page type.

## Consent and privacy

- Consent Mode v2: ads and analytics storage are **denied by default in the EEA, UK and Switzerland** and granted
  elsewhere. The banner (Accept / Reject) stores the choice in `localStorage.sl_consent`. "Cookie settings" in the
  footer reopens it.
- Reject, Do Not Track or Global Privacy Control: gtag.js is not loaded and no events are sent.
- `page_location` / `page_referrer` lose query parameters such as `token`, `email`, `phone` and `code`, and any
  value containing an e-mail address. Campaign parameters (`utm_*`, `gclid`, `gbraid`, `wbraid`) stay.
- Event parameters are filtered: no names, e-mail addresses, phone numbers, notes, OTPs or tokens.
- Staff pages (`/admin`, `/login`) are not tracked.
- Enhanced conversions / user-provided data collection are **not** enabled by the code.

## Environment variables (Vercel → Project → Settings → Environment Variables, Production)

```
NEXT_PUBLIC_GA_MEASUREMENT_ID=G-CP10MFQMXL
NEXT_PUBLIC_GOOGLE_ADS_ID=AW-18592242294
NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL=9oArCL77ks4dEPa0vKFF
NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL=YYaHCLn8ks4dEPa0vKFF
```

They are inlined at build time: **redeploy** after changing them. `NEXT_PUBLIC_GTM_ID` is not used.

## Admin settings to check (not changed by the code)

1. `G-CP10MFQMXL` belongs to property 537920779 (confirmed by the owner). `G-62T0D6J38X`, which the old build loaded
   directly, no longer receives data from the site; keep that property for its history.
2. That stream → Enhanced measurement: "Page changes based on browser history events" ON; "Form interactions" OFF is
   recommended (the site sends its own lead events).
3. That stream → Configure tag settings → Redact data: e-mail redaction ON; add query parameters
   `token,email,phone,code,otp`.
4. Google tag settings → turn **off** "Automatic detection of user-provided data" (it is ON in the GTM container's
   Google tag) unless enhanced conversions have been approved.
5. `ads_conversion_Tours_1`, `ads_conversion_Contact_Us_1`, `ads_conversion_About_Us_1`, `ads_conversion_Booking_1`
   are not sent by the site code or the GTM container, so they come from GA4 "Create event" rules or Google Ads goals.
   Check what triggers them. If they fire on page views, they count visits as leads: make them secondary (Google Ads)
   or remove the key-event flag (GA4). Keep "Booking Inquiry Submitted" and "WhatsApp Click" as the goals that matter.

## Rollback

Revert the commit and redeploy (or promote the previous production deployment in Vercel). The old build loads
GTM-WZFP43TS and G-62T0D6J38X directly and needs no environment variables.

## Production check (after deploying)

Tag Assistant: one `gtag/js` request, no `gtm.js`, destinations = the GA4 ID + `AW-18592242294`. GA4 Realtime /
DebugView: one `page_view` per navigation; `whatsapp_click` on a WhatsApp click. Ads → Goals → Conversions →
diagnostics: tag active for both actions. A test click that did not come from an ad is **not** an Ads conversion.
