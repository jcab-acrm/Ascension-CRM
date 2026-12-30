# Ascension CRM website

Static website for Ascension CRM, a brand of Ascension Marketing Solutions LLC.

- `public/`: the site (home, terms, refund policy, privacy, form thank-you page)
- `netlify.toml`: Netlify publishes the `public` folder; there is no build step

Contact form submissions are handled by Netlify Forms (form name `contact`).
Contact email, phone and booking link are set in `CONFIG` at the top of the script in `public/index.html`.

## Client pages
- `/clients/mig/`: Mission Infrastructure Group proposal, sample demos and 50% deposit checkout (noindex, not in the nav). Preview of their refreshed site at `/clients/mig/preview/`.
- Checkout function: `netlify/functions/mig-checkout.mjs` at `/api/mig-checkout`. Prices are fixed in the function. Needs `STRIPE_SECRET_KEY` in Netlify environment variables, then a redeploy.
- `/clients/auto-care-center/`: growth plan with prices and checkout (noindex, not in the nav). Checkout function: `netlify/functions/auto-care-checkout.mjs` at `/api/auto-care-checkout`, paid in full, prices fixed in the function and repeated in the page's `data-price`. Until `STRIPE_SECRET_KEY` is set, the page says online payment isn't open and shows email and phone instead. It opens by itself after the key is added and the site is redeployed.

## Quick Start offer (`/quick-start/`)
- Offer page with checkout at `/quick-start/`, banner in the home page Packages section, thank-you page linking to `/start/`.
- Checkout function: `netlify/functions/quickstart-checkout.mjs` at `/api/quickstart-checkout`. Paid in full. $174.50 (50% off $349) until Dec 31, 2026, 11:59 PM Eastern (`offerEnds`), then $349. The server decides the price; the pages hide the offer badge and show $349 after that time without a redeploy. Same end time is written in both pages' scripts.
- Needs `STRIPE_SECRET_KEY` in Netlify environment variables (same key as the MIG checkout), then a redeploy.

## Client portal (`/portal/`)

Clients sign in with Netlify Identity to see where their website stands, what's built, recommended upgrades, and to send change requests. Unlisted and noindex.

- `public/portal/index.html`: the client portal (English and Spanish).
- `public/portal/admin/`: admin page to update a client's stage, feed, lists and upgrades, answer requests, and link people to clients.
- `netlify/functions/portal.mjs` (`/api/portal`) and `portal-admin.mjs` (`/api/portal-admin`), with shared code in `netlify/lib/portal-lib.mjs`.
- Client data lives in the Netlify Blobs store `portal`, never in this public repo. The only seed is Just N Case (`netlify/lib/seed/just-n-case.mjs`), copied from its public website.
- Access: role `client-<slug>` sees only that client; role `admin` sees and edits all. Set roles from the admin page or the Netlify Identity page.
- New requests are also posted to the Netlify form `portal-request`, so form alerts see them.
- `public/portal/auth.js` is built from `@netlify/identity` with `npm run build:auth` and committed (Netlify runs no build here).
- Tests: `npm run test:portal` (add `JSDOM_PATH=/path/to/jsdom/lib/api.js` to also test the pages).

Setup in Netlify (dashboard only): Identity on, Registration "Invite only", Google login on. Netlify sign-in, invite and reset links land on the home page, which forwards them to `/portal/`.
Optional: `PORTAL_AGENT_KEY` (32+ characters) lets agents read and update the portal with the `x-portal-key` header. Leave unset until wanted.

## Customer success stories
- Home page section `#work` lists stories as `<article class="story">` cards. To add a client, copy the Just N Case card, then copy `public/success-stories/just-n-case/` to a new folder and change its text.
- Screenshots live in `public/success-stories/img/` (JPEG, about 1264px wide for computer shots, about 490px for phone shots).
- Only use facts and photos the client has made public, and no quotes or testimonials unless the client gave them for this use.
