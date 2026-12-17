// GA4 + Google Ads tracking: conversions only after a server-confirmed booking, once per reference;
// WhatsApp / phone clicks; consent (banner, Do Not Track, Global Privacy Control); no personal data;
// one tag loader. Google's gtag is replaced by a recorder, so nothing is sent anywhere.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const ENV = {
  NEXT_PUBLIC_GA_MEASUREMENT_ID: 'G-TEST123456',
  NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-18592242294',
  NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL: '9oArCL77ks4dEPa0vKFF',
  NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL: 'YYaHCLn8ks4dEPa0vKFF',
};
Object.assign(process.env, ENV);

const A = await import('../src/lib/analytics.ts');
const CONFIG = A.readAnalyticsConfig(ENV);
const BOOKING_SEND_TO = 'AW-18592242294/9oArCL77ks4dEPa0vKFF';
const WHATSAPP_SEND_TO = 'AW-18592242294/YYaHCLn8ks4dEPa0vKFF';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  };
}

/** A fake browser window whose gtag records every call. */
function fakeWindow({ path = '/', stored = {}, dnt, gpc } = {}) {
  const calls = [];
  const listeners = [];
  return {
    calls,
    listeners,
    gtag: (...args) => calls.push(args),
    location: { pathname: path, href: `https://www.example.com${path}` },
    localStorage: memoryStorage(stored),
    navigator: { doNotTrack: dnt, globalPrivacyControl: gpc },
    dispatchEvent: () => true,
    document: { addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }) },
    events: (name) => calls.filter((c) => c[0] === 'event' && c[1] === name),
  };
}

/** A fake <a href> element nested in optional ancestors (tag names or [data-analytics-location=..]). */
function fakeLink(href, ancestors = []) {
  const link = {
    getAttribute: (n) => (n === 'href' ? href : null),
    closest(selector) {
      if (selector === 'a[href]') return link;
      if (selector === '[data-analytics-location]') {
        const marked = ancestors.find((a) => a.location);
        return marked ? { getAttribute: () => marked.location, closest: () => null } : null;
      }
      return ancestors.some((a) => a.tag === selector) ? link : null;
    },
  };
  return { target: { closest: (s) => link.closest(s) }, button: 0 };
}

beforeEach(() => A.resetAnalyticsMemory());

/* ------------------------------------------------------------ booking conversion */

test('1+2. a server-confirmed booking sends exactly one Ads conversion and one GA4 generate_lead', () => {
  const w = fakeWindow({ path: '/tours/classic' });
  const ref = A.bookingReferenceFrom(201, { success: true, id: '6762f0c2a1b2c3d4e5f60718' });
  assert.equal(ref, '6762f0c2a1b2c3d4e5f60718');
  assert.equal(A.trackBookingInquiry({ reference: ref, bookingType: 'Tour', tourId: 'classic' }, CONFIG, w), true);

  const conversions = w.events('conversion');
  assert.equal(conversions.length, 1);
  assert.deepEqual(conversions[0][2], { send_to: BOOKING_SEND_TO, transaction_id: ref });
  const leads = w.events('generate_lead');
  assert.equal(leads.length, 1);
  assert.equal(leads[0][2].send_to, 'G-TEST123456');
  assert.equal(leads[0][2].lead_type, 'booking_inquiry');
  assert.equal(w.events('purchase').length, 0, 'an inquiry is not a purchase');
  assert.equal('value' in leads[0][2], false, 'no revenue value for an inquiry');
});

test('3. failed, rejected or incomplete booking responses give no reference (so no conversion)', () => {
  assert.equal(A.bookingReferenceFrom(500, { error: 'Server error' }), '');
  assert.equal(A.bookingReferenceFrom(409, { error: 'priceChanged' }), '');
  assert.equal(A.bookingReferenceFrom(403, { error: 'emailNotVerified' }), '');
  assert.equal(A.bookingReferenceFrom(400, { error: 'invalid' }), '');
  assert.equal(A.bookingReferenceFrom(429, { error: 'Too many requests' }), '');
  assert.equal(A.bookingReferenceFrom(201, { success: false, id: 'abcdef123456' }), '');
  assert.equal(A.bookingReferenceFrom(201, { success: true }), '', 'success without a reference');
  assert.equal(A.bookingReferenceFrom(201, { success: true, id: '<script>' }), '');
  assert.equal(A.bookingReferenceFrom(201, null), '');
  const w = fakeWindow();
  assert.equal(A.trackBookingInquiry({ reference: '', bookingType: 'Tour' }, CONFIG, w), false);
  assert.equal(w.calls.length, 0);
});

