# Go live for free

This puts the platform online in **real mode** (no demo accounts, no fictional data), with the client
form at `/modulo`. Two pieces:

- **The data** lives on **Neon** (free Postgres in Frankfurt, no expiry). It stays the same whichever
  host runs the app, so you can change host later without losing anything.
- **The app** runs from the repository's `Dockerfile` on a free host. Option A: **Northflank** (always on).
  Option B: **Zeabur** (sleeps when idle). Render's blueprint (`render.yaml`) also still works where
  Render's free plan is available.

Total time: about 20 minutes.

---

## 1. Database on Neon (5 minutes)

1. Sign in at **neon.tech** → **New project**. Name `otofarma-live`, **region AWS Europe Central 1
   (Frankfurt)** → **Create**.
2. **Connect** → turn **Connection pooling off** → copy the connection string
   (`postgresql://…eu-central-1.aws.neon.tech/neondb?sslmode=require`). Keep it private.

Use a new project, not the demo one, so real clients never mix with fictional data.

## 2. The variables (same on every host)

| Key | Value |
|---|---|
| `DATABASE_URL` | the Neon connection string |
| `DATABASE_SSL` | `true` |
| `SESSION_SECRET` | a long random string (64 characters; e.g. from a password generator) |
| `DEMO_MODE` | `false` |
| `DEMO_SEED` | `false` |
| `ADMIN_EMAIL` | the first administrator's email |
| `ADMIN_NAME` | the first administrator's full name |
| `TIME_ZONE` | `Europe/Rome` |
| `APP_URL` | the public address, once you know it (e.g. `https://xyz.code.run`), no trailing `/` |

## 3A. App on Northflank (always on)

1. Sign up at **northflank.com** with GitHub (free *Sandbox* plan) and create a **project**
   (pick a European region if offered).
2. **Add new → Service → Combined service** (build and deploy together).
3. Repository: `otofarma-platform`, branch `main`. If it is not listed, link GitHub and give
   Northflank access to that repository.
4. Build: **Dockerfile**, path `/Dockerfile`, build context `/`.
5. Networking: port **3000**, protocol HTTP, **Public** on. Resources: the smallest (free) plan.
6. Environment: add the variables from step 2 (runtime variables). Click **Create service**.
7. When the build finishes (5–8 minutes) the service shows its public address. Put it in `APP_URL`
   and let the service restart.

## 3B. App on Zeabur (sleeps when idle)

1. Sign up at **zeabur.com** with GitHub (Free plan, no card). **Create project** in a free region.
2. **Add service → Git** → `otofarma-platform`. Zeabur finds the `Dockerfile` by itself.
3. **Variables**: add the ones from step 2. **Networking → Generate domain** (e.g.
   `otofarma.zeabur.app`). The app picks up that address by itself; `APP_URL` is only needed for
   a custom domain.

## 4. Create the first administrator (2 minutes)

1. Open the service's **logs** and look for:

   ```
   FIRST ADMINISTRATOR: open this link to create your account (valid 7 days, one use)
   https://<your address>/invite/…
   ```

   If the address shown is `localhost`, use your public address with the same `/invite/…` ending.
2. Open the link and choose a password. From then on you sign in with your email and password.
   (To require an authenticator app as well, set `MFA_REQUIRED=true`.)

If the link expires or gets lost before anyone has signed up, restart the service: a new link appears.
Once the first account exists, everyone else is invited from **Users & access**.

## 5. People, shops and the catalogue

1. **Users & access → Add a person.** Enter the name and email, keep **With a password** (a password is
   suggested), and choose **Full access** for the people who run everything (for example Miko) or **One role**.
   The next screen shows a ready-made message with the address, email and password: copy it and send it.
2. **Shops → New shop** for each shop. On the shop's **People** tab, **Give this shop an account** creates the
   login for its manager, who then sees only that shop.
3. **Catalogue & warehouse → Start with a ready-made list** adds common shop materials and products. Set the
   selling prices and the warehouse quantities (**⋯ → Warehouse stock**).
4. **Settings → Client form** for the public form links, and **Settings → Document templates → Privacy notice
   for the client form**: have the company's privacy person approve the text before the link goes to clients.

## 6. Email for personal form links (optional, free)

From **Deals → Send form**, head office types a name and an email and the person gets their own link to the
client form, already addressed to them. Their answers arrive as a new deal owned by the sender, and the link is
listed under **Deals → Sent forms** (opened, completed, expired). Without email set up, the link is shown to copy
or send on WhatsApp; with it, the platform emails it.

Render's free plan blocks SMTP, so the platform sends through Brevo's web API (HTTPS):

1. Create a free account at brevo.com (300 emails a day, no card).
2. **Settings → Senders, domains, IPs → Senders → Add a sender** with the address to send from (for example
   `miko.cataldo@odiens.it`). Brevo emails that inbox: its owner clicks **Confirm**. No password is shared.
3. **Settings → SMTP & API → API keys & MCP → Generate a new API key**, name it ("Piattaforma Otofarma") and
   copy it (Brevo shows it once).
4. On Render → the service → **Environment**, add `BREVO_API_KEY` (the key), `MAIL_FROM` (the sender address)
   and `MAIL_FROM_NAME` (`Otofarma`), then save. Render restarts the service.
5. **Settings → Client form → Email → Send me a test email** to check it end to end.

Free Brevo emails carry a small "Sent with Brevo" footer. Replies go straight to the person who sent the link.
For the best delivery, the company's IT can later authenticate the domain in Brevo (**Senders, domains, IPs →
Domains**, a few DNS records); it works without it.

## What clients see, and what happens next

- The form opens in Italian (EN switch at the top): shop, location, contact, interest. Works on a phone.
- On sending, a new deal appears in **Prospect** with shop, site and contact filled in, a next action
  "Ricontattare …" for the next morning, and a **From the client form** card with the answers.
- The owner of the link (or the deal team) gets a notification. Possible duplicates are flagged.
- Bots are filtered (hidden field, minimum filling time); at most 8 forms an hour per connection.

## Good to know

- **Free plans are for pilots.** Northflank and Zeabur both describe their free tiers as for testing
  and personal projects. For real client data over the long term, a small paid server (a few euros a
  month, e.g. on the company's existing hosting provider) is the right home: the same `Dockerfile`
  runs there with `docker run`, and the data stays on Neon or moves with a standard Postgres dump.
- **Updates:** every `git push` to `main` rebuilds and redeploys. Migrations run at start-up.
- **Sleep (Zeabur):** the first visit after a quiet period takes a few seconds longer.
- **Neon** pauses the database when idle and resumes it in under a second; 0.5 GB is plenty for the pilot.
