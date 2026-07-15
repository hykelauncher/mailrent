# MailRent

Self-hosted rental mail platform. Customers pay (card via Stripe, or crypto via
NOWPayments) to own a mailbox on one of your domains for a fixed term, and
renew before it expires. Built on:

## Mailbox provisioning: how it actually works

`src/lib/stalwart.ts` was originally written assuming Stalwart ships a
`stalwart-cli` binary with `create`/`update`/`delete`/`describe` subcommands
(that's what Stalwart's own docs pages describe). That turned out to be
**wrong** — confirmed empirically against the real v0.16.13 binary, whose
only flags are `--config`, `--export`, `--import`, `--console`, `--help`,
`--version`. There is no CLI for account/domain management.

The real management surface is Stalwart's **JMAP endpoint** (`POST /jmap/`),
extended with custom `x:Domain` and `x:Account` methods — the same ones the
web admin UI itself calls. This was confirmed by driving the admin UI
through a browser, capturing the exact requests it makes, and reimplementing
`lib/stalwart.ts` to call that endpoint directly with `fetch()`. All five
functions (`createDomain`, `createMailbox`, `setMailboxEnabled`,
`resetMailboxPassword`, `deleteMailbox`) have been rewritten and verified
end-to-end against a live local Stalwart server (create → suspend → resume →
password reset → delete, all succeeded). Their signatures are unchanged, so
`src/lib/rentals.ts` and the admin pages didn't need touching.

Key things worth knowing if you touch this file again:
- **Auth is plain HTTP Basic** (`admin-email:password`, base64) directly on
  the JMAP endpoint — no need for the OAuth2/PKCE flow the browser UI uses.
- **`accountId`** in every JMAP call is the *authenticated admin's own*
  account id (discovered once via the standard `/.well-known/jmap` session
  resource and cached), not the id of the domain/mailbox being acted on.
- **Domain** objects support `isEnabled` directly. **Account** (mailbox)
  objects do **not** — there's no enable/disable flag on a principal.
  Suspending a mailbox works by expiring its Password credential instead
  (`update: {accountId: {"credentials/0/expiresAt": "<past date or null>"}}`).
- Storage quota lives at `quotas.maxDiskQuota` (bytes), not a flat `quota`
  field — confirmed by probing the JMAP schema, since the WebUI's own
  dropdown for it just says "Maximum disk space allocated (bytes)".
- JMAP `update` supports slash patch-paths (e.g. `"credentials/0/secret"`)
  to touch one nested field without clobbering sibling fields — used for
  suspend/resume/password-reset so unrelated credential metadata (IP
  allowlists, other credentials) is never overwritten.
- Deleting a Domain fails with `objectIsLinked` while it still has
  `DkimSignature` objects attached (not something the app currently does,
  since it never deletes domains — only mailboxes — but worth knowing).

The Docker socket mount and the `docker exec stalwart-cli` code path that
used to exist for the container deploy are gone — both `docker` and local
dev now just mean "call `STALWART_ADMIN_URL` over HTTP", which also removes
a real security tradeoff (Docker socket access is effectively root on the
host) for free.

**What already works:**
- Postgres: native Windows install, service `postgresql-x64-16`, database
  `mailrent`, migrated (`prisma/migrations/20260714161641_init`), `.env`
  has the right `DATABASE_URL`.
- The Next.js app itself: auth, browse/checkout UI, dashboard, admin pages,
  Stripe/NOWPayments webhook handlers — all build and type-check clean.
- Admin login: `admin@admin.com` / `1234567890`, promoted to `ADMIN` role
  directly in the DB.
