# Supabase setup: optional username accounts

Everyone can edit, preview, print/PDF and download/import JSON without signing in. Accounts add private cloud saves, a searchable list of the latest 200 weeks, and the last 20 previous versions per week. Signing in preserves an unsaved guest draft; saving it is explicit. If that week already exists, the app refuses to overwrite it until you load the existing record. Download a backup before reloading conflicting edits.

## 1. Create a project

Create a free Supabase project and retain its database password securely. Pick a region close to your users and your Vercel function. No payment upgrade is required by this implementation.

Open **SQL Editor**, paste the complete contents of `supabase/schema.sql`, and run it once on a new project. It creates the `menus` and `menu_versions` tables, validates menu data, enables row-level security, and adds the version-history trigger. Do not disable RLS. The schema is an initial migration, not a script to rerun over existing tables.

The application never uses the database password or a service-role key. Do not expose these in browser code.

## 2. Configure username/password authentication

In **Authentication → Sign In / Providers → Email**:

- Keep the Email provider enabled (Supabase's password authentication transport).
- Disable **Confirm email** for this username-only project.
- Enable new user sign-ups.
- Set minimum password length to **12**. The app accepts 12–128 characters. Use a password manager.
- Keep Supabase's authentication rate limits enabled. For a public launch, use Vercel Firewall rate limits for POST `/api/cloud` as available on your plan; account creation should not be unlimited.

There is **no email field** and no verification email. The server maps a case-insensitive username such as `Alice_1` to `alice_1@menu-users.invalid`, solely as an internal Supabase identifier. `.invalid` is not a deliverable email domain. Users never supply or receive email. Do not enable email confirmation or password-reset email flows for this project. Prefer a dedicated Supabase project for this app so these settings do not affect other apps.

Usernames are 3–24 ASCII letters, digits or underscores and cannot be renamed in this version. Supabase hashes and checks passwords; no password is stored in the menu tables or frontend storage.

**Recovery tradeoff:** there is no self-service forgotten-password recovery. Signed-in users can change passwords by entering their current password. If someone forgets it, the owner must verify their identity out of band and perform a password reset using Supabase's server-side Admin API (`updateUserById`) from a trusted administrative environment. Never add an unauthenticated reset route or put a service-role/secret key in this app. For sensitive data, username-only recovery may not be sufficient.

## 3. Configure the application

Under **Project Settings → API / API Keys**, copy the Project URL and **publishable key** (`sb_publishable_...`). A legacy `anon` key is also supported. A secret or `service_role` key is deliberately rejected.

An ignored `.env` template is created locally. Fill in:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
APP_ORIGIN=http://127.0.0.1:3000
CLOUD_MODE=1
HOST=127.0.0.1
PORT=3000
```

Run `npm ci` then `npm start`. Node loads `.env` automatically. `CLOUD_MODE=1` selects the cloud API locally and blocks the file-store API. Set it to `0` to return to the original local-file mode. Use exactly the origin you configure (127.0.0.1 and localhost are different origins). Never commit `.env`.

## 4. Configure Vercel

In the Vercel project **Settings → Environment Variables**, add:

| Variable | Production value |
| --- | --- |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key |
| `APP_ORIGIN` | Exact production origin, e.g. `https://your-project.vercel.app`, no trailing slash |

Vercel does not read your local `.env`. Do not upload it. `CLOUD_MODE`, `ADMIN_PASSWORD` and `DATA_DIR` are not needed on Vercel. Keep Preview variables separate; ideally use a separate test Supabase project. For dynamic Vercel preview URLs, omit `APP_ORIGIN` in Preview so the API checks against the deployment request host. Do not point previews at private production records unless explicitly intended.

The frontend stays in `public/`. `api/cloud.js` becomes a Vercel Node function and imports the shared server module. No persistent Vercel disk is used. Existing `npm ci` / `npm test` deployment checks remain in place. Redeploy after setting environment variables. Without Supabase variables the endpoint reports disabled and guest editing still works.

If you later switch to a custom domain, update `APP_ORIGIN` and redeploy. Cookies are host-specific; users sign in again on the new domain.

## 5. Verify before inviting users

1. Open the production site signed out: edit a menu, switch languages, preview, and download JSON without an account. Sign-in fields are collapsed by default.
2. Create account A, save a menu, change it and save again. History should show the week; previous versions should contain the older content.
3. Sign out. Private menu history and editor data should clear. In another browser/profile create account B: A's menus must not appear.
4. Return to A, select an older version, review it in the editor and explicitly save to restore it. The replaced version is archived too.
5. Change a password, sign in with the new one, and check the old one fails.
6. Try stale simultaneous edits: the second save must report a conflict, preserving its draft for download.

Automated tests execute the SQL in embedded PostgreSQL and test RLS with two user IDs, unauthorized access, stale revision checks, CSRF, input limits, cookie flags, and token refresh. These do not replace the real hosted checks above; the Supabase project and credentials must exist first.

Session tokens stay in HttpOnly, SameSite cookies, with Secure enabled in production. Browser JavaScript never receives the tokens or API key. Every request validates the user with Supabase, uses that user's token for RLS, and checks the expected account to prevent stale tabs from writing into another account. API responses are private/no-store. Password updates require the current password and revoke refresh sessions; existing access tokens can remain valid until their Supabase expiry.

Export important menus as JSON periodically. The 20-version history is a convenience, not an independent disaster-recovery backup. Free Supabase projects can pause after low activity; guest editing continues to work while cloud access is unavailable.

References: [Password auth](https://supabase.com/docs/guides/auth/passwords), [API keys](https://supabase.com/docs/guides/getting-started/api-keys), [Row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Menu sharing (existing and new projects)

After running `schema.sql`, run `supabase/sharing.sql` in the Supabase SQL Editor. Existing projects should run **only `sharing.sql`**, not rerun the initial schema. The sharing migration is safe to rerun and does not delete menus. No additional environment variables or privileged keys are needed.

Signed-in users can save a week, enter another existing username under Menu sharing, and share a read-only snapshot. The recipient selects Refresh shares, opens the menu, and can copy it into their editor. Copying asks before replacing the draft; saving updates only the recipient's own week. Later changes to the original are not synced: share that week again to update the shared snapshot.

Senders can revoke a share. Revocation prevents future access but cannot remove copies already saved or downloaded. Shares and history are private to their authorized users; sharing never grants access to the original menu or its version history. There is a limit of 100 outgoing shares per account. Both incoming and outgoing shares appear in the list (latest 200).
