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
| Access | Sign-in with email and password. Administrators create accounts directly with a password (shown once, with a ready-to-send message) or by invitation link, make someone **Owner** in one click from the ⋯ menu (everything at head office, including every module added later, plus every shop through shop view; Owner replaces the person's other roles, so it is their one and only role; a "full access" invitation gives Owner) or give a single role scoped to the network, a region, a deal or one shop, set a new password for someone who forgot theirs, and remove access immediately. Two-step sign-in (TOTP) is available with `MFA_REQUIRED=true` |
| Deal desk | Board with Otofarma Holding's 12 negotiation statuses as columns, grouped by phase (drag and drop, or "Change status" on the deal); suspending, closing and completing ask for a reason or date, and completing needs an HQ approver. List view, filters (name, business type, city, province, registration date, available space, owner, region, route, brand), saved views, Excel (.xlsx) and CSV export of the filtered list. Duplicate detection (VAT, name and town, address), formal stage gates that list what is missing, next action on every deal, activity log |
| Due diligence | Checklists per route (share purchase, asset purchase, franchise, hosted point), per-site items, review / accept / reject / waive with reasons, document upload with versions, restricted sections (finance, payroll, identity, legal) |
| Offers | Offer, letter of intent and final agreement versions with structured terms (price, ongoing obligations, payment schedule, pay terms), field-by-field differences between versions, approvals by amount band with no self-approval, PDF issued from HQ templates |
| Signing | Executed agreement, every authorised signatory, conditions to meet before closing |
| ODIENS contract | The reservation produces the ODIENS **Commissione di prenotazione e acquisto apparecchi acustici** (2027 form with insurance) as a PDF drawn like the paper and filled in: the shop's stamp, patient and codice fiscale, the offer as on the form (**N. 02 hearing aids €3,000, N. 01 €1,500, VAT 4% included**, ENDO or RETRO, right or left), taxable amount, VAT and total, deposit and balance, payment (Contanti, Finanziaria, PagoDil, PagoLight), prescription (televisita medica or brought by the customer), **NO / SÌ assicurazione**, ASL and ASL case, audioprotesista, the 12 conditions of sale word for word, the audiogram, rehabilitation and eye-check sections for the audioprotesista and optician, the fitting phases, all on **one A4 page** (Miko: one page, not one per copy; print it again for another copy). When the form's prescription box says **Fornita dal cliente**, the **medical prescription** must be uploaded (every page, photo or PDF) before the contract can be sent; the upload appears right under the choice and in Documents, and head office checks it like the other documents. The customer **signs on the screen every signature line of the paper**, one at a time with the clause's own words above the pad: clause 7, all conditions (art. 1341 c.c.), clauses 7 and 10 specifically, data processing, and the finance clause when Finanziaria, PagoDil or PagoLight is used. Signing needs the contract to be complete, gives it its number, and replaces the paper contract and consent uploads; any later change to products, prices, payment, the form's boxes or the patient's details clears the signatures, so the customer signs what is sent. Backup: download the filled-in form, print, sign and upload it. The two ODIENS offer hearing aids are in the catalogue (ODIENS-ENDO, ODIENS-RETRO); head office can change or deactivate them |
| Shop view (Owner) | The Owner enters any shop (Enter a shop, in the menu or on Home) and uses its screens exactly as the shop staff do: dashboard, AUDIOTEST hearing test, VISTATEST eye test, patients, teleaudiology, reservations, sales, deliveries, commissions and materials. A banner on every shop screen names the shop, explains in one line what the staff do on that page, and offers Change shop and Back to head office. It lasts only for that sign-in session and is never stored as a role, so the shop's staff list and notifications do not change; everything done there is real and recorded under the Owner's name (and opening a shop is in the audit log). Opening a shop page directly asks which shop first, then lands on that page |
| Telemedicine prices | Every screening (AUDIOTEST, VISTATEST), VAT included: **test €20** (Screening 112: **€20 per area**); **doctor consultation after the test +€29**; **test and consultation booked together €49** (`shared/src/booking.ts`, `TELEMED_PRICES`). When a test is completed the price is recorded automatically (once per test) and shown under the result: staff mark it **paid in cash / by card / other**, add the consultation, or switch to the €49 combined price. A test booked in the Agenda as "test + consultation" is charged €49 by itself. **Prices and takings** (shop) lists what is due, today's and this month's takings; head office sees **Telemedicine: shop takings** month by month, shop by shop (Owner or `commission.manage`). Payment itself happens at the counter; the platform records it. **Non far pagare** (with a reason) covers a practice or free test or a consultation added by mistake, and **Ripristina** undoes it. Finance (`commission.manage`) can open the contract behind a commission read-only, without the identity documents |
| Agenda and patient booking link | Each shop has its own calendar (**Agenda**, `patient.manage`): book, move, cancel, mark arrived or no-show, link the visit to a patient record. Services: hearing or eye test (€20, 30 min), test + doctor (€49, 60 min), consultation after a test (+€29, staff only), hearing aid fitting or delivery (staff only). Each shop sets its own opening hours, slot length (15–60 min) and patients at the same time; Italian national holidays (Easter Monday included) are closed unless the shop unticks it to open on rota. Each shop also has a **public link** `/prenota/<code>` (with QR code) to share or open on a shop tablet: patients choose service, day and free time and leave name and phone (privacy consent required, spam trap, rate limit). On a tablet (`?tablet=1`) the page resets itself for the next person. A new link can be made at any time (the old one stops working), and the link can be switched off. Double bookings are prevented on the server, also when a cancelled or no-show appointment is brought back. The shop's own staff get a bell notification for every online booking, opening the Agenda on that day (`/centre/agenda?day=`); head office does not. The patient can add the appointment to their phone's calendar (.ics); the shop can print the day |
| Phones and tablets | Below 1024 px a tab bar sits at the bottom like an app: in a shop Dashboard, Agenda, Pazienti, Test (a sheet with AUDIOTEST, VISTATEST, Screening 112, teleaudiology, prices) and Altro (the full menu); at head office Home and the person's main sections. Dialogs open as bottom sheets with full-width buttons; on touch screens fields are 16 px (no iPhone zoom) and controls 44 px; filter chips and text links are thumb-sized; rows that would squeeze text wrap their buttons underneath; the order wizard shows its steps as circles plus "Passo 3 di 6"; wide lists (audit log, telemedicine takings) become cards; Deals opens as a list. Oto's robot is 108 px on a computer and 64 px on a phone, above the tab bar, and steps aside while the page scrolls |
| Opening screen and sound | Every time the platform is opened (address, bookmark, app icon, a link from outside, a refresh; never on steps inside the app, back/forward or the reload after an update) the opening plays in about 2 seconds: the ring draws itself around the Otofarma cross, sound waves leave it, the logo rises and the bar fills; then the content steps back and the whole screen lifts like a curtain, with a thin green line on its edge, while the app fades in under it (light or dark, any screen size; a simple fade for people who ask for less motion). The chime, **Carillon** (four music-box notes synthesised in the browser by `web/public/intro.js`: nothing to download), rings with the logo when the browser already allows sound. Browsers otherwise block a page's sound until a click or tap, so for someone signed in the opening ends on **Ciao, Miko! · Entra**: that click (or Enter) rings the chime and opens the app, every time; from the sign-in page it rings when the person presses Accedi and enters. Never on the hearing-test pages (AUDIOTEST, an open Screening 112) or the public pages; silent on a phone set to silent. **Account → Aspetto → Suono di avvio** turns it off (then there is no Entra step) or plays it (**Ascolta**); saved to the account |
| Accessibility | Text colours meet WCAG AA contrast (4.5:1) on every surface in light and dark: the light grey, success, danger and warning text tones were darkened in December 2026 after an automatic check (axe-core) of every page for the shop, the Owner and the clinical team; scrolling areas can be reached with the keyboard; the audiogram's points have proper roles |
| Assistant (Oto) | An animated robot at the bottom right of every signed-in page opens a small chat. It greets the person by name and role, explains every section in Italian and takes them to the right page (the Owner through shop view). Typed questions get a written answer; the microphone listens (browser speech recognition: Chrome, Edge, Safari) and answers in writing **and aloud** with an Italian device voice. Voice works every time, not only the first: one recognition at a time, the end reported even when the browser never sends it, words heard before "stop" kept, answers spoken in short pieces (Chrome cuts long ones and drops speech started in the same instant as a cancel), the voice unlocked on iPhone by the tap on the microphone. Answers come only from a structured knowledge base (`server/assets/assistant/kb/*.json`: 165 topics covering every page, 1,500+ ways of asking, plus `synonyms.json` and Italian small talk in `smalltalk.json`), never generated. Understanding runs on the server's CPU with no outside service: Italian/English folding, typo correction against the knowledge base's own words, synonyms, a light Italian stemmer, weighted word overlap plus letter-trigram similarity and whole-topic coverage. `fallback.ts` holds the confidence rules: answer when sure, ask “this or that?” when two answers are close, offer suggestions when unsure, and say so politely when nothing fits. Follow-ups work (“e quanto dura?”, “spiegami meglio”, “il secondo”). Names are greeted as people say them (`shared/src/names.ts`: "muddsir_khuwaja" → "Muddsir", capitals and emails tidied, titles skipped), greetings are mirrored ("buongiorno" → "Buongiorno, Anna!") and the voice reads prices and capital names naturally. Every question is logged with personal details masked (codice fiscale, phone, email); head office sees the unanswered ones and the 👎 in **Assistant questions** to improve the knowledge base. Tested on three question sets, including ones worded differently from the knowledge base. **Argomenti** (the book in the chat's header, and the last line of the welcome) lists everything Oto knows for this person's role, section by section, the current page's section first, with a search; a tap asks it. The welcome suggests what people ask on the current page (every shop page, Screening 112 and each head-office page). Every answer has 🔊 to hear it read aloud (also with the automatic voice off) and, when there is more to say, **Spiegami meglio**. On a phone the chat fills the screen like an app, stays above the keyboard, keeps clear of the notch and the home bar, and its question box is 16 px so iPhone does not zoom |
| Shops we're buying | The simple everyday view of the acquisitions, first in the menu: the six steps (new, evaluation, mandate, numbers, agreement, completed) with how many shops are at each; every shop on one card with its contact (tap to call or email), where it stands, how long it has been there, the next thing to do and by when, and the last note; one button moves it to the next step (with the next to-do already suggested), and a menu moves it back, pauses it, drops it or marks it completed (bought or affiliated). Add a shop with just name, town and who to talk to. Tabs for in progress, needing attention (late, no news for two weeks, possible duplicate), paused, completed and not bought. The full deal file (diligence, offers, approvals) stays one click away and every rule still applies |
| Administration | Users and access, approval rules, checklist templates, document templates (versioned), regions and brands, audit log (each action shown in words, with its technical code). Names are tidied when saved ("muddsir_khuwaja" → "Muddsir Khuwaja", "ANNA FERRARO" → "Anna Ferraro"), for staff and patients; names saved earlier are tidied once at start-up |
| Client form | The Otofarma Holding preliminary registration form (`/modulo`), Italian-first, five short steps on any phone: company, address and contacts, available space (with follow-up questions that appear only when needed), the contact person for the negotiation, and optional extras. Every field is optional; the privacy notice is shown before sending; bots are filtered. Each registration becomes a new deal in Prospect with a reference number (the deal number), the company, owner, contact and space filled in; the business gets a thank-you email (Miko's text, formal Italian or English) and the people chosen under Settings → Client form get a notification and an email, as does whoever owns the link. Personal links with QR codes (`/modulo/<name>`) under Settings → Client form. **Invia modulo**: type a name, surname and email and the person gets an email (via Brevo) with their own link, already addressed to them; what they send becomes a deal owned by the sender |
| Shops | **New shop** sends the form by email (name, surname, email): the shop fills in all its details on its own and appears here as *opening*, linked to a deal ready for the offer; it can still be typed in by hand. The shops of the network have a permanent code (`NEG-001`), address, manager, status (opening, open, suspended, closed, with a reason and history), their stock, their requests and the people who work there. Suspended or closed shops cannot order |
| Catalogue and warehouse | Two lists: materials the shops use (paper, pens, toner, printers, PCs, mice…) and products they sell, which form the **selling list** with retail prices. Warehouse stock with goods in / out / counts, a full movement ledger, "promised" (reserved) and available quantities, low-stock warnings, archive and restore, CSV export, and a one-click starter list |
| Materials requests | A shop asks for items (or head office orders for it). Head office approves, reduces or declines each line with a reason the shop sees. The warehouse ships in one or more parts (DDT, carrier, tracking), never more than approved or than it holds. The shop confirms what arrived; missing or damaged units stay open until head office sends them again or closes the difference. History with public messages and internal notes, notifications at every step, repeat-safe actions |
| Facility dashboard (Phase 2) | Each affiliated facility (shop) opens on a dashboard with Otofarma Holding branding: live figures (screenings, teleaudiology, patients to follow up), the six module cards from Miko's design (all six working: AUDIOTEST, Teleaudiology, Hearing aid reservations, Sales, Deliveries and Commissions), hearing aids sold, awaiting delivery and delivered, commissions earned this year, still to be paid and payments received (manager only), alerts when head office needs documents or hearing aids are ready to hand over, the latest screenings, upcoming consultations and the patient's ten-step journey. Materials requests, shop stock and the selling list stay in their own section of the menu. Each facility sees only its own patients and records |
| Patients | Registration in three steps on the tablet or phone. **Details:** surname, name, sex, date and place of birth (pick the comune, or the country for people born abroad, from the official list as it was on the date of birth) and the **codice fiscale is worked out by itself** (DM 23/12/1976 rules; a different code from the health card is accepted only when it is the Agenzia delle Entrate's omocodia version of the same code), phone and email checked. **Consents:** privacy notice and health data, stamped with time, operator and wording version. **Signature:** the patient signs on the screen with a finger or pen; the platform makes the patient's form as a PDF (details, consents, signature, operator, fingerprint of the signed data). Backup: download the form, print it, have it signed by hand and upload the scan (PDF, JPG or PNG). **Nothing goes further until it is right:** no hearing or eye test, teleaudiology request or reservation for a patient whose details are incomplete, whose codice fiscale does not match, or whose form is not signed; changing surname, name, sex, date or place of birth needs a new signature. Patients registered earlier are asked to complete and sign when next picked. The same codice fiscale twice in a shop is refused as the same person; possible duplicates by name or phone are shown while typing. Patient file with the signed form, screenings, consultations, consents and the address needed for a contract |
| AUDIOTEST | Pure-tone screening at 500, 1,000, 2,000 and 4,000 Hz, right and left ear separately. A patient-facing full-screen test, visually apart from the operator screens: instructions, headphone left/right check, room noise measured with the microphone, volume confirmation, one large response button (or the space bar), pause and progress. Threshold search (or pass/refer) with silent catch trials and a 1 kHz retest to flag unreliable answers; every result is recomputed by the server from the recorded answers. Results page: audiogram (right ear red circles, left ear blue crosses) with reference ranges, the speech banana with illustrative speech sounds, optional everyday sounds, the frequencies to look into, a personal explanation, everyday situations and the call to action to teleaudiology; printable. Never presented as a diagnosis. **Safety:** levels are capped; without a validated headphone profile results are relative, not dB HL; until the clinical team approves the protocol every test is marked as trial |
| Teleaudiology | From a result or a patient file: request a consultation now or at a preferred time, with the patient's consent to share the data and screening. The head-office desk sees requests (urgent ones first) with the full screening, schedules them with the specialist and a secure video-call link, starts, completes with a written report or cancels with a reason; the facility is notified at each step and reads the report |
| VISTATEST (vision screening) | Miko's "Screening della vista" rebuilt inside the platform as a facility module next to AUDIOTEST. Started from the Dashboard, the VISTATEST page or the patient file, with the same registration and consent. The operator calibrates the screen once per tablet with a credit card, chooses the distance (50 cm to 3 m), the correction worn and the test conditions, then runs seven tests on a white full-screen view: distance acuity per eye (tumbling E, 5 letters per level, letter-by-letter logMAR, two series with reliability), near vision at 40 cm, astigmatism fan, duochrome with and without correction, Amsler grid with a map of the zones, contrast sensitivity (logCS) and colour discrimination. Every score is recomputed by the server from the recorded answers, and answers that break the protocol are refused. Results with age-adjusted references, advice and who to see; a printable receipt-style report (print or save as PDF, nothing loaded from outside). The clinical area lists every completed vision screening, and the clinical team approves VISTATEST for patient use: until then every screening is marked as trial |
| Screening 112 (check-up by areas) | Miko's offline app "Otofarma Screening 112" (Rev.05) rebuilt in the platform's own screens. His engine is kept unchanged in `shared/src/screening/engine.ts` (the 112 tests, their questions and forms, who each test suits, the calculations, readings, charts and sources); `shared/src/screening/index.ts` is the typed way in for the web and the server. The shop opens **Telemedicina → Screening 112 → Nuovo percorso**, picks the patient (date of birth and sex decide which tests suit), then the areas (16) or single tests, with filters for the newer tests and those that need an instrument. The check-up then guides the tests one after another: forms and questionnaires, digits in noise with Miko's recorded Italian digits (`web/public/screening/digits.json`), symbol tests far (2–3 m, countdown and two sequences) and near (40 cm) with the screen calibrated by a card, and the Amsler grid. Answers from an earlier test of the same check-up (height, weight, cholesterol…) are offered again to be checked. Every result is worked out again on the server from the answers before it is saved (the patient card's age and sex always win; answers out of range or against Miko's rules are refused). Each result shows Miko's reading, what to do next, any warning (in red), the chart, the details and the sources. Tests can be skipped, brought back or redone; closing the check-up leaves the rest out and makes the **report for the doctor** (PDF, area by area, with the question to ask the doctor). **€20 per area** with at least one test done, all its tests included (`checkup_area` in Prices and takings; the doctor consultation +€29 can be added). Head office's clinical area lists the completed check-ups (filter: with warnings, search by patient, number or shop) and approves Screening 112 for patients: until then every check-up is marked as trial. A check-up closed with red warnings reaches the clinical team in the bell. It can be booked in the **Agenda** (service "Screening 112", €20 per area, also through the patients' booking link): the appointment has **Inizia lo Screening 112**, and closing the check-up marks it done. The shop dashboard has a Screening 112 tile. On a computer the forms work from the keyboard (first field ready, Enter to go on; 1–3 in the questionnaires). Oto knows how it works |
| Hearing aid reservations (Phase 2, module 02) | From a teleaudiology report, a patient file or the Reservations page, a facility fills a five-step reservation: the patient's contract details (tax code and address checked), hearing aids per ear from the Otofarma price list at the official price with VAT (or a binaural kit), accessories, a discount only the facility manager can give and always with a reason, payment (cash, transfer, cheque, instalments with finance company, deposit received, payment status), special requirements, then the documents. Documents are photographed with the tablet or phone camera or picked as files (JPG, PNG, PDF): each photo is turned upright, made smaller and checked for blur, darkness and low resolution before upload, with preview, rotate, replace, delete and extra contract pages. The summary lists anything missing; sending gives the contract number (CT-2026-00001) and freezes the patient's details. The facility then follows production, shipping (carrier, tracking, expected date, serial numbers) and hands the hearing aids over: it prints the delivery receipt with the serial numbers, has the patient sign it, uploads a photo and confirms the delivery date. Drafts can be deleted; sent reservations can be cancelled with a reason until head office starts working on them |
| Contracts office (head office) | For the new Contracts office role (and people with full access): the queue of reservations by status with search, each reservation with the documents to open full size, mark OK or reject with a reason, ask the facility for new documents (it is told what to fix and sends again with the same number), approve, then move it through production, shipping and arrival, update payment and financing, or cancel with a reason. Head office chooses which documents are required. Document files are served only to the facility and the contracts office, never cached, and downloads are recorded in the audit log. The catalogue now holds brand, model, technology level and availability (a product marked not available cannot be reserved) |
| Sales register (Phase 2, module 04) | Every hearing aid sale of the facility, read straight from its reservations: contract number and date, patient, models, number of hearing aids and ears, total, payment method and status, contract status, delivery status and the commission (shown only to the facility manager and the finance office). Reservations still being checked, confirmed sales (approved by head office) and cancelled contracts are kept apart; only confirmed sales count as sold. Headline figures (hearing aids sold, confirmed contracts, sales revenue, average contract), a month-by-month chart with the year before and a year-by-year summary, filters by period, patient or contract, model, contract type, payment and delivery, kept in the address so a filtered view can be shared. The facility manager downloads the register as Excel or as a PDF report (staff can look but not download); every download is in the audit log. Head office sees the same across the network with a facility-by-facility table and can open one facility |
| Deliveries (Phase 2, module 05) | Hearing aids awaiting production, in production, shipped, ready to hand over, delivered and late (still on their way after the expected date), counted as hearing aids with the number of contracts. Each order shows the serial numbers, the approval, production, shipping, expected and delivery dates, and whether the signed receipt is in. Head office records serial numbers, carrier, tracking and expected date at any point after approval (the facility is told when the date changes) and sees the same board across the network. Delivery is the facility's step: it uploads the receipt signed by the patient (head office can make it optional) and confirms the date, which updates the sales record at once and makes the commission accrue |
| Commissions (Phase 2, module 06) | Head office's new Finance office role sets the agreements as rules: a percentage (on the price without VAT, or with it) or a fixed amount per hearing aid or per piece; for the whole network, for one facility (which takes precedence) and for all products, a family or one product; with dates and a condition for when it is due (on approval, on delivery, or on delivery once paid). Promotions are added on top. Every contract gets its commissions automatically: estimated while head office checks it, pending until the condition is met, then accrued, and from then on the amount never changes (a later correction is an adjustment). Before saving a rule, a preview shows how many contracts it affects and what accrues at once. Head office approves accrued commissions (one by one or in bulk), makes adjustments with a reason, groups a facility's approved commissions into a payment and records the bank transfer (date and reference); a commission already paid on a contract that is later cancelled is reversed in the next payment, and a payment is never made for a negative balance. The facility manager sees, read only, the headline figures, the month-by-month chart, each transaction (contract, patient, products, value, rule, amount, accrual date, status, payment date and reference), the payments and the agreement in force, and downloads PDF or Excel statements per period or per payment. Notices for accrual, adjustment and payment. Each catalogue product shows the commission rules that apply to it |
| Clinical area (head office) | For the new Clinical lead role (and people with full access): the teleaudiology desk, every facility's screenings with filters and figures by facility, protocol versions (method, levels, steps, timing, pass limit) with the clinician's approval recorded, and calibrated headphone profiles (reference levels per frequency, highest level, who calibrated them and until when). Every opening of a patient record by head office is written to the audit log |
| Shop panel | Shop staff get a short menu: Dashboard, **Agenda** and Patients, then **Telemedicina** highlighted (AUDIOTEST, VISTATEST, Screening 112, Teleaudiology, Prices and takings), then Contracts and sales (Reservations, Sales, Deliveries, Commissions), then Materials (Requests, Shop stock with counts after selling, the printable Selling list). The dashboard opens with the same highlighted Telemedicina block: hearing test, eye test and teleaudiology as three large buttons. They see only their shop; a manager of several shops switches at the top |
| People | Profile photos: everyone uploads and crops their own; without one, initials on a colour of their own are shown. Administrators can take a photo down |
| Everywhere | English and Italian, light and dark themes, seven accent colours, four typefaces, compact density, reduced motion, command palette (Ctrl/⌘ K), notifications, reminders for overdue actions and expiring offers |

Still to come from the brief: closing a deal into locations automatically, site activation and the service catalogue, the customer CRM and diary, the service-ticket desk, loan-equipment returns and reports.

All six Phase 2 modules are built. Still waiting for Otofarma Holding to confirm: the real commission agreements and percentages (the demo uses example rules), the final list of required documents (head office can already change it), the contract and consent wording, and where documents should be stored long term (they are in the database today, which on the Neon free plan is limited to 0.5 GB). Before AUDIOTEST is used with patients, Otofarma Holding's clinical team must approve the protocol and add calibrated headphones under Clinical settings, and the privacy wording should be confirmed by the data protection officer.
The full plan is in the build plan document shared with this repository.

Places of birth (Italian comuni since 1861 and foreign countries, with their Belfiore codes) come from ISTAT, Agenzia delle Entrate and Ministero dell'Interno (ANPR) open data under CC BY licences, packaged by `@marketto/belfiore-connector-embedded` (MIT).

## Demo accounts

When `DEMO_MODE=true`, the sign-in page lists these accounts. All of them use the password **`Otofarma2026!`**.
Apart from Miko's account, all people, companies and figures are fictional.

| Person | Role | Try this |
|---|---|---|
| Miko | Owner (whole network) | The overall view: every deal, approvals, people, settings and the audit log, and any shop through shop view (try Home → See it as a shop). His profile photo is already set |
| Marco Romano | Deal manager (whole network) | Create a deal, move it through the stages, prepare and issue an offer |
| Sara Greco | Deal manager (Campania only) | See that she only sees Campania deals |
| Giulia Ferrara | HQ approver, up to €250,000 | Approve or reject the offer waiting in Approvals |
| Alessandro Conti | HQ approver, above €250,000 | Larger offers route to him |
| Luca Moretti | HQ reviewer, finance | Sees finance and payroll papers, not identity or legal ones |
| Elena Ricci | HQ reviewer, legal | Sees legal and identity papers, not the offer terms |
| Chiara Esposito | Administrator | Users and access, settings, audit log; no deal content |
| Davide Bruno | Network operations | Milestone 2 onwards |
| Paolo Gallo | Warehouse | Milestone 3 onwards |
| Anna Ferraro | Facility manager (Farmacia San Gennaro, Napoli) | The facility dashboard: register a patient, run AUDIOTEST, open a result, ask for teleaudiology, reserve hearing aids and confirm a delivery |
| Dott.ssa Valeria Conte | Clinical lead (whole network) | The teleaudiology desk, every screening, protocol approval and headphone profiles |
| Federica Leone | Contracts office (whole network) | The reservations queue: check documents, ask for new ones, approve, ship with serial numbers, follow payment; network sales and deliveries |
| Lorenzo Marino | Finance office (whole network) | Commissions: the agreements and promotions, approving what accrued, adjustments, payments and statements; the network sales register |

The demo data includes deals at every stage: an offer waiting for approval with a revised price, a
possible duplicate, an overdue deal, an expiring letter of intent, a signed deal with open conditions,
a deal on hold and a lost deal. Farmacia San Gennaro has three VISTATEST screenings (normal, to look into, in progress), two Screening 112 check-ups (one completed with a blood-pressure warning and its report, one in progress), hearing aid reservations at every stage (a draft, one waiting for the contracts office, one sent back for a sharper photo, one ready to hand over, one delivered) and a year of past sales with serial numbers and signed receipts, one of them late, a year of commissions under the network agreement, the facility's own 12% agreement and an autumn promotion (closed months paid, last month in a payment waiting for the transfer, this month's waiting for approval), part of the Listino Otofarma 2026, and drawn placeholder documents: no real person's documents are in the demo.

## Go live (free, real mode)

**Step-by-step guide: [docs/go-live.md](docs/go-live.md).** In short:

1. Create a Postgres project on **Neon** in Frankfurt and copy its direct connection string.
2. Deploy the repository's `Dockerfile` on a free host (Northflank or Zeabur; `render.yaml` for Render)
   with `DEMO_MODE=false`, `DEMO_SEED=false`, `DATABASE_URL`, `DATABASE_SSL=true`, `SESSION_SECRET`,
   `ADMIN_EMAIL`, `ADMIN_NAME` and, once known, `APP_URL`.
3. On the first start with no users, the log prints a one-time link that creates the first administrator.
   Everyone else is invited from **Users & access**.

On every start the server adds whatever is missing on an empty database (regions, brands, checklists,
document templates and the main client-form link), so a fresh database is ready to use. Migrations run
automatically. Invitation and form links use `APP_URL`; on Render and Zeabur the service's public address is picked up
automatically when `APP_URL` is not set.

Files are stored in the database, so they survive restarts and redeploys. The same image runs on any
server: `docker build -t otofarma . && docker run -p 3000:3000 --env-file .env otofarma`.

**Demo instead of real mode:** set `DEMO_MODE=true` and `DEMO_SEED=true` on an empty database to get the demo
accounts and fictional deals described above. Never mix demo data with real clients.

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
| `ADMIN_EMAIL` | — | On a database with no users, print a one-time link at start-up to create this administrator |
| `ADMIN_NAME` | `Amministratore` | Name for that first administrator |
| `MFA_REQUIRED` | `false` | `true` requires two-step sign-in (an authenticator app) for privileged roles, as the brief asks for live sensitive data. Off, everyone signs in with email and password |
| `DEMO_MODE` | `false` | Demo accounts on the sign-in page; privileged roles may skip two-step enrolment |
| `DEMO_SEED` | `false` | Load the fictional demo data when the database is empty |
| `RUN_MIGRATIONS` | `true` | Apply database migrations at start-up |
| `MAX_UPLOAD_MB` | `10` | Largest file people can upload |
| `BREVO_API_KEY` | — | Brevo API key for outgoing email (personal form links). Empty: links are copied or shared on WhatsApp instead |
| `MAIL_FROM` | — | Sender address, confirmed in Brevo |
| `MAIL_FROM_NAME` | `Otofarma` | Sender name shown in the inbox |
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
