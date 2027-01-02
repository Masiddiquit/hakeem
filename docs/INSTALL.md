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

For the Assistant page, apply the [private assistant migration](../supabase/migrations/20261229011726_private_assistant_bridge.sql) once after the base schema. Then apply the [opt-in list migration](../supabase/migrations/20261229013105_opt_in_task_lists.sql) once. Apply the [smart approval migration](../supabase/migrations/20261229090800_smart_approval.sql) followed by the [automatic bedtime migration](../supabase/migrations/20261230015000_automatic_bedtime.sql) once each. Apply the [city memory migration](../supabase/migrations/20261230212000_city_memory.sql), then the [persistent task lists migration](../supabase/migrations/20261231040000_persistent_task_lists.sql). Apply [Smart task changes](../supabase/migrations/20261231040500_smart_task_changes.sql), [website access](../supabase/migrations/20261231041000_website_access.sql) and [browser delegation](../supabase/migrations/20261231041500_browser_delegation.sql) in that order. Apply [recurring tasks](../supabase/migrations/20270102000100_recurring_tasks.sql) before deploying the task scheduling controls. The trigger creates one successor when an open repeating task is completed. Existing rows are not rewritten. See [connection instructions](INTEGRATIONS.md).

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
- Sign in, choose a test date, save a wake time, enter a sample activity, refresh and confirm the day appears without another login. Close and reopen the browser with **Keep me signed in on this device** selected. Verify **Settings → Sign out** clears the session and reloading returns to sign-in.
- In two windows, edit the same day. The second stale save must be rejected. Copy unsaved changes before reloading.
- Search by time and download a CSV. Use **Print / save PDF** in a browser that supports PDF output.
- Test a bedtime after midnight and an off day. Inspect the time balance before using it for real records.

## Operations

Run `npm test` and `npm run build` before deploying changes. The build produces no private files. Protect exported reports and backups. Check the provider's current recovery options and quotas. A code rollback does not roll back database changes. Test migrations on an independent project before updating an existing instance.

References — [Supabase Auth](https://supabase.com/docs/guides/auth), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Vercel environment variables](https://vercel.com/docs/environment-variables).

## Optional display name and password invitation

Set OWNER_DISPLAY_NAME in the production environment if you want a personal greeting. This value is only returned after an owner signs in. The application uses a Supabase email and password, not the owner's email provider password. Set Site URL to your exact production HTTPS address before inviting the owner. For the invitation flow, use the Supabase Users dashboard to invite the owner, bind that user's UUID and configure production before following the invitation. The private password setup form accepts Supabase invite and recovery links with an access token in the URL fragment. Never publish or forward these links.

The Vercel preview build uses fictional days in temporary memory. It is isolated from production. Do not enter personal data into it. The production build always requires owner authentication.

## Invitation setup

To choose your own password by email, configure the Supabase Authentication Site URL to the HTTPS origin of your deployment. From Authentication → Users, use **Send invitation** for your own address. Bind the invited account UUID in step 5, set the production variables, and deploy before opening the invitation. Use the link to set a password of 12 to 128 characters. Sign in again after saving. The sign-in email can be a Gmail address. Gmail inbox access and Google OAuth are separate.

The optional server variable `OWNER_DISPLAY_NAME` controls the greeting. Keep owner-specific values outside version control.
