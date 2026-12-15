# Ascension CRM website

Static website for Ascension CRM, a brand of Ascension Marketing Solutions LLC.

- `public/`: the site (home, terms, refund policy, privacy, form thank-you page)
- `netlify.toml`: Netlify publishes the `public` folder; there is no build step

Contact form submissions are handled by Netlify Forms (form name `contact`).
Contact email, phone and booking link are set in `CONFIG` at the top of the script in `public/index.html`.

## Client pages
- `/clients/mig/`: Mission Infrastructure Group proposal, sample demos and 50% deposit checkout (noindex, not in the nav). Preview of their refreshed site at `/clients/mig/preview/`.
- Checkout function: `netlify/functions/mig-checkout.mjs` at `/api/mig-checkout`. Prices are fixed in the function. Needs `STRIPE_SECRET_KEY` in Netlify environment variables, then a redeploy.
