#!/bin/bash
# Puts the stationery sample online on your Cloudflare account. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"
W="npx --yes wrangler@4"
DB=fern-folio-forms
C=wrangler.demo.toml

if $W whoami 2>&1 | grep -q "not authenticated"; then $W login; fi
$W d1 info $DB >/dev/null 2>&1 || $W d1 create $DB
ID=$($W d1 info $DB --json | node -pe 'JSON.parse(require("fs").readFileSync(0)).uuid')
sed -e "s/replace-worker-name/$DB/" -e "s/replace-business/stationery/" \
    -e "s/replace-database-name/$DB/" -e "s/replace-database-id/$ID/" wrangler.toml > $C
$W d1 execute $DB --remote --yes --file=schema.sql -c $C
$W deploy -c $C

openssl rand -hex 32 | $W secret put SIGNING_SECRET -c $C
printf 'onboarding@resend.dev' | $W secret put MAIL_FROM -c $C
echo; echo ">>> MAIL_TO: type the Gmail you signed up to Resend with"
$W secret put MAIL_TO -c $C
echo; echo ">>> ADMIN_PASSWORD: make up a long new password and save it"
$W secret put ADMIN_PASSWORD -c $C
echo; echo ">>> RESEND_API_KEY: resend.com/api-keys > Create, permission 'Sending access', paste here"
$W secret put RESEND_API_KEY -c $C
echo; echo "Done. Your link is the workers.dev address printed above."