test('4+5+6. requesting a code, a wrong code, opening the page and starting the form send no conversion', () => {
  const w = fakeWindow({ path: '/booking' });
  globalThis.window = w;
  try {
    A.trackBookingStart({ bookingType: 'Request' });
    A.trackBookingStart({ bookingType: 'Request' }); // every keystroke calls it; only the first counts
    A.trackTourView({ tourId: 'classic', tourType: 'tour' });
  } finally {
    delete globalThis.window;
  }
  assert.equal(w.events('booking_start').length, 1);
  assert.equal(w.events('booking_start')[0][2].send_to, 'G-TEST123456', 'GA4 only, not sent to Google Ads');
  assert.equal(w.events('view_tour')[0][2].send_to, 'G-TEST123456');
  assert.equal(w.events('conversion').length, 0);
  assert.equal(w.events('generate_lead').length, 0);
});

test('7. duplicate submissions of one booking send one conversion', () => {
  const w = fakeWindow();
  const details = { reference: 'abc123def456', bookingType: 'Vehicle' };
  A.trackBookingInquiry(details, CONFIG, w);
  A.trackBookingInquiry(details, CONFIG, w);
  A.trackBookingInquiry(details, CONFIG, w);
  assert.equal(w.events('conversion').length, 1);
  assert.equal(w.events('generate_lead').length, 1);
});

test('8. a reload of the confirmation does not repeat the conversion (reference remembered in storage)', () => {
  const w = fakeWindow();
  A.trackBookingInquiry({ reference: 'ref000111222', bookingType: 'Tour' }, CONFIG, w);
  A.resetAnalyticsMemory(); // new page load: in-memory guard is gone, storage stays
  const reloaded = { ...fakeWindow(), localStorage: w.localStorage };
  reloaded.events = (n) => reloaded.calls.filter((c) => c[0] === 'event' && c[1] === n);
  assert.equal(A.trackBookingInquiry({ reference: 'ref000111222', bookingType: 'Tour' }, CONFIG, reloaded), false);
  assert.equal(reloaded.calls.length, 0);
});

/* ------------------------------------------------------------ WhatsApp and phone links */

test('9. WhatsApp link clicks send the WhatsApp conversion (beacon) and whatsapp_click with a safe location', () => {
  for (const [href, ancestors, location] of [
    ['https://wa.me/94760195005', [{ location: 'floating_button' }], 'floating_button'],
    ['https://api.whatsapp.com/send?phone=94760195005', [{ tag: 'footer' }], 'footer'],
    ['https://wa.me/+94760195005?text=Hello', [{ tag: 'header' }], 'header'],
    ['whatsapp://send?phone=94760195005', [], 'contact'],
  ]) {
    A.resetAnalyticsMemory();
    const w = fakeWindow({ path: '/de/contact' });
    assert.equal(A.handleContactClick(fakeLink(href, ancestors), w), 'whatsapp', href);
    const conversions = w.events('conversion');
    assert.equal(conversions.length, 1, href);
    assert.deepEqual(conversions[0][2], { send_to: WHATSAPP_SEND_TO, transport_type: 'beacon' });
    const clicks = w.events('whatsapp_click');
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0][2].link_location, location);
  }
});

test('9b. a double click on WhatsApp counts once; phone links send phone_click and no Ads conversion', () => {
  const w = fakeWindow({ path: '/tours/classic' });
  A.handleContactClick(fakeLink('https://wa.me/94760195005'), w);
  A.handleContactClick(fakeLink('https://wa.me/94760195005'), w);
  assert.equal(w.events('conversion').length, 1);

  const p = fakeWindow({ path: '/tours/classic' });
  assert.equal(A.handleContactClick(fakeLink('tel:+94760195005'), p), 'phone');
  assert.equal(p.events('phone_click').length, 1);
  assert.equal(p.events('phone_click')[0][2].link_location, 'tour_details');
  assert.equal(p.events('conversion').length, 0);
});

