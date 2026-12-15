# Ascension CRM website

Static website for Ascension CRM, a brand of Ascension Marketing Solutions LLC.

- `public/`: the site (home, terms, refund policy, privacy, form thank-you page)
- `netlify.toml`: Netlify publishes the `public` folder; there is no build step

Contact form submissions are handled by Netlify Forms (form name `contact`).
Contact email, phone and booking link are set in `CONFIG` at the top of the script in `public/index.html`.
