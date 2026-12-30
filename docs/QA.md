# Checking Hakeem

## Repeatable checks

Run the following from a clean checkout with Node 22.12 or a current Node 24 release. The additional packages are for the isolated test only. The website build has no package dependencies.

~~~sh
npm test
npm run build
npm install --no-save --package-lock=false jsdom@27.4.0 @electric-sql/pglite@0.3.14
node qa/controls.mjs
~~~

The control test uses the owner interface with a fixed Eastern clock. It routes form submissions through the application's records handler and runs the database migration in memory. It replaces Supabase Auth and the HTTP transport to PostgREST with local fixtures. It also intercepts file downloads, pop-ups and print requests. No external account, API key or personal history is needed. A second pass uses sample data to exercise the preview-only draft controls.

## What to verify

| Area | Expected result |
| --- | --- |
| Account | Mismatched activation passwords and incorrect sign-in fail. Owner can sign in and change display name. Reload, restart with persistent cookies, let the access token expire and retry a read. Transient service outages offer retry. Sign-out clears both cookies. Revocation requires sign-in and deliberate retry without replaying writes. Set IDLE_TEST=1 for a 125-second pause in the control suite. |
| Isolation | Non-owners cannot view owner rows, create private records or change the owner. Anonymous reads fail. |
| Navigation | Primary actions open the appropriate form or destination. Mobile Tasks opens a task. The menu and the desktop phone-preview exit work independently. |
| Editor | Name, category, notes and times survive review and revision. Both Review buttons work even with an input named id. Nested label creation returns to the activity. Duplicate built-in names fail. |
| Time | Pending, In Progress, On Hold, Completed and Cancelled keep distinct rules. End → Now preserves an explicit hold. Resume excludes the gap. Running timers survive midnight and a new sign-in. Closing the day allows individual end times. |
| Calendar | Check both arrows, month and year changes, leap days, every December date, reversed ranges, the 62-day limit and interrupted saves. Only the confirmed dates change. |
| Timeline | Unlogged intervals open a prefilled editor. Each activity opens its own record. Cancelling deletion keeps the entry. Approving removes it. |
| Tasks | Set notes and due date, change due date, start a linked timer, find the running timer, complete, reopen and remove. A task and its time entries have separate lifecycles. |
| History | Check quick and advanced filters, overnight records, single-minute boundaries, spring and autumn clock changes, clear and preset ranges. Search exports respect filters. |
| Dashboard | Check chart focus, day selection, weekly table rows, all twelve month drill-downs, month and year navigation, totals and period exports. |
| Files | Inspect CSV content, HTML escaping, JSON records and print calls. Reject invalid files and existing days. Review and restore a missing day only. |
| Settings | Test all three themes, profile, list defaults, renames and removal. Refresh fetches all pages. Stale edits are rejected. |
| Connections | Assistant, Inbox and account details disclose unavailable external services. They must never imply a message was sent or an account connected. |

## Manual browser checks

Use a sample preview for edits. In Chrome, test both Review buttons, category creation, returning to the activity, timing controls, task editing, date selection and phone navigation. Check the last day of a month by scrolling the chart. Check a narrow phone and a desktop. Open the live deployment separately to verify sign-in, navigation and review without replacing existing entries.

For a 12-hour trip from 11:09 AM to 11:09 PM, add work from 12:12 PM to 3:16 PM and a personal call from 3:15 PM to 3:30 PM. Expect 3h 3m productive, 15m personal, 12h travel, no delivery, no buffer and 12h awake. All three entries must match a 3:15 PM search. On a day off or vacation only the productive total should drop to zero.

A passing route inventory means each handler ran in a test. Device-specific pickers, real email delivery, saved files on disk, operating-system print dialogs and every possible combination of inputs require separate verification.

## Assistant checks

The control run exercises MCP discovery, pairing, revocation, safe rendering, draft replay, stale review, duplicates, approvals and rejection. Its database clock for the mail pickup is fixed to 7 AM Eastern. It verifies that a reviewed bedtime recap, an automatic overnight recap and a morning briefing are claimed at most once. The unit suite simulates Google services. No test sends an email. Verify actual consent, installed trigger, first delivery and the local Hermes handshake separately.

Smart approval checks cover a trip reported after arrival, delayed wake time, concurrent activities, hold and resume, midnight, duplicate and stale requests, untrusted payloads, per-key permissions, exact retries, task groups, owner-only Undo, key replacement, optional report pickup, missing wake time, email opt-out, pending task review, duplicate bedtime saves and cancellation. The Smart approval fixture advances the local clock separately from the morning pickup test.