test('10. ordinary links, WhatsApp marketing pages and staff pages send no WhatsApp conversion', () => {
  const w = fakeWindow({ path: '/' });
  for (const href of ['https://www.example.com/tours', '/contact', 'https://www.whatsapp.com/', 'https://wa.me/', 'mailto:info@example.com', 'https://evil.example/wa.me/1', '#top', '']) {
    assert.equal(A.handleContactClick(fakeLink(href), w), null, href);
  }
  assert.equal(A.handleContactClick({ target: null }, w), null);
  assert.equal(A.handleContactClick({ target: { closest: () => null } }, w), null, 'click outside a link');
  assert.equal(A.handleContactClick({ ...fakeLink('https://wa.me/94760195005'), button: 2 }, w), null, 'right click');
  const admin = fakeWindow({ path: '/fr/admin/inquiries' });
  assert.equal(A.handleContactClick(fakeLink('https://wa.me/94771234567'), admin), null, 'staff messaging a customer');
  assert.equal(w.calls.length + admin.calls.length, 0);
});

test('10b. the click listener is installed once, in the capture phase, and never cancels navigation', () => {
  const w = fakeWindow();
  A.installClickTracking(w);
  A.installClickTracking(w);
  assert.deepEqual(w.listeners.map((l) => [l.type, l.capture]), [['click', true], ['auxclick', true]]);
  let prevented = false;
  w.listeners[0].fn({ ...fakeLink('https://wa.me/94760195005'), preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(w.events('conversion').length, 1);
});

/* ------------------------------------------------------------ configuration and safety */

test('11. missing or malformed IDs switch tracking off without errors', () => {
  const empty = A.readAnalyticsConfig({});
  assert.deepEqual(empty, { gaId: '', adsId: '', bookingLabel: '', whatsappLabel: '' });
  assert.equal(A.buildBootstrapScript(empty), '');
  const bad = A.readAnalyticsConfig({ NEXT_PUBLIC_GA_MEASUREMENT_ID: 'UA-123', NEXT_PUBLIC_GOOGLE_ADS_ID: '6093098601', NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL: 'bad label!' });
  assert.deepEqual(bad, empty, 'a customer ID is not a conversion ID');
  assert.ok(A.analyticsConfigProblems({}).length === 4);
  assert.deepEqual(A.analyticsConfigProblems(ENV), []);

  const w = fakeWindow();
  assert.equal(A.trackBookingInquiry({ reference: 'abc123def456', bookingType: 'Tour' }, empty, w), false);
  assert.equal(A.trackWhatsAppClick('footer', empty, w), false);
  assert.equal(w.calls.length, 0);
  const noGtag = { ...fakeWindow(), gtag: undefined };
  assert.equal(A.trackBookingInquiry({ reference: 'abc123def456', bookingType: 'Tour' }, CONFIG, noGtag), false);
  const throwing = { ...fakeWindow(), gtag: () => { throw new Error('blocked by an extension'); } };
  assert.doesNotThrow(() => A.trackWhatsAppClick('footer', CONFIG, throwing));
});

test('12. refused consent, Do Not Track and Global Privacy Control stop every event', () => {
  for (const options of [{ stored: { sl_consent: 'denied' } }, { dnt: '1' }, { gpc: true }]) {
    A.resetAnalyticsMemory();
    const w = fakeWindow(options);
    assert.equal(A.getConsent(w), 'denied');
    assert.equal(A.trackBookingInquiry({ reference: 'abc123def456', bookingType: 'Tour' }, CONFIG, w), false);
    assert.equal(A.trackWhatsAppClick('footer', CONFIG, w), false);
    assert.equal(A.trackContactInquiry('contact_page', CONFIG, w), false);
    assert.equal(w.calls.length, 0, JSON.stringify(options));
  }
  // accepting later updates Consent Mode; GPC overrides an "accept"
  const w = fakeWindow();
  A.setConsent('granted', w);
  assert.deepEqual(w.calls.at(-1), ['consent', 'update', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' }]);
  const gpc = fakeWindow({ gpc: true });
  A.setConsent('granted', gpc);
  assert.equal(gpc.calls.at(-1)[2].ad_storage, 'denied');
  assert.equal(gpc.localStorage.getItem('sl_consent'), 'denied');
});

test('13. every function is safe during server-side rendering (no window)', () => {
  assert.equal(typeof globalThis.window, 'undefined');
  assert.doesNotThrow(() => {
    A.initializeAnalytics();
    A.setConsent('granted');
    A.installClickTracking();
    assert.equal(A.getConsent(), 'unset');
    assert.equal(A.trackBookingInquiry({ reference: 'abc123def456', bookingType: 'Tour' }), false);
    assert.equal(A.trackWhatsAppClick('footer'), false);
    assert.equal(A.trackPhoneClick('footer'), false);
    assert.equal(A.trackTourView({ tourId: 'x' }), false);
    assert.equal(A.trackContactInquiry('home'), false);
    assert.equal(A.trackTailorMadeInquiry(), false);
  });
});

/* ------------------------------------------------------------ bootstrap (the one tag loader) */

function runBootstrap({ path = '/', stored = {}, dnt, gpc, href, referrer = '', times = 1 } = {}) {
  const scripts = [];
  const window = {
    location: { pathname: path, href: href || `https://www.example.com${path}` },
    localStorage: memoryStorage(stored),
    navigator: { doNotTrack: dnt, globalPrivacyControl: gpc },
  };
  const document = { referrer, createElement: () => ({}), head: { appendChild: (s) => scripts.push(s) } };
  const context = vm.createContext({ window, document, URL, Date, Object, JSON, encodeURIComponent });
  const code = A.buildBootstrapScript(CONFIG);
  for (let i = 0; i < times; i++) vm.runInContext(code, context);
  const queue = window.dataLayer.map((args) => Array.from(args));
  return { window, scripts, queue, configs: queue.filter((c) => c[0] === 'config') };
}

test('14. one loader, one config per destination, no manual page_view (GA4 sends one per navigation)', () => {
  const { scripts, queue, configs } = runBootstrap({ times: 3 }); // layout re-rendered / script re-run
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-TEST123456');
  assert.equal(JSON.stringify(configs.map((c) => c[1])), JSON.stringify(['G-TEST123456', 'AW-18592242294']));
  assert.equal(queue.filter((c) => c[0] === 'event' && c[1] === 'page_view').length, 0);
  assert.ok(!fs.readFileSync(new URL('../src/app/[locale]/layout.tsx', import.meta.url), 'utf8').includes('GoogleTagManager'), 'GTM loader removed');
  // Consent Mode: denied by default in the EEA/UK/CH, granted elsewhere, before any config
  const defaults = queue.filter((c) => c[0] === 'consent' && c[1] === 'default');
  assert.equal(defaults[0][2].analytics_storage, 'denied');
  assert.ok(defaults[0][2].region.includes('DE') && defaults[0][2].region.includes('GB'));
  assert.equal(defaults[1][2].analytics_storage, 'granted');
  assert.ok(queue.findIndex((c) => c[0] === 'consent') < queue.findIndex((c) => c[0] === 'config'));
});

test('14b. refused consent, DNT, GPC and staff pages do not load the tag; an "accept" loads it later', () => {
  for (const options of [{ stored: { sl_consent: 'denied' } }, { dnt: '1' }, { gpc: true }, { path: '/admin' }, { path: '/ja/login' }]) {
    const { scripts, configs } = runBootstrap(options);
    assert.equal(scripts.length, 0, JSON.stringify(options));
    assert.equal(configs.length, 0);
  }
  const later = runBootstrap({ stored: { sl_consent: 'denied' } });
  later.window.localStorage.setItem('sl_consent', 'granted');
  later.window.__slAnalytics.load();
  assert.equal(later.scripts.length, 1);
});

test('16a. URLs sent to Google lose tokens, e-mail addresses and phone numbers; campaign tags stay', () => {
  const { configs } = runBootstrap({
    path: '/account/reset-password',
    href: 'https://www.example.com/account/reset-password?token=s3cret&email=a%40b.com&utm_source=google&gclid=abc#otp',
    referrer: 'https://mail.example.com/?to=jane@example.com&phone=+94771234567',
  });
  const page = configs[0][2];
  assert.equal(page.page_location, 'https://www.example.com/account/reset-password?utm_source=google&gclid=abc');
  assert.equal(page.page_referrer, 'https://mail.example.com/');
  assert.equal(A.sanitizeUrl('not a url'), '');
});

test('16b. event parameters never carry personal data', () => {
  const clean = A.sanitizeParams({
    customer_name: 'Jane Doe', email: 'jane@example.com', user_phone: '+94 77 123 4567', notes: 'Gluten free',
    passport: 'N1234567', otp: '123456', token: 'abc', pickup_location: 'Hilton Colombo',
    booking_type: 'Tour', tour_id: 'contact jane@example.com', link_location: 'footer', count: 2,
    send_to: 'AW-18592242294/9oArCL77ks4dEPa0vKFF', 'Bad-Key': 'x',
  });
  assert.deepEqual(clean, { booking_type: 'Tour', link_location: 'footer', count: 2, send_to: 'AW-18592242294/9oArCL77ks4dEPa0vKFF' });

  // A full booking flow: nothing that looks like an e-mail address or phone number reaches gtag
  const w = fakeWindow({ path: '/tours/classic' });
  A.trackBookingStart({ bookingType: 'Tour', tourId: 'classic' });
  A.trackBookingInquiry({ reference: '6762f0c2a1b2c3d4e5f60718', bookingType: 'Tour', tourId: 'classic' }, CONFIG, w);
  A.handleContactClick(fakeLink('https://wa.me/94760195005?text=Hi%20I%20am%20Jane%20jane%40example.com'), w);
  const sent = JSON.stringify(w.calls);
  assert.doesNotMatch(sent, /@|jane|94760195005/i);
});

/* ------------------------------------------------------------ languages */

test('15. tracking works on every language prefix and the banner text exists in every language', () => {
  const locales = ['en', 'ar', 'fr', 'de', 'es', 'it', 'hi', 'zh', 'ru', 'ja', 'si', 'pt', 'ko', 'ta'];
  for (const locale of locales) {
    A.resetAnalyticsMemory();
    const prefix = locale === 'en' ? '' : `/${locale}`;
    const w = fakeWindow({ path: `${prefix}/tours/classic-7-days` });
    A.handleContactClick(fakeLink('https://wa.me/94760195005'), w);
    assert.equal(w.events('conversion').length, 1, locale);
    assert.equal(w.events('whatsapp_click')[0][2].link_location, 'tour_details', locale);
    assert.equal(A.UNTRACKED_PATH.test(`/${locale}/admin`), true);

    const messages = JSON.parse(fs.readFileSync(new URL(`../src/messages/${locale}.json`, import.meta.url), 'utf8'));
    for (const key of ['title', 'message', 'accept', 'reject', 'policy', 'settings']) assert.ok(messages.consent?.[key], `${locale} consent.${key}`);
    for (const key of ['reference', 'requestReceived', 'detailsRequired', 'childAgesRequired', 'resendIn', 'verifying']) assert.ok(messages.booking?.[key], `${locale} booking.${key}`);
    for (const key of ['title', 'intro', 'stepsTitle', 'step1', 'step2', 'step3', 'step4', 'formTitle']) assert.ok(messages.booking?.page?.[key], `${locale} booking.page.${key}`);
  }
});

test('the booking page has no placeholder text and the forms send the conversion only after a reference', () => {
  const page = fs.readFileSync(new URL('../src/app/[locale]/booking/page.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /This is where the booking form will go/);
  for (const file of ['../src/components/BookingForm.tsx', '../src/components/BookingBox.tsx']) {
    const src = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    const refAt = src.indexOf('bookingReferenceFrom(res.status, data)');
    const trackAt = src.indexOf('trackBookingInquiry(');
    assert.ok(refAt > 0 && trackAt > refAt, `${file}: conversion after the server reference`);
    assert.equal(src.split('trackBookingInquiry(').length - 1, 1, `${file}: one call site`);
    assert.doesNotMatch(src.slice(src.indexOf('const handleSendOtp') > 0 ? src.indexOf('const handleSendOtp') : src.indexOf('const sendCode'), refAt), /trackBookingInquiry/);
  }
});
