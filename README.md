# Creaciones Laurita

Online store for dresses and accessories. Vite, React and TypeScript.

```
npm install
npm run dev
npm test
npm run build
```

## Accounts (Supabase)

Without settings the store runs on the example catalogue, keeps favorites and the bag on the
device and says accounts are not available yet. To turn accounts on, give the build these two
variables (environment or a local, untracked env file):

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable (public) API key |

Both are public and end up in the browser bundle. Never give the client, or any variable
starting with `VITE_`, the service-role credential.

Project setup:

1. Run `supabase/migrations/0001_catalog_and_accounts.sql`, then `supabase/seed.sql` (SQL editor or CLI).
2. Authentication, Email provider: keep **Confirm email** on and set the minimum password length to **8**.
3. Authentication, URL configuration: set the site URL and allow `<site>/cuenta` as a redirect URL
   (confirmation and password recovery links return there).
4. Configure your own SMTP sender before launch; the built-in one is heavily rate limited.

Later migrations must grant each new table explicitly: the first one turns off the default
grants to the client roles.

The database rules are tested locally with PGlite (`src/db/schema.test.ts`), with a stand-in
for Supabase's `auth` schema and roles.

Email links use the PKCE flow: a password recovery link must be opened in the same browser that asked for it.
