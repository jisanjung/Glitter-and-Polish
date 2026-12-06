# Architecture

## Repository layout

```
.
├── index.html            Home: hero, about teaser, services & prices (tabs), gallery
│                         (lightbox), CTA band, visit (hours, contact, Leaflet map, contact form)
├── about.html            About: story, promises, extras, salon photo mosaic, CTA
├── book.html             Booking form: service → date strip → time slots → details
├── css/main.css          ACTIVE stylesheet (2026 redesign, tokens + components)
├── css/styles.css,       LEGACY (pre-2026, jQuery site) — unused by current pages
│   other.css, orders.css
├── src/site.js           Shared on every page: HOURS table, formatHour, sticky header,
│                         mobile menu, "open now" status + today's hours row, footer year
├── src/home.js           Home only: ARIA tabs, gallery lightbox, Leaflet map, contact form
├── src/booking.js        Book only: date/time picker, validation, Formspree submit,
│                         lazy Firebase log
├── src/utils.js          formatTimeTo12Hour, formatDate, currentDate, isEmailValid, …
├── src/global.js,        LEGACY jQuery scripts — unused
│   src/validation.js
├── server/firebase.js    Firebase app + Firestore init; postOrder(payload) → `orders`
├── images/               All site photos/icons (mixed .jpg/.JPG/.JPEG/.png)
├── public/               Vite public dir (copied as-is to dist/)
├── vite.config.js        Multi-page build inputs: main, about, book
├── .htaccess             Apache rewrite: extensionless URL → .php (legacy, see KNOWN_ISSUES)
├── AGENTS.md / CLAUDE.md Agent instructions
├── docs/ai/              Agent context, workflow, task specs
├── .claude/              Claude Code commands + settings
├── .github/              Issue/PR templates
└── scripts/              check-site.mjs (tests), setup-github-board.sh (task board)
```

## Runtime & data flow (today)

```
Browser ──(ES modules, built by Vite)──> static HTML/CSS/JS on host (Apache, .htaccess)
  book.html submit
    ├─> Formspree f/myzwggae  ──email──> salon inbox (glitterpolishnailspa@gmail.com)
    └─> Firestore `orders` (addDoc, fire-and-forget; failure never blocks booking)
  index.html contact form ──> Formspree f/mannqebo ──email──> salon inbox
```

- Booking is a **request**, not a confirmed slot: availability is computed only from
  `HOURS` (30-min slots, last slot 30 min before close, same-day lead 30 min, 21 days ahead).
  No technician, no duration, no conflict checking yet.
- Firestore `orders` document fields: `request_date` ("Nov 12th, 2026"),
  `request_time` ("2:30 PM"), `name`, `email`, `phone`, `service`
  (Manicure|Pedicure|Waxing|Children), `inquery` (sic — notes), `date_posted`.
- Firebase config read from `import.meta.env.FIREBASE_*` — see KNOWN_ISSUES #1.

## Environment variables

`.env` (git-ignored) is expected to hold:

```
FIREBASE_API_KEY= FIREBASE_AUTH_DOMAIN= FIREBASE_PROJECT_ID= FIREBASE_STORAGE_BUCKET=
FIREBASE_MESSAGING_SENDER_ID= FIREBASE_APP_ID= FIREBASE_MEASUREMENT_ID=
```

Firebase web config is not secret by itself, but Firestore **security rules** must restrict
access (public: create-only on bookings; reads only for authenticated admins).

## Hosting & deploy

- Production: https://glitterpolishnails.com redirects to the `www` domain on Vercel.
  The `glitter-and-polish` project has a production deployment from `master` and
  protected branch previews. The `.htaccess` file predates this setup.
- Domain DNS registrar: unknown — needed for task 04 (email) and record here.

## Earlier Firestore proposal for tasks 03, 05, and 07

This proposal predates the Salon Studio integration described below. It grouped booking,
confirmation email, and staff administration around a shared Firestore data model.

```
Firestore
  technicians/{id}   name, active, services[] (ids they perform), photo?, order
  services/{id}      name, category, durationMin, price, bufferMin?, active
  schedules/{techId} weekly hours (per weekday) + exceptions (days off, partial days)
  appointments/{id}  techId, serviceId, start (Timestamp), end, status
                     (booked|cancelled|completed|no-show), source (online|phone|walk-in|email),
                     customer {name, phone, email}, notes, createdAt, createdBy
  busy/{techId_date} public projection: [{start,end}] only — no customer data
```

- Public booking page reads `technicians`, `services`, `schedules`, `busy`; writes a new
  appointment through a **server-side transaction** (Cloud Function or equivalent) that
  re-checks conflicts, so two people can't take the same slot.
- Admin page (`admin.html`, `noindex`) uses **Firebase Authentication** (email/password
  for hello@…) — "password lock" done server-side via Firestore rules, never a password in JS.
  Admin-created appointments write to the same collection, so online availability updates
  automatically (real-time `onSnapshot`).
