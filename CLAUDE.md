# paidiaconsulting.com - notes for Claude

Read this before changing anything. It explains how the site is built and run, and what must not break.
Owners: David and Nikki Gérouville-Farrell (Paidia Consulting Ltd). Design: Nikki. Build and plumbing: David.

## The three things that matter most

1. **This repository is PUBLIC on GitHub.** Anything committed, including history, can be read by anyone.
   Never commit client material, passwords, tokens, personal data or private notes.
   Client decks are kept outside this repo and must never be added to it (`.gitignore` blocks
   `presentations/awin/` and `presentations/gosh/` as a safety net).
2. **A push to `main` goes live in about 90 seconds** (Railway auto-deploys from GitHub). Work on a
   branch, check locally, then merge. To undo a bad release, revert the commit and push; the
   pre-redesign site is tag `october-2026-website`.
3. **The site pages are BUILT. Never hand-edit the `.html` files or `assets/` in the repo root.**
   They are overwritten by every build. Edit the source in `site-src/b4/` (or the build in
   `site-src/build/`) and run `site-src/publish.sh`.

## STOP before replacing images: check the spelling and the photo

**Before you replace any image that has words in it or any lesson card, or copy a new export over
`site-src/b4/`, open each incoming image and look at it.** This applies whoever asks, including Nikki. The
design files the images are exported from may still have the old mistakes and the old photo, so a fresh
export can bring them back.

On 22 Nov 2026 the four Lightning Lesson cards (`site-src/b4/assets/lessons/ll-2026-*.webp`, each in a
1320 and a 660 size) were corrected in the exported images themselves. Any replacement must have:

- **Gérouville**, with the accent on the first e (never "Gerouville")
- **Lightning** (never "Lightening")
- **The newer photo of David**: navy open-neck shirt on a plain lilac background (never the older one in a
  suit jacket and pale blue shirt, outdoors). The cards now in the repo show the right one, so compare with
  them. The photo check is only for the cards. The black and white portrait elsewhere on the site is a
  different image, and the jacket in that one is fine.

Check both sizes of every card. These are all inside the picture, so searching the code won't find a mistake.
If a new image has any of these wrong, don't copy it in, commit it or push it: tell whoever asked what is
wrong, keep the current image, and ask for a corrected export.

## How the site is put together

```
site-src/b4/            Nikki's design as she delivers it (the source of truth for content and look)
site-src/build/         optimise.py + config.json + integrations.js + vendor/ (fonts, GSAP, logo files)
site-src/publish.sh     builds b4 -> site-src/dist, then copies the pages and assets/ into the root
*.html, assets/         BUILD OUTPUT, served to visitors - do not edit by hand
presentations/          public talk decks (link-only, not indexed) - NOT touched by the build
oasis/                  hidden redirect to a separate app - keep
google3aa5e6c347787cd4.html   Google Search Console ownership file - NEVER delete
Caddyfile, start.sh, railpack.json   how the server runs (see Operations)
```

### Editing workflow

1. Change `site-src/b4/` (copy, layout, CSS, images), or drop in Nikki's next exported version over it.
   Before any image is replaced, do the spelling and photo check above ("STOP before replacing images").
2. Run `site-src/publish.sh`. It needs macOS `/usr/bin/python3`, `npx` (Node, for PurgeCSS 6.0.0)
   and the `trash` command (built into recent macOS).
3. Check it locally (see Testing), review `git status` / `git diff`, commit, push.

