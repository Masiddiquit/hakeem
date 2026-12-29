# Privacy and deployment

A copy of the source does not include a live URL, account credentials or personal records. Keep the database owner binding private. The public sign-in screen is the only unauthenticated application view. The website uses host-only Secure, HttpOnly, SameSite=Lax cookies. It checks the owner before handling records, renews through Supabase when needed and coordinates requests across tabs with Web Locks where supported. Cookie access requires the website's custom request header. Keep the API same-origin and never enable permissive CORS. The site stores only the theme and a pending sign-out marker in local storage. Recovery and invite tokens are handled separately.

Keep me signed in on this device is checked by default. The refresh cookie lasts up to one year from issue or renewal, subject to the browser and Supabase session rules. Uncheck the box for browser-session cookies. Always sign out before leaving a shared device, as browsers can restore previous sessions. If sign-out fails, reconnect and reload to retry before leaving. Clearing site cookies, a revoked session or a security policy can require another sign-in.

An authenticated request must match the configured UUID at the server and satisfy the database policies. The API cannot use an administrative key. Keep public signups disabled. A stale write should produce a conflict. Do not bypass it by blindly retrying. Keep backups outside version control.

Use private vulnerability reporting when available. Never paste passwords, real logs, private database exports or session tokens into a public issue.