- Confirmation emails (task 05) are sent server-side when an appointment is created
  (e.g. Firebase "Trigger Email" extension or a function using the book@ mailbox via
  SMTP/transactional provider) to the customer and to book@glitterandpolishnails.com.
- Server-side code needs Firebase Blaze plan (functions) — cost is likely $0 at this
  volume but needs the owner's OK. Alternatives are listed in `tasks/03-*.md`.

## Optional Salon Studio booking integration

The booking preview can use Salon Studio as the source of the public catalog, technician
availability and appointment requests. The website needs a server runtime for this mode.
The Vercel functions in `api/salon-booking/` and the local Vite development and preview
servers use the same proxy. A conventional static file host would need an equivalent
same-origin server endpoint.

- Set `VITE_SALON_STUDIO_BOOKING=1` before building and in the function runtime to enable
  the integration. Set it only for the integration branch in the Vercel Preview
  environment for hosted testing. Leave it off in Production to keep the existing
  Formspree booking flow until cutover is approved.
- At runtime, set `SALON_STUDIO_BOOKING_URL` to the HTTPS origin of a matching isolated
  Salon Studio environment. Store its matching `SALON_STUDIO_BOOKING_TOKEN` as a server
  secret. The browser calls the site's own `/api/salon-booking/` routes.
- The Salon Studio API reads availability from Neon PostgreSQL. On acceptance it saves
  a pending appointment and booking receipt in one Neon transaction, then returns the
  reference to the website. The integration stores booking records in Neon only.
- Before switching from the Formspree inbox, assign someone to monitor the Salon Studio
  pending request queue and follow up with customers to confirm their appointments.
- Configure the salon hours, active staff, shifts, service eligibility and durations in that
  Salon Studio instance. The booking page groups Studio's approved catalog into Manicure,
  Pedicure, Waxing and Kids, with separate add-on sections. Unrecognized services appear
  under Other services. Availability and booking requests use the Studio service IDs.
- Keep the staff app private and use fictional records and preview-scoped secrets for
  hosted testing. Before live intake, configure a route-specific rate limit at the public
  site's edge for request creation and availability lookups and monitor failed requests.

A customer may select a technician who performs every selected service or let Salon Studio
assign any eligible staff member with a free slot. Times use the salon time zone. Shift edits,
closures and existing appointments are reflected at the next availability refresh. The booking
page uses the Salon Studio catalog for the public roster and sidebar hours. It refreshes the
catalog and availability when the tab regains focus and periodically while visible. Selecting
a technician before choosing services checks which dates can fit that technician’s shortest
published service. Choosing services checks the date strip for their combined duration.
Only dates confirmed by Studio can be selected. If the check fails, the customer can retry.
Choosing a date with services selected loads the available start times for that selection. A
competing request can win after a time is shown, so the server rechecks it on submission.
The browser keeps the same request reference key for an unchanged retry after a network
failure. Staff handle group bookings by phone.

### Vercel cutover to Salon Studio

1. Review the existing protected end-to-end demo with the salon. If the salon accepts its
   coverage, proceed to the production preflight and controlled smoke test. If a new
   preview is needed, scope the three settings below to the review branch in the
   `glitter-and-polish` Vercel project's **Preview** environment. Use an isolated Studio
   API origin and token. With fictional data, check catalog and availability, submit a
   free slot and verify one pending appointment in Studio. Confirm an unchanged retry
   returns the same reference and a competing request for a slot with no remaining
   capacity is rejected.
2. After merging, keep the production flag off until the salon approves its catalog,
   schedules, and ownership of the pending queue. With the production Studio token,
   verify the live Studio API returns the approved catalog and availability from the
   production database. Check that staff can sign in and open the pending request queue.
3. After approval, have a production maintainer set these values in **Settings →
   Environment Variables → Production** in the `glitter-and-polish` Vercel project.

   | Variable | Value |
   | --- | --- |
   | `VITE_SALON_STUDIO_BOOKING` | `1` enables the integrated form at build time and its API routes at runtime. |
   | `SALON_STUDIO_BOOKING_URL` | The verified HTTPS origin of the production Studio API. The gateway adds the `/api/booking/` paths. |
   | `SALON_STUDIO_BOOKING_TOKEN` | The same booking token configured on the production Studio API, stored as a sensitive server-only value. |

4. Deploy the approved `master` revision to Production after saving the variables.
   Check that `book.html` shows the approved service menu and that the catalog and
   availability routes respond. With staff expecting the test, submit one clearly
   labeled fictional booking for a named technician at an approved test time. Verify the
   reference on the website, exactly one matching pending request in Studio, and that the
   technician's time is unavailable. Cancel the test request in Studio and verify the
   time is available for that technician again.
5. If the rollout needs to be reversed, remove `VITE_SALON_STUDIO_BOOKING` from Production
   or set it to `0`, then redeploy `master` and verify that `book.html` uses Formspree
   again. Reconcile the requests accepted by Studio during the cutover alongside any
   requests received through Formspree so staff can follow up once per request.
