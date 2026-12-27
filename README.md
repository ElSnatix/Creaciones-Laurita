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

1. Run `supabase/migrations/0001_catalog_and_accounts.sql`, then
   `supabase/migrations/0002_colors_and_variants.sql`, then `supabase/seed.sql` (SQL editor or CLI).
   0002 deletes saved bags and the old per-size stock; products and favorites stay.
2. Authentication, Email provider: keep **Confirm email** on and set the minimum password length to **6** and Password Requirements to **lowercase, uppercase letters, digits and symbols** (the sign-up form shows and checks the same rules).
3. Authentication, URL configuration: set the site URL and allow `<site>/cuenta` as a redirect URL
   (confirmation and password recovery links return there).
4. Configure your own SMTP sender before launch (see Auth emails). The built-in one sends at most 2 emails
   per hour and only to members of the Supabase team: shoppers get no confirmation or recovery email.

Later migrations must grant each new table explicitly: the first one turns off the default
grants to the client roles.

The database rules are tested locally with PGlite (`src/db/schema.test.ts`), with a stand-in
for Supabase's `auth` schema and roles.

Email links use the PKCE flow: a password recovery link must be opened in the same browser that asked for it.

## Inventory

The owner manages stock in the Supabase table editor, in three tables:

- `products`: one row per reference (name, category, audience, price, `active`).
- `product_colors`: the colors of each reference (`name`, `swatch` as `#rrggbb`, `image`,
  `image_alt`, `image_is_sample`, `sort_order`). The first color is the one the catalogue shows.
- `product_variants`: the stock, one row per reference, color and size.

To add a color, insert its row in `product_colors` (put the photo in `public/products`, set
`image_is_sample` to false for a real photo), then one row in `product_variants` per size with its
`stock`. A product without colors is not shown in the store.

Valid sizes, written exactly like this:

- Audience `Bebé`: `0-6 meses`, `6-12 meses`, `12-18 meses`, `18-24 meses`, `24-36 meses`.
- Audience `Niña` and category `Conjuntos`: `4`, `6`, `8`, `10`, `12`, `14`, `16`.

The database rejects a size that does not fit the product, and refuses to rename or delete a color or
size while an unpaid order holds it: wait until the order is paid or expires (two hours at most).

## Checkout and payments (Wompi)

The shopper fills in their details at `/comprar` and pays on Wompi Web Checkout; card data never
reaches this store. The server prices every order from its own catalogue (the browser sends only
product, color, size and quantity), reserves the stock for two hours and signs a Wompi link that expires
in 30 minutes, or when the reservation ends if that is sooner. One email or phone can hold at most
3 open unpaid orders at a time. That limit does not stop someone who changes both on every order:
add a challenge or a per-client limit before launch.

The browser tab keeps the unfinished checkout form (in `sessionStorage`, cleared when the order is
created, in every open tab on sign-out, and
when a different account signs in) and links back to its unpaid order from the bag and the
checkout. Wompi returns the shopper to `/pedido/<code>`, which only shows what the server
recorded: a payment counts only when Wompi's signed event arrives and the transaction read back
from the Wompi API matches the order's amount and currency.

Pricing rules (in `create_order`, `supabase/migrations/0003_orders_and_payments.sql`; the bag shows
the same with `src/lib/pricing.ts`, and `src/db/orders.test.ts` keeps both equal):

- Shipping: one flat cost per order in `public.store_settings` (set to COP 20,000 by the migration).
  Change it with `update public.store_settings set shipping_cop = <pesos>;`. Setting it to `null`
  stops online orders and the checkout offers WhatsApp instead.
- Dress discount: with 3 or more dress or set (Conjuntos) units in one order (any model or size),
  each of those units costs COP 10,000 less, never below zero. Accessories neither count nor get it;
  shipping is not discounted.

Setup, once the Wompi account exists:

1. Run `supabase/migrations/0003_orders_and_payments.sql` after 0002. Where `pg_cron` is available it
   schedules the release of unpaid reservations every 5 minutes; without it they are released when
   the next order is placed.
