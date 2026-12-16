# Swift Supply

Swift Supply is a B2B branded merchandise studio. Customers can preview artwork on an interactive 3D ceramic mug, save designs, and submit bulk quote requests.

## Customer features

- Upload a PNG, JPG, or WebP company logo and view it wrapped on the supplied mug model.
- Choose front, back, left, right, or paired print locations. A second artwork file can be assigned to a separate side.
- Adjust the logo scale and export high-resolution mockup PNGs.
- Create an email-and-password account, save company details, and reopen saved mug designs.
- Save original artwork and generated mockups in a private Supabase Storage bucket.
- Request a quote for at least 20 mugs, then view quote status and accepted orders in the account page.
- Accept a quote after Swift Supply issues it; accepting creates an order record from the quote items.

## Supabase

The schema and quote functions are tracked under `supabase/migrations/` and have been applied to the connected Swift Supply project. They create customer profiles, designs, design files, quote requests and items, and orders and items. Row-level security limits customer records and private artwork to their owner. The artwork bucket accepts PNG, JPG, and WebP files up to 15 MB.

`supabase-config.js` contains the project URL and a browser-safe publishable key. Publishable keys are designed for client apps; row-level security protects customer data. Do not put a Supabase secret or service-role key in this repository.

The Supabase Auth redirect allowlist includes the Swift Supply Vercel preview pattern and `http://localhost:3000/**`. The project site URL remains `http://localhost:3000` as the fallback. For a production domain, add that domain to the Auth redirect allowlist and set it as the site URL.

## Quote workflow

Customer requests are saved with `pending_review` status. Staff review `public.quote_requests` and `public.quote_items`, then issue a quote with the approved amount and expiration. A customer can accept an issued quote from their account; the `accept_swift_quote` function creates the order and copies the quote items. Staff status updates currently happen in Supabase; an internal quote-management screen and email notifications have not been built yet.

Admin access is based on the Supabase Auth `app_metadata.role` claim set to `admin`. Set that claim only from a trusted server-side or Supabase admin tool. The client app never promotes users to admin.

## Project files

- `index.html` - studio, catalogue, quote form, and account dialog.
- `app.js` - mug customization, 3D mockup exports, and catalogue routing.
- `backend.js` - Supabase authentication, design persistence, customer dashboard, and quote workflow.
- `catalog.js` - product categories and availability records.
- `supabase/migrations/` - database schema, access policies, and quote acceptance function.
- `assets/cup.glb` and `cup-model.js` - supplied mug model and embedded model data.

## Current scope

Only the everyday ceramic mug has a tested 3D customizer. Other catalogue entries are informational placeholders until their specifications and models are confirmed. Prices are indicative estimates; quote prices are confirmed by Swift Supply. Payment collection, production tracking, fulfillment updates, and a native iOS/Android app are future work.

