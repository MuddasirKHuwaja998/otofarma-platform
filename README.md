# Otofarma Platform

The acquisition and franchise platform for Otofarma S.p.A. Head office uses it to take a business from
first contact to signed agreement: a pipeline with stage gates, due diligence with a restricted deal file,
versioned offers with approvals by mandate, signing with conditions, and a permanent audit trail.

The platform runs on its own: it has no dependency on OtoGo or any other internal system.

**Stack:** TypeScript throughout. React 19 + Vite + Tailwind on the web side; Node 22 + Fastify + PostgreSQL
(Drizzle ORM) on the server side. One service serves both the API and the web app.

---

## What milestone 1 includes

| Area | What works |
|---|---|
| Access | Sign-in, two-step sign-in (TOTP) for privileged roles, invitations by link, roles with scopes (network, region, deal) and end dates, immediate removal of access, password change |
| Deal desk | Pipeline board with drag-and-drop and list view, filters and saved views, duplicate detection (VAT, name and town, address), stage gates that list what is missing, hold / lose / reopen, next action on every deal, activity log |
| Due diligence | Checklists per route (share purchase, asset purchase, franchise, hosted point), per-site items, review / accept / reject / waive with reasons, document upload with versions, restricted sections (finance, payroll, identity, legal) |
| Offers | Offer, letter of intent and final agreement versions with structured terms (price, ongoing obligations, payment schedule, pay terms), field-by-field differences between versions, approvals by amount band with no self-approval, PDF issued from HQ templates |
| Signing | Executed agreement, every authorised signatory, conditions to meet before closing |
| Administration | Users and access, approval rules, checklist templates, document templates (versioned), regions and brands, audit log |
| People | Profile photos: everyone uploads and crops their own; without one, initials on a colour of their own are shown. Administrators can take a photo down |
| Everywhere | English and Italian, light and dark themes, seven accent colours, four typefaces, compact density, reduced motion, command palette (Ctrl/⌘ K), notifications, reminders for overdue actions and expiring offers |

Milestones 2–4 (closing and locations, centre operations, reports) appear in the navigation as "coming".
The full plan is in the build plan document shared with this repository.

## Demo accounts

When `DEMO_MODE=true`, the sign-in page lists these accounts. All of them use the password **`Otofarma2026!`**.
Apart from Miko's account, all people, companies and figures are fictional.

| Person | Role | Try this |
|---|---|---|
| Miko | Administrator and HQ approver (whole network) | The overall view: every deal, approvals, people, settings and the audit log. His profile photo is already set |
| Marco Romano | Deal manager (whole network) | Create a deal, move it through the stages, prepare and issue an offer |
| Sara Greco | Deal manager (Campania only) | See that she only sees Campania deals |
| Giulia Ferrara | HQ approver, up to €250,000 | Approve or reject the offer waiting in Approvals |
| Alessandro Conti | HQ approver, above €250,000 | Larger offers route to him |
| Luca Moretti | HQ reviewer, finance | Sees finance and payroll papers, not identity or legal ones |
| Elena Ricci | HQ reviewer, legal | Sees legal and identity papers, not the offer terms |
| Chiara Esposito | Administrator | Users and access, settings, audit log; no deal content |
| Davide Bruno | Network operations | Milestone 2 onwards |
| Paolo Gallo | Warehouse | Milestone 3 onwards |

The demo data includes deals at every stage: an offer waiting for approval with a revised price, a
possible duplicate, an overdue deal, an expiring letter of intent, a signed deal with open conditions,
a deal on hold and a lost deal.

## Deploy on Render (free)

1. Push this repository to GitHub.
2. In the Render dashboard choose **New → Blueprint**, pick the repository and click **Apply**.
   `render.yaml` creates the web service and the Postgres database in Frankfurt and links them.
3. Wait for the first build (about 3–4 minutes). Open the service URL: the sign-in page shows the demo accounts.

Migrations run automatically at start-up, and the demo data is loaded the first time the database is empty.
Invitation links use the service's public address automatically (`RENDER_EXTERNAL_URL`); set `APP_URL` to
override it, for example with a custom domain.

**Free plan limits, worth telling anyone you share the link with:**

- The service goes to sleep after 15 minutes without visits. The next visit wakes it in about a minute.
- The free database expires 30 days after it is created (Render allows 14 more days to upgrade before
  deleting it). For a longer pilot, move the database to a paid plan.
- Uploaded files are stored in the database, so they survive restarts and redeploys.

**Before entering real data:** set `DEMO_MODE=false` and `DEMO_SEED=false` in the service's environment,
use a fresh database, and sign in with the account created by an invitation. With demo mode off,
two-step sign-in becomes mandatory for privileged roles.