- Stalwart (native Windows, no Docker): downloaded `stalwart.exe` to a local
  `stalwart-server\bin\` folder (see "Local development without Docker"
  below for the layout), first-run setup wizard completed (hostname
  `mail.local.test`, default domain `local.test`, TLS auto-obtain off,
  manual DNS/cert management), `etc\config.toml` written, running normally
  (not bootstrap mode). Admin login is `admin@local.test` — the real
  per-install credentials Stalwart generated at the end of the wizard, kept
  in `.env` as `STALWART_ADMIN_USER` / `STALWART_ADMIN_PASSWORD` (not the
  original `STALWART_RECOVERY_ADMIN` bootstrap password, which stops
  working once setup finishes).
- Mailbox provisioning end-to-end: create domain → create mailbox → suspend
  → resume → reset password → delete, all tested against a live server.

**Still not verified:** `src/lib/payments/nowpayments.ts` — the invoice
request shape and IPN signature scheme are best-effort from documentation,
not tested against a live NOWPayments account. Send yourself a small test
payment before opening checkout to real customers.

**To resume Stalwart locally after a terminal restart:**
```bash
cd <path-to-stalwart-server>
./bin/stalwart.exe --config ./etc/config.toml
```
(No `STALWART_RECOVERY_ADMIN` needed once `etc\config.toml` exists — it
boots straight into normal mode instead of the setup wizard.)

---

Built on:

- **[Stalwart Mail Server](https://stalw.art)** (SMTP/IMAP/POP/JMAP + webmail) for actual mail
- **Next.js** for the storefront, customer dashboard, and admin panel
- **Postgres** for app data (users, domains, plans, rentals, payments)
- **Caddy** for automatic HTTPS in front of the app + Stalwart's admin/webmail UI
- **Docker Compose** to run all of it on one VPS

## How it fits together

- Stalwart handles all mail protocols directly on the host's ports (25, 587,
  465, 143, 993, 110, 995, 4190) — Caddy cannot proxy those, they're not HTTP.
- Caddy owns ports 80/443 and reverse-proxies by hostname: `APP_DOMAIN` →
  the Next.js app, `MAIL_ADMIN_DOMAIN` → Stalwart's web UI/management API.
- The app provisions/suspends/deletes mailboxes by calling Stalwart's JMAP
  management API directly (`STALWART_ADMIN_URL`, reachable at
  `http://stalwart:8080` inside the compose network) — see "Mailbox
  provisioning: how it actually works" above for details.

## Before you deploy

`lib/stalwart.ts` has been verified end-to-end against a live local
Stalwart server. `src/lib/payments/nowpayments.ts` has not — the invoice
request shape and IPN signature scheme are best-effort from documentation,
not verified against a live NOWPayments account. Send yourself a small test
payment before opening checkout to real customers.

## One-time VPS setup

1. A VPS with a static public IP, ports 25/80/110/143/443/465/587/993/995/4190
   open in the firewall. (Many cloud providers, e.g. AWS/GCP/Azure/some
   budget VPS hosts, **block outbound port 25 by default** for new accounts —
   confirm yours doesn't, or your mail won't be able to send.)
2. Install Docker + Docker Compose plugin.
3. Point DNS for every domain you're renting mailboxes on (see below).
4. Reverse DNS (PTR record) for your VPS's IP should resolve to your primary
   mail domain (e.g. `mail-admin.yourdomain.com`) — ask your VPS provider to
   set this. Without it, most receiving servers will spam-box or reject you.

### DNS records per domain you sell mailboxes on

Replace `example.com` and `YOUR_SERVER_IP`:

| Type  | Host              | Value                                              |
|-------|-------------------|-----------------------------------------------------|
| A     | `example.com`     | `YOUR_SERVER_IP`                                    |
| MX    | `example.com`     | `10 example.com`                                    |
| TXT   | `example.com`     | `v=spf1 mx ~all`                                     |
| TXT   | `_dmarc.example.com` | `v=DMARC1; p=quarantine; rua=mailto:you@example.com` |
| TXT   | `<selector>._domainkey.example.com` | *(DKIM public key — Stalwart generates this per domain; get it from the web admin UI after adding the domain)* |

Do this for **every** domain, disposable or professional. Disposable domains
get flagged/blacklisted more often — keep them on separate SPF/DKIM/DMARC
identities from your professional domains so one getting blacklisted doesn't
take down the other tier.

### App domains (not for mail — for the web UI)

