# Install Hakeem

Use a dedicated project for each owner. Never reuse another application's database. Preview builds and local sample data do not need any account.

## 1. Prepare a private Supabase project

1. Create a project in [Supabase](https://supabase.com/dashboard). Check the price and quotas in your own organization.
2. In Authentication settings turn off **Allow new users to sign up**, anonymous sign-ins and any unused external providers. Keep email/password sign-in available.
3. In **Authentication → Users**, create your own email/password user through the dashboard. Verify the email and copy the user UUID. Keep the password in your password manager.
4. Open the SQL editor. Run [001_private.sql](../supabase/migrations/001_private.sql) once. It creates two new tables and enables row-level security.
5. Replace the placeholder below with your own user UUID and execute this one statement privately. Never commit the filled-in version.

~~~sql
insert into public.hakeem_owner (uid) values ('YOUR_AUTH_USER_UUID');
~~~

The single allowed row is the account binding. The app cannot register or replace an owner. Each record contains a date or the word `tasks`, a JSON body and an integer revision. Dates are waking dates. No sample rows are inserted.

6. Check that the Data API is enabled and exposes the public schema. The migration grants only the access needed by authenticated users. Anonymous roles have no table access. Check the Supabase security advisors before using personal records.

## 2. Deploy to Vercel

Copy the source to your own GitHub repository. In [Vercel](https://vercel.com/new), import your repository. Choose **Other**, the root directory and Node 22 or 24. The included configuration builds the public files into `dist` and routes requests to the Node function in `api/`.

Enter these variables in the project's **Production** environment. Use no public frontend prefixes.

| Name | Value |
| --- | --- |
| SUPABASE_URL | Project URL, beginning with https and without a trailing slash |
| SUPABASE_PUBLISHABLE_KEY | Publishable key from the same project's API keys |
| OWNER_UID | Exact UUID bound in step 5 |

Do not use the database password, a secret key or a service role key. Only deploy trusted revisions. Keep production variables away from pull request previews.

Deploy, then open the HTTPS URL and sign in. If any setting is missing the API refuses to serve data. To update a setting, redeploy. The sign-in page may be visible at the public URL. Only the bound account can open its records. To hide even the sign-in page, check availability of additional deployment protection on your Vercel plan.

## 3. Verify before using the tracker

- In a signed-out window verify that no records or sign-up controls appear. The records endpoint must reject unsigned requests.
- Sign in, choose a test date, save a wake time, enter a sample activity, refresh and sign in again. Confirm persistence.
- In two windows, edit the same day. The second stale save must be rejected. Copy unsaved changes before reloading.
- Search by time and download a CSV. Use **Print / save PDF** in a browser that supports PDF output.
- Test a bedtime after midnight and an off day. Inspect the time balance before using it for real records.

## Operations

Run `npm test` and `npm run build` before deploying changes. The build produces no private files. Protect exported reports and backups. Check the provider's current recovery options and quotas. A code rollback does not roll back database changes. Test migrations on an independent project before updating an existing instance.

References — [Supabase Auth](https://supabase.com/docs/guides/auth), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Vercel environment variables](https://vercel.com/docs/environment-variables).
