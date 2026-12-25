# Business request forms

Enquiry and order forms for small businesses: server-side validation, saved submissions, email notification, spam controls and a password-protected list with CSV export. Runs on Cloudflare Workers and D1, with no npm dependencies.

**Live sample (fictional business):** https://fern-folio-forms.mohamed-ah-kh.workers.dev

One deployment serves one business at the root of a dedicated hostname. The public form works without scripts. The server validates configured fields and consent, saves a row, attempts one owner notification, then redirects to `/thanks`. A failed notification leaves the row marked **Unsent**. A failed save returns 503 without sending mail or confirming the request.

## Run locally

Use Node 22.13 or newer for unflagged built-in SQLite. No package install or network access is needed.

```sh
node --version
node --test
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Run the generator twice. Put independent values in `ADMIN_PASSWORD` and `SIGNING_SECRET` in the private `.env` file. Leave mail settings blank locally. Select `BUSINESS=stationery` or `BUSINESS=appraisal`.

```sh
node --env-file=.env server.mjs
```

Open http://127.0.0.1:3000/ and send a request. Visit [/admin](http://127.0.0.1:3000/admin) with username `admin` and your password. The download link serves `/admin.csv`. Both routes use HTTP Basic authentication. Browsers can cache credentials, so use a private window on shared machines and close it afterwards.

Local data lives in `.local/<business>/requests.sqlite`. Each notification creates a JSON file in the adjacent `outbox/` directory. Locally, **Sent** means written to disk. The server listens on loopback only. Tests call Web Request handlers directly, use SQLite for the fake D1 binding, and stub outbound HTTP. The simulated mail rejection prints an expected warning.

## Configure a business

For a new deployment, edit the selected file under `businesses/`. The two samples are fictional. To retain both samples and give another config its own selector, copy one file, import it in `business.mjs` and include it in the lookup object. Restart or redeploy after changes.

- Set `name`, `title`, `consent` and `success`. Use six-digit hex colours for `paper` and `accent`. Choose a dark accent with at least 4.5:1 contrast against white.
- Each field needs a stable unique `name` starting with a letter, followed by letters, digits or underscores, a visible `label`, a `type` and a positive integer `max`. Add `required: true` as needed. Avoid `website`, `token`, `consent`, `id`, `created`, `status` and inherited object names.
- Types are `text`, `email`, `phone`, `textarea`, `select` and `date`. Provide a list of nonempty `options` for selects. Allow 10 characters for YYYY-MM-DD. Phone numbers need 7–15 digits. Email validation expects an ASCII address with a dotted domain. Values are trimmed and line endings normalized before measuring UTF-16 length.
- Put exact parent origins in `origins`, including scheme and any nondefault port. Omit paths and trailing slashes. An empty list disables embedding. CSP checks every ancestor. The owner pages always forbid framing.

Link directly to the form or place this on an allowed site, adjusting the height for your fields.

```html
<iframe src="https://forms.example/" title="Order custom stationery"
        width="100%" height="1100"></iframe>
```

## Deploy to Cloudflare

Use an authenticated Wrangler CLI in a connected deployment environment. Use a separate Worker, D1 database and secrets for each business. Replace the Worker name, business selector and database name in `wrangler.toml`. Keep the binding named `DB`.

1. Run `wrangler d1 create your-database-name`. Copy the returned ID into `database_id`.
2. Apply `wrangler d1 execute your-database-name --remote --file=schema.sql`.
3. Run `wrangler deploy`. The handler returns 503 until the required authentication and signing secrets are present. Before accepting traffic, set all five secrets below, using new random credentials, a verified Resend sender, one owner address and a sending key.

```sh
wrangler secret put MAIL_FROM
wrangler secret put MAIL_TO
wrangler secret put RESEND_API_KEY
wrangler secret put SIGNING_SECRET
wrangler secret put ADMIN_PASSWORD
```

4. Use HTTPS and the Worker host root. Check a real submission, inbox delivery, the admin list and CSV, and framing from allowed and disallowed sites before sharing. The Worker relies on Cloudflare setting `CF-Connecting-IP`. The Node entry uses the socket peer address.

## Operational limits

- Only URL-encoded POSTs up to 32 KiB including encoding overhead are accepted. No files. Unknown fields are ignored. Signed tokens are accepted from 2 seconds to 2 hours after rendering and can be reused during that interval. A genuine token outside that window re-shows the form with the visitor's answers and a fresh token. Each attempt counts towards the POST limit. The honeypot and timing checks cannot prevent all automation or duplicate requests.
- Per IP, 10 POSTs and 30 admin requests including exports and successful logins are allowed in separate ten-minute windows. Shared networks share limits. The database stores keyed IP hashes and cleans expired counters on subsequent attempts. Hosting providers may keep their own request logs.
- The Worker waits up to eight seconds for the mail API. **Sent** records API acceptance. A timeout or status-write failure can leave an accepted message marked **Unsent**. Check the dashboard regularly and follow up manually. There is no retry queue.
- The notification's reply-to is the submitter's address from the first `email` field, when one is filled in. The address is checked for format only, not ownership, so look at it before replying.
- Admin pages show 50 records at a time, with the current labels and consent wording (not necessarily the wording the visitor saw). CSV is UTF-8 with a byte order mark and streams batches using the current field names. Export before changing fields because removed fields remain in stored rows but disappear from the CSV. Large exports may exceed Worker or D1 quotas. Import spreadsheet columns as text to preserve literal values.
- Submissions, messages and exports contain personal information. Limit access, agree on retention and deletion, and plan backups before deployment. There is no automatic deletion of submissions. Review consent, accessibility, delivery and security for each client.
