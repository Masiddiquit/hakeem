# Hakeem

A private timeline for one person's waking day. Keep concurrent activities, look up a specific minute from last year, and download the results. Each installation belongs to one owner.

**[Run a sample](#try-it-locally) · [Install your own instance](docs/INSTALL.md) · [Time accounting](docs/TIME.md) · [Integrations](docs/INTEGRATIONS.md) · [Security](SECURITY.md) · [Testing](docs/QA.md)**

## What works

| View | Use it to |
| --- | --- |
| Today | Set wake-up, work status and bedtime. See full journey times and recent activities. |
| Timeline | Review concurrent work, personal time, breaks, travel and deliveries. Hold or resume a timer, review all five statuses, preview changes and confirm deletions. |
| Dashboard | Inspect a month or year, drill into a week or day, and export the selected period as CSV, HTML or a print-ready report. |
| History | Filter activity titles and notes by words, dates, time of day and type. Find the activity occupying a minute even if it started the night before. |
| Reports | Download a daily CSV with totals, a standalone HTML report, or use the print dialog to save a PDF. History exports just the matching rows. |
| Tasks | Create and rename lists, including empty ones. New named lists are shared with the paired Hermes agent by default. Full website access includes every list and unfiled task. In limited mode you can stop sharing individual lists. Edit, move, complete, reopen or remove a task and start a linked timer. Completing a task does not create a time entry. |
| Assistant | Review private Hermes proposals, manage automatic saves and set up the morning briefing and automatic or reviewed bedtime emails. |
| Settings | Manage your name, categories, custom types and statuses. Follow the system appearance or switch themes. Export all saved records as private JSON. |

**Task scheduling.** Set an optional priority, category, due date and Eastern time. Postpone keeps the task ID and other details. An arrival city overrides the list location for city-based views. It uses the last confirmed city and does not change your check-in. All tasks remain visible in All tasks.

Daily, weekly and monthly tasks create one next occurrence when completed. Past occurrences keep their history. A monthly task on the 31st uses the last day of shorter months and returns to the 31st when possible. The spring daylight-saving gap moves a nonexistent time forward one hour. Change or stop a series by editing the newest open occurrence. Task dates and conditions alone do not schedule notifications.

This release uses New York time. It has no public registration, analytics, third-party scripts or built-in AI credentials. No one else's installation is required.

## Try it locally

Install [Node.js 22 or newer](https://nodejs.org/). In GitHub choose **Code → Download ZIP**, extract the archive and open the folder containing `package.json` in your terminal. Alternatively clone your copy with Git.

~~~sh
npm test
npm start
~~~

Open [localhost:4180](http://127.0.0.1:4180). Demo entries are imaginary. Try **History → Search by date & time → At time → 00:20** to see a shift overlapping a break. Reload to discard changes. Stop the server with Ctrl+C. There are no npm dependencies to install.

For a [persistent installation](docs/INSTALL.md), create **your own** Supabase and Vercel projects. The preview is separate from the deployed application. No production configuration is bundled with this repository.

## Architecture

- `public/` contains a responsive browser UI and the time calculation module.
- `api/records.js` is the Vercel function. It validates the owner's Supabase access token and uses the owner's permissions for database operations.
- `supabase/migrations/` defines the owner binding, records and database access policies.
- `scripts/` separates a temporary local preview from the production build.
- `test/` covers calendar boundaries, time allocation, history, CSV formatting and the API.

## Current limits

The tracker loads saved days in batches on sign-in and filters locally. Use Settings to refresh after changes on another device. A stale revision is rejected. Export a backup regularly. The JSON file is a raw export, with an option to restore a missing day after review.

Optional [Hermes drafts and outgoing reports](docs/INTEGRATIONS.md) use separate revocable keys. By default the owner approves each draft. Smart approval allows routine saves with an undo control. Website access lets Hermes manage all tracker records and open the website through a short browser session. The independent Google sender requires setup and authorization. Incoming email, calendar, reminder sync and automatic Hourline imports remain offline.

## Using the source

You may download and run your own copy with your own infrastructure. This does not grant access to another person's deployment, database or provider accounts. See [USE.md](USE.md).