2. Deploy the two Edge Functions without the platform JWT check (create-order accepts guests and
   verifies a signed-in user's token itself; Wompi sends no token, the event checksum authenticates it):
   `supabase functions deploy create-order --no-verify-jwt` and
   `supabase functions deploy wompi-events --no-verify-jwt`.
3. Set these Edge Function secrets (names only here; values come from the Wompi dashboard,
   Desarrolladores section, and never go in the repository or in any `VITE_` variable):

   | Secret | Meaning |
   | --- | --- |
   | `WOMPI_PUBLIC_KEY` | Public key, `pub_test_...` (sandbox) or `pub_prod_...` (production); it also selects the Wompi API |
   | `WOMPI_PRIVATE_KEY` | Private key of the same environment, `prv_test_...` or `prv_prod_...`; reads each transaction back from the Wompi API. Optional in the sandbox; without it production does not sell |
   | `WOMPI_INTEGRITY_SECRET` | Integrity secret, signs the checkout link |
   | `WOMPI_EVENTS_SECRET` | Events secret, verifies the event checksum |
   | `SITE_URL` | Public address of the store, e.g. `https://<domain>` (Wompi returns to `<SITE_URL>/pedido/<code>`). With a production key it must be `https`, or no order or payment link is created (Wompi events are still recorded) |
   | `ALLOWED_ORIGINS` | Comma-separated origins allowed to call create-order (the store's web addresses) |

   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase. If any
   secret is missing both functions refuse to work (answer 500) instead of guessing.
4. In the Wompi dashboard set the events URL to
   `https://<project-ref>.supabase.co/functions/v1/wompi-events`, for sandbox and for production.
   Wompi retries any answer other than 200 (after 30 minutes, 3 hours and 24 hours).
5. Test the whole flow with sandbox keys before switching to production keys. With a local `SITE_URL`
   the link carries no return address, because Wompi refuses local ones: after paying, go back to the
   store and open `/rastrear` or the pending order in the bag.

Orders that need the owner's attention (a different amount or currency, a second approved payment,
a voided payment, or a payment approved after the stock was released with nothing left) are marked
`needs_attention` with the reason in `attention_reason` on `public.orders`; money received is never
ignored. Check them in the Supabase table editor until an owner screen exists.

Shoppers who bought while signed in find their orders and codes in Mi cuenta → Mis pedidos
(`/cuenta/pedidos`).

Shoppers follow an order at `/rastrear` with its code and email. To move it along, edit the order in
the table editor: `fulfilment_status` (`new`, `preparing`, `shipped`, `delivered`, `cancelled`),
`carrier` and `tracking_number`.

The Wompi logic lives in `supabase/functions/_shared` without Deno-only code, so Vitest covers it
(`src/server/functions.test.ts`), including against the real database functions in PGlite.

## Auth emails (Spanish, sent as Creaciones Laurita)

Templates live in `supabase/templates/`; the subject is on the first line of each file.
Paste them in Authentication, Emails, Templates: `confirmation.html` into **Confirm signup**,
`recovery.html` into **Reset password**.

The sender name can only be changed with your own SMTP.

Without a domain, a Gmail account of the store works to start with (personal accounts send about 500
emails a day): turn on 2-Step Verification, create an app password, and in Supabase, Authentication,
Emails, SMTP Settings use host `smtp.gmail.com`, port `465`, the Gmail address as username and sender,
the app password (a secret: paste it only into Supabase) and sender name `Creaciones Laurita`.

With Resend and your domain:

1. Create a Resend account, add the domain and publish the DNS records it shows (SPF, DKIM) until
   the domain is verified.
2. Create a Resend API key with sending access (this is a secret: paste it only into Supabase).
3. In Supabase, Authentication, Emails, SMTP Settings: enable custom SMTP with host
   `smtp.resend.com`, port `465`, username `resend`, password = the API key, sender email
   `hola@<your-domain>`, sender name `Creaciones Laurita`.
4. Raise the email rate limit in Authentication, Rate Limits if needed.