## Run it locally

You need Node.js 22 (20.12 or newer works) and PostgreSQL 14 or newer.

```bash
npm install
cp .env.example .env          # then set DATABASE_URL to your database
npm run dev                   # API on http://localhost:3000, web app on http://localhost:5173
```

Open http://localhost:5173. The first start creates the tables and loads the demo data.

To run the production build the way Render does:

```bash
npm run build
npm start                     # everything on http://localhost:3000
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API and web app with live reload |
| `npm run build` | Builds shared, web and server |
| `npm start` | Runs the built server, which also serves the web app |
| `npm test` | Shared and server tests (needs PostgreSQL, see below) |
| `npm run typecheck` | Type-checks server and web |
| `npm run i18n:check` | Confirms every text in the app exists in English and Italian |
| `npm run docs:permissions` | Regenerates `docs/permission-matrix.md` from the code |
| `npm run db:migrate` / `npm run db:seed` | Run migrations or load demo data by hand (after `npm run build`) |

**Tests** create, wipe and refill a test database. Point them at an empty database whose name contains
`test` (they refuse any other):

```bash
createdb otofarma_test
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/otofarma_test npm test
```

The server tests walk the brief's scenarios through the API: no self-approval, versioning and
issuing only the latest approved version, regional scope, restricted sections, stage gates, duplicates,
hold and reopen, idempotent commands, conflicting edits, upload checks (type, size, virus test file),
waivers, signing, reminders, invitations, two-step sign-in, removal of access and the append-only audit log.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | — | PostgreSQL connection string (required) |
| `DATABASE_SSL` | `false` | Use TLS to the database (needed for most external connection strings) |
| `SESSION_SECRET` | dev value | Required in production; Render generates it |
| `SESSION_DAYS` | `7` | How long a sign-in lasts |
| `APP_URL` | Render URL or `http://localhost:5173` | Public address, used in invitation links |
| `DEMO_MODE` | `false` | Demo accounts on the sign-in page; privileged roles may skip two-step enrolment |
| `DEMO_SEED` | `false` | Load the fictional demo data when the database is empty |
| `RUN_MIGRATIONS` | `true` | Apply database migrations at start-up |
| `MAX_UPLOAD_MB` | `10` | Largest file people can upload |
| `TIME_ZONE` | `Europe/Rome` | Time zone for due dates and reminders |
| `PORT` | `3000` | Port the server listens on |

## Branding

The Otofarma S.p.A. logo is built in:

| File | Where it appears |
|---|---|
| `web/public/brand/otofarma-logo.png` | Sidebar, headers and the preloader in the light theme |
| `web/public/brand/otofarma-logo-dark.png` | The same places in the dark theme (brighter green and blue) |
| `web/public/brand/otofarma-logo-white.png` | The sign-in artwork |
| `web/public/favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` | Browser tab and home-screen icons (the Otofarma cross) |
| `server/assets/logo.png` | Top of issued PDFs |

The default accent colour is the logo's green (`#008F3F`); the tagline blue is used alongside it. People can
pick another accent in Account → Appearance. Colours, typefaces and the preloader are defined in
`web/src/styles/index.css` and `web/index.html`.

Demo profile photos live in `server/assets/seed/<account>.jpg` (for example `miko.jpg`) and are loaded with the
demo data. Photos people upload are cropped in the browser to a 192 px square and stored in the database.

## How it is built

```
shared/   Vocabularies, permission matrix, Italian validators (P.IVA, codice fiscale, IBAN), money helpers
server/   Fastify API, Drizzle schema and migrations, workflow rules, PDF generation, reminder job, tests
web/      React app: pages, components, theme engine, English and Italian texts
docs/     Permission matrix
scripts/  Translation check, permission matrix generator
```

Security choices, briefly:

- Sessions are HTTP-only, same-site cookies; the server stores only a hash of the token.
- Every state-changing request needs a custom header, which blocks cross-site form posts.
- Permissions and scope are checked on the server for every request, including search, downloads and
  notifications. Records outside a person's scope answer "not found".
- Repeatable commands (advance, submit, approve, issue, sign) accept an idempotency key, so a double click
  never does the work twice. Edits carry a version number, so two people cannot overwrite each other.
- Uploads are checked by extension and content signature, size-limited and scanned for the standard
  test virus signature. Downloads are audited.
- The audit table rejects updates and deletes at the database level.
- Helmet security headers with a strict content security policy; rate limits on sign-in and two-step codes.

The API is described at `/api/docs` (OpenAPI).