**Design system 2.0, draft 4 (17 Dec 2026, branch `design-system-2-draft-4-2026-12-17`).** The new look is
one CSS block at the very end of `site-src/b4/assets/site.css` and `site.min.css`, headed
`Paidia design system 2.0, draft 4`. Keep it last (after the colour-flow block) and carry it over when a new
export replaces `site-src/b4/`, together with the markup touches it needs: a `data-page` attribute on every
`<body>`, the still fox (`assets/brand/fox-still.png`, class `d4s-fox`) in the closing band or footer, and on the
home page the featured-quote script `assets/quotes-feature.js` / `.min.js`, the logo on the first three quotes,
the split figures (`cs-fig` + `cs-unit`), no hero film and no "See all our clients" link. The home logo row
moves on every screen with no pause button (Nikki's decision, 17 Dec, knowing it falls short of WCAG 2.2.2).
Also on that branch (17 Dec, afternoon): the block ends with **one type scale** (nine steps: 64/36, 60/44, 44/28, 28/22,
22/20, 20/18, 17, 15, 14px, desktop / 900px or less), written as one rule per element pattern from a measurement of
the built pages, and **every colour, corner and shadow in `site.css`, `site.min.css` and the pages' own styles was
moved to the nearest design system token**. After a new export, re-run both steps rather than editing by hand; the
scripts and how to run them are kept in the shared business folder, not in this public repository. Lesson rows on
What we offer and Latest news carry `data-start` (UTC): a lesson turns into "watch the recording" by itself two hours
after it starts, so a new lesson row needs that attribute.

If Nikki's new version renames or restructures something the build relies on, the build stops with
an `assert` message naming the page and the text it expected. Read the matching step in
`optimise.py` and update it; don't delete the check.

### What the build does (`site-src/build/optimise.py`)

The comments in `optimise.py` are the detailed reference. In order, the steps are:

| Step | What it does |
|---|---|
| `shell` | Merges a wrapper document the original `index.html` was saved inside |
| `fixes` | Home page title; curly quotes in the course page description; desktop menu labels never wrap |
| `privacy` | Applies the approved privacy-policy updates (see Privacy) on top of Nikki's `privacy.html` |
| `formnotes` | Adds the one-line privacy note under the course, learn and booking forms; contrast fix on the navy course panel; the "sent" look for forms |
| `newlogo` | Copies the current logo stills and header animation from `vendor/logo/` |
| `fonts` | Self-hosts the Manrope font instead of loading Google Fonts |
| `css` | Inlines into each page only the CSS that page can use (PurgeCSS; classes starting `is-`/`has-` etc. are always kept, because scripts add them later) |
| `preload` | Preloads each page's main photo |
| `gsap` | Self-hosts the GSAP animation library instead of loading it from a CDN |
| `favicons` | Favicons from `vendor/logo/` |
| `social` | Link-preview tags and image |
| `integrations` | Writes `config.json` into `integrations.js` and adds it to every page (see below) |
| `prune` | Leaves out files no page uses |
| `notfound` | Makes `404.html` (the "page not found" page) work at any address: adds `<base href="/">` and keeps its in-page links on the current address |

The speed steps are invisible by design: each build was pixel-compared against Nikki's original.
Keep it that way. If you change how something looks, that is a design change for Nikki to agree.

## Forms, sign-ups and events (`site-src/build/config.json` + `integrations.js`)

Nikki's pages build an email draft (`mailto:`) when a form is sent. `integrations.js` replaces that:
it posts the form, shows her thank-you line (`.form-msg`), and on success hides the fields and shows
the line bigger with a tick (`form.is-sent`). On failure the form stays and a "please email us" line shows.

| What | Service | Notes |
|---|---|---|
| Contact form, workshop booking form | **Formspark** (`form_endpoint`) | Belgian, EU-hosted. Each submission is emailed to info@paidiaconsulting.com, which reaches both David and Nikki. Formspark only accepts posts from paidiaconsulting.com ("Allowed domains"), so form tests from localhost are rejected unless localhost is added there. Free allowance: 250 submissions in total, then a one-off top-up. |
| Email course sign-ups (course + learn pages) | **MailerLite** (`course_endpoint`) | Joins the "Email course" group. Single opt-in (no confirmation email). The endpoint replies `{"success":false}` with HTTP 200 on rejection, and the script checks for that. |
| Office hours buttons | **Luma** (`luma_url`, luma.com/paidia) | Monday 17:00-18:00 UK sessions. |

To change an endpoint or a thank-you message, edit `config.json` and run `publish.sh`. Leaving an
endpoint empty falls back to Nikki's email-draft behaviour.

The email course is "AI, from zero to “I get it”" (always curly quotes). The MailerLite automation that
sends it is not live yet. When it goes live, anyone who signed up earlier must be sent day one by hand,
because an automation only fires for people who join after it is switched on.

## Privacy and regulation (UK GDPR / PECR) - do not regress

- **The site makes no requests to outside servers when a page loads**: no Google Fonts, no CDNs, no
  analytics, no cookies, no tracking pixels, no embedded third-party widgets. The privacy policy
  promises this. Keep it true: self-host anything new, and check in the browser's network panel that
  every request goes to paidiaconsulting.com. (Form submissions going to Formspark/MailerLite when a
  visitor presses Send are fine; the policy covers them.)
- **The privacy policy must name every service that handles visitors' data.** Today: Formspark (forms),
  MailerLite (email course), Luma (events), plus hosting. Adding or swapping a service means updating the
  `privacy` step in `optimise.py` and checking that the service offers a data processing agreement (DPA)
  that covers UK data. Ask David before adding one.
- Every form says what the data is used for, next to the form. Keep that line if a form is redesigned.
- In MailerLite: keep open and click tracking OFF in emails, and don't use its AI writing tools or its
  AI-agent connection with subscriber data.
- Sign-up boxes (e.g. "send me updates") must never be ticked by default.

## Operations

- **Hosting**: Railway, one service, builder Railpack (not Nixpacks). `railpack.json` runs `start.sh`,
  which runs Caddy with the `Caddyfile`. Logs: `railway logs` (needs the Railway CLI, linked to the
  project).
- **Caddyfile**: cache headers (HTML 5 minutes, assets 1 hour); `noindex` on `/presentations/*`; short
  addresses redirect to the page (`/learn` or `/learn/` to `/learn.html`; add a new page's name to both
  `path_regexp` lines); any address that is not a page gets `404.html` with status 404 (`handle_errors`);
  `www.` redirects to the bare domain (needs a DNS record and a Railway custom domain to take effect);
  returns 404 for infrastructure paths (`/site-src/*`, `/Caddyfile`, `/start.sh`, `/railpack.json`, `/README.md`,
  `/CLAUDE.md`, `/.gitignore`, `/server/*`). Add new non-public files to that 404 list. Also (11 Dec 2026):
  security headers on every response; a `Link: rel="canonical"` header naming the one true address of each
  public page (the `@page` list); `/index.html` redirects to `/`; `/book.html` redirects to the course page
  for good and `/course.html` to Free updates until the email course opens (the pages stay in the build);
  videos are cached like other assets. Assets aren't fingerprinted,
  so a changed CSS/JS file can take up to an hour to reach returning visitors.
- **Retired, and staying retired**: `/files/` and `/msg/` (removed Oct 2026) and the password-protected
  client deck areas (removed Nov 2026). Don't bring them back on this site.
- **Search Console**: verified by `google3aa5e6c347787cd4.html` (see README). After big content changes,
  request re-indexing there.
- **`robots.txt` and `sitemap.xml`** (root, written by hand, not touched by the build): a new public page
  goes in `sitemap.xml` and in the Caddyfile's `@page` list. Do not add a `Disallow` for `/presentations/`:
  it would stop search engines seeing the `noindex` header those pages send.

## Testing a change before pushing

- Serve the repo locally with the real server config: copy `Caddyfile`, change `root * /app` to the repo
  path, run `PORT=8797 caddy run --config <copy> --adapter caddyfile`, and open http://localhost:8797.
- Check every page you touched at phone width (390 px) and desktop width, with no console errors and no
  missing files.
- For forms, fake the service's reply in the browser (e.g. Puppeteer request interception) rather than
  sending real submissions. Real ones use up the Formspark allowance and land in both inboxes.
- After pushing, re-check the live pages once Railway reports the deploy finished (`railway deployment list`).

## Writing style for anything on the site

- Nothing a visitor's browser receives names anyone other than David and the team on the team page: not in
  page text, form messages, style ids or code comments (8 Dec 2026). Check with
  `grep -rilE "nikki|veroni" *.html assets presentations` before publishing; it should print nothing.

- No em dashes: use " - " (space, hyphen, space).
- British spelling. Plain, direct wording; no marketing gloss.
- David's name in full: Dr David Gérouville-Farrell.
- The business is Paidia Consulting Ltd.