- `APP_DOMAIN` (e.g. `app.yourdomain.com`) → A record → `YOUR_SERVER_IP`
- `MAIL_ADMIN_DOMAIN` (e.g. `mail-admin.yourdomain.com`) → A record → `YOUR_SERVER_IP`

## Deploy

```bash
cp .env.example .env
# fill in .env: AUTH_SECRET, CREDENTIAL_ENC_KEY (openssl rand -hex 32 for each),
# POSTGRES_PASSWORD, STALWART_ADMIN_PASSWORD, STRIPE_*, NOWPAYMENTS_*, domains

docker compose up -d postgres
docker compose run --rm app npx prisma migrate deploy

docker compose up -d
```

Then:

1. Register your own account at `https://$APP_DOMAIN/register`.
2. Promote it to admin:
   ```bash
   docker compose exec postgres psql -U mailrent -d mailrent \
     -c "UPDATE \"User\" SET role='ADMIN' WHERE email='you@example.com';"
   ```
3. Go to `/admin/domains`, add your domains (this provisions them in
   Stalwart automatically). Finish the DNS records above for each.
4. Go to `/admin/plans`, add pricing tiers.
5. Configure webhooks:
   - Stripe: dashboard → Webhooks → add endpoint
     `https://$APP_DOMAIN/api/webhooks/stripe`, event
     `checkout.session.completed`. Copy the signing secret into
     `STRIPE_WEBHOOK_SECRET`.
   - NOWPayments: dashboard → Store settings → IPN callback URL is set
     per-invoice automatically by the app (`ipn_callback_url`), but you still
     need `NOWPAYMENTS_API_KEY` and `NOWPAYMENTS_IPN_SECRET` from your
     NOWPayments account settings.

## Renewal/expiry lifecycle

The `cron` container runs `scripts/expire-rentals.ts` every 15 minutes:

- `ACTIVE` rentals past `expiresAt` → mailbox disabled in Stalwart, status → `SUSPENDED`.
- `SUSPENDED` rentals past a 7-day grace period (see `SUSPEND_GRACE_DAYS` in
  `src/lib/rentals.ts`) → mailbox deleted in Stalwart, status → `EXPIRED`.
- A renewal payment at any point before deletion re-enables the mailbox and
  extends `expiresAt`.

## Local development without Docker

`lib/stalwart.ts` just needs `STALWART_ADMIN_URL` pointed at wherever
Stalwart is reachable — `http://localhost:8080` for a native local install,
`http://stalwart:8080` inside the Docker Compose network. No CLI involved.

1. **Postgres**: install natively, create a database/role, and set
   `DATABASE_URL` in `.env` to point at it.
2. **Stalwart**: download the binary for your platform from
   [github.com/stalwartlabs/stalwart/releases](https://github.com/stalwartlabs/stalwart/releases),
   put it in a `bin\` folder alongside empty `etc\`, `data\`, `logs\`
   folders, then run it:
   ```bash
   cd <path-to-stalwart-server>
   ./bin/stalwart.exe --config ./etc/config.toml
   ```
   With no `etc\config.toml` yet, it starts in **bootstrap mode** and serves
   a first-run setup wizard at `http://localhost:8080/`. Notes from doing
   this on Windows:
   - The "Server Hostname" field rejects a bare `localhost` — use a dotted
     hostname like `mail.local.test`.
   - Turn **off** "Automatically Obtain TLS Certificate" (no public
     domain/internet-facing cert available for local dev) and leave
     TLS/DNS management as Manual.
   - Storage/logging paths default to Unix paths (`/var/lib/stalwart/`,
     `/var/log/stalwart/`) — point them at your local `data\`/`logs\`
     folders instead.
   - On "Finish setup" Stalwart generates a real admin account
     (`admin@<your-default-domain>` + a generated password) — put those in
     `.env` as `STALWART_ADMIN_USER`/`STALWART_ADMIN_PASSWORD`, then restart
     the server (now that `etc\config.toml` exists, it boots straight into
     normal mode instead of the wizard).
3. Then:
   ```bash
   npm install
   npx prisma migrate deploy
   npm run dev
   ```
