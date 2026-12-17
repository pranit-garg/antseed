# Creator-code attribution: end-to-end test kit (16 Dec 2026)

Test only. Nothing here runs on antseed.com or in the released CLI.

What it proves: a creator's setup link (`skill.md?ref=<code>`) reaches the user's
coding agent, the agent passes the code to the installer, the installer saves it,
the user agrees once to report it, the site stores code -> wallet, and a weekly
query turns each wallet into deposits and usage.

| Piece | File | Stands in for |
|---|---|---|
| Installer + skill change | `apps/website/static/install.sh`, `skills/join-buyer/SKILL.md` | the real change (patch 1) |
| Stub Worker | `stub-worker/server.mjs` | an antseed.com edge Worker: logs skill.md / install.sh hits (path, ref, user agent, time; no IP), serves `/k/<code>/skill.md`, takes `POST /attribution`, `POST /lead`, `POST /event` and `POST /booking` into SQLite (tables attribution, leads, events, bookings; a ref that is not a valid code is stored as null) |
| Ad and call pages | `pages/ad.html`, `pages/call.html` (served by the stub at `/ad/` and `/call/`) | the ad landing page and the book-a-call page; each reads `?ref=` or `#code`, shows the agent message with the code, and posts `ad_page_view`, `ad_message_copy`, `ad_email_lead`, `call_page_view`, `call_message_copy`, `book_call` to `POST /event`, the email form to `POST /lead`, the booking form to `POST /booking`; on any host but localhost they post nothing unless `window.ATTR_ENDPOINT` is set |
| Code list | `codes.csv` | the 15 test codes (Reddit, YouTube, LinkedIn call page, 5 KR and 5 CN KOLs); the stub's `codes.json` is built from it |
| Report step | `report-referral.mjs` | a CLI or console step after setup: reads `referral.json` and the buyer address (`antseed buyer status --json`), asks once, posts, marks `sent` |
| Weekly credit query | `credit/weekly-credit.mjs` | the weekly payout sheet: per code, wallets -> deposits and paid usage from public Base data |

Run:

```bash
echo '["kr-e2e"]' > /tmp/stub/codes.json
node tools/attribution-e2e/stub-worker/server.mjs --port 3400 --state /tmp/stub
# as the user's agent, in a clean HOME:
curl -fsSL http://localhost:3400/install.sh | ANTSEED_REF=kr-e2e bash
node tools/attribution-e2e/report-referral.mjs --endpoint http://localhost:3400/attribution
node tools/attribution-e2e/credit/weekly-credit.mjs --db /tmp/stub/attribution.sqlite --code kr-e2e
```

Report step as a script, not a CLI command: install.sh installs the released
@antseed/cli from npm, so a CLI change could not be exercised without a release.
In production this belongs in the CLI (after `gateway start`) or the console.
