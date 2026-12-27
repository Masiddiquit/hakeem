# Privacy and deployment

A copy of the source does not include a live URL, account credentials or personal records. Keep the database owner binding private. The public sign-in screen is the only unauthenticated application view. The browser holds an access token in memory for the active session and stores only the appearance preference locally. Reloading or expiry requires sign-in. Sign out on shared devices and protect the device itself.

An authenticated request must match the configured UUID at the server and satisfy the database policies. The API cannot use an administrative key. Keep public signups disabled. A stale write should produce a conflict. Do not bypass it by blindly retrying. Keep backups outside version control.

Use private vulnerability reporting when available. Never paste passwords, real logs, private database exports or session tokens into a public issue.
