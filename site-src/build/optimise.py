"""Build "B4 optimised/" from Nikki's untouched "B4 unzipped/".

Re-run from scratch whenever Nikki sends a new version: it never edits the source folder.
Every step is meant to be visually invisible; each one is checked with full-page pixel diffs
against the source (see README / Performance audit).

usage: python3 -I optimise.py [--steps fonts,shell]
"""
import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
SRC = PROJECT / "B4 unzipped"
OUT = PROJECT / "B4 optimised"
VENDOR = Path(__file__).resolve().parent / "vendor"

ALL_STEPS = ["shell", "fixes", "privacy", "formnotes", "newlogo", "fonts", "css", "preload", "gsap", "favicons", "social", "integrations", "prune", "notfound", "counter", "popup"]


def fresh_copy():
    if OUT.exists():
        subprocess.run(["trash", str(OUT)], check=True)
    shutil.copytree(SRC, OUT)


def pages():
    return sorted(OUT.glob("*.html"))


# --- Step: self-host Manrope ------------------------------------------------
# Google served the same variable woff2 for every weight; we keep its latin and latin-ext
# @font-face rules verbatim (weights, unicode-range, font-display) and only point them at
# our own copies. Cyrillic, Greek and Vietnamese subsets are dropped: no page uses them.

GOOGLE_LINKS = re.compile(r'<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>\s*')
FONT_FILES = {"latin": "manrope-latin.woff2", "latin-ext": "manrope-latin-ext.woff2"}


def font_face_css():
    css = (VENDOR / "fonts" / "google-manrope.css").read_text()
    rules = []
    for subset, body in re.findall(r"/\* (\S+) \*/\s*@font-face \{(.*?)\}", css, re.S):
        if subset not in FONT_FILES:
            continue
        body = re.sub(r"url\(\S+?\)", f"url(assets/fonts/{FONT_FILES[subset]})", body)
        body = " ".join(line.strip() for line in body.strip().splitlines())
        rules.append("@font-face{" + body + "}")
    assert len(rules) == 10, f"expected 5 weights x 2 subsets, got {len(rules)}"
    return "".join(rules)


def step_fonts():
    (OUT / "assets" / "fonts").mkdir(exist_ok=True)
    for name in FONT_FILES.values():
        shutil.copy2(VENDOR / "fonts" / name, OUT / "assets" / "fonts" / name)
    head = (
        '<link rel="preload" href="assets/fonts/manrope-latin.woff2" as="font" type="font/woff2" crossorigin>\n'
        "<style>" + font_face_css() + "</style>\n"
    )
    for page in pages():
        html = page.read_text()
        links = GOOGLE_LINKS.findall(html)
        assert len(links) == 3, f"{page.name}: expected 3 Google Fonts links, found {len(links)}"
        # The @font-face block goes exactly where the Google stylesheet link was, so the
        # cascade order relative to site.min.css is unchanged.
        first = GOOGLE_LINKS.search(html).start()
        html = GOOGLE_LINKS.sub("", html)
        html = html[:first] + head + html[first:]
        page.write_text(html)


# --- Step: per-page CSS, inlined ---------------------------------------------
# One 152 KB stylesheet serves all nine pages, and fetching it costs a round trip before
# anything can paint. Each page gets only the rules that can match it, inlined in <head>.
# PurgeCSS is fed the page AND every script, so classes that JavaScript adds later
# (is-playing, wm-playing, open...) are kept; state-class prefixes are safelisted on top.
# @keyframes, @font-face and custom properties are never removed.

PURGECSS = ["npx", "-y", "purgecss@6.0.0"]
STYLESHEET_LINK = '<link rel="stylesheet" href="assets/site.min.css">'
# "greedy" keeps any selector that mentions a state class anywhere (e.g. .site-header.is-scrolled).
# The CLI's --safelist only takes exact names, so the patterns go in a config file.
PURGE_CONFIG = """module.exports = {
  css: [%(css)s],
  content: [%(page)s, %(js)s],
  output: %(out)s,
  safelist: { greedy: [/(^|\\s|\\.)is-/, /(^|\\s|\\.)has-/, /wm-/, /ws-/, /^js$/, /^no-tr$/, /^on$/, /^open$/, /^in$/] },
};
"""
CSS_URL = re.compile(r"url\((['\"]?)([^)'\"]+)\1\)")


def purge_for(page, tmp):
    cfg = tmp / "purgecss.config.cjs"
    cfg.write_text(PURGE_CONFIG % {
        "css": repr(str(OUT / "assets" / "site.min.css")),
        "page": repr(str(page)),
        "js": repr(str(OUT / "assets" / "*.js")),
        "out": repr(str(tmp)),
    })
    subprocess.run(PURGECSS + ["--config", str(cfg)], check=True, capture_output=True, cwd=tmp)
    return (tmp / "site.min.css").read_text()


def rebase_urls(css):
    """The stylesheet lived in assets/; once inlined, its relative url()s must be rebased."""
    import posixpath

    def fix(m):
        q, u = m.group(1), m.group(2)
        if re.match(r"^(data:|https?:|/|#)", u):
            return m.group(0)
        return f"url({q}{posixpath.normpath(posixpath.join('assets', u))}{q})"

    return CSS_URL.sub(fix, css)


def step_css():
    import tempfile
    for page in pages():
        html = page.read_text()
        assert html.count(STYLESHEET_LINK) == 1, f"{page.name}: stylesheet link not found once"
        with tempfile.TemporaryDirectory() as d:
            css = rebase_urls(purge_for(page, Path(d)))
        html = html.replace(STYLESHEET_LINK, "<style>" + css.replace("</style", "<\\/style") + "</style>")
        page.write_text(html)


# --- Step: announce the main photo early ------------------------------------
# Inlining the CSS makes the HTML longer, so the browser reaches the page's main photo later.
# Nikki already marks that photo fetchpriority="high"; this step also preloads it from the top of
# <head> (as her home page already does for its hero), with the same srcset/sizes so the browser
# picks the same file and never downloads it twice.

HIGH_IMG = re.compile(r'<img\b[^>]*\bfetchpriority="high"[^>]*>')


def attr(tag, name):
    m = re.search(rf'\b{name}="([^"]*)"', tag)
    return m.group(1) if m else None


def step_preload():
    for page in pages():
        html = page.read_text()
        m = HIGH_IMG.search(html)
        if not m:
            continue
        srcset = attr(m.group(0), "srcset")
        if srcset and f'imagesrcset="{srcset}"' in html:
            continue  # already preloaded (home page hero)
        link = f'<link rel="preload" as="image" href="{attr(m.group(0), "src")}"'
        if srcset:
            link += f' imagesrcset="{srcset}" imagesizes="{attr(m.group(0), "sizes") or "100vw"}"'
        link += ' fetchpriority="high">\n'
        anchor = re.search(r'<link rel="preload"|<style>|<link rel="stylesheet"', html)
        html = html[:anchor.start()] + link + html[anchor.start():]
        page.write_text(html)
        print("  preloaded main photo on", page.name)


# --- Step: one document, not two (index.html) ---------------------------------
# B4's index.html was saved from an artifact viewer, so the real page sits inside a second
# <!doctype><html><head>...<body> shell. Browsers cope by pushing the real <head> into <body>.
# We keep the shell's small <style> (it applied first, so it goes first in the real <head>) and
# drop the duplicate tags, so the cascade - and the rendering - stay the same.

SHELL = re.compile(r'^<!doctype html><html><head>.*?(<style>.*?</style>)</head><body>\s*(?=<!doctype html>)', re.S | re.I)


def step_shell():
    for page in pages():
        html = page.read_text()
        m = SHELL.match(html)
        if not m:
            continue
        shell_style = m.group(1)
        html = html[m.end():]
        assert html.rstrip().endswith("</html>\n</body></html>") or html.rstrip().endswith("</body></html>"), page.name
        html = re.sub(r"\s*</body></html>\s*$", "\n", html)
        vp = re.search(r'<meta name="viewport"[^>]*>\n', html)
        html = html[:vp.end()] + shell_style + "\n" + html[vp.end():]
        page.write_text(html)
        print("  merged the artifact shell in", page.name)


# --- Step: host GSAP ourselves (index.html) ---------------------------------------
# Same GSAP 3.12.5 files the page loaded from cdnjs, served from our own origin, so a slow
# phone does not have to open a connection to a third server.

def step_gsap():
    dest = OUT / "assets" / "vendor"
    dest.mkdir(parents=True, exist_ok=True)
    for name in ("gsap.min.js", "ScrollTrigger.min.js"):
        shutil.copy2(VENDOR / "gsap" / name, dest / name)
    for page in pages():
        html = page.read_text()
        new = html.replace("https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/", "assets/vendor/")
        if new != html:
            page.write_text(new)
            print("  self-hosted GSAP in", page.name)


# --- Step: leave out files nothing refers to ------------------------------------
# Run last. The zip ships unminified twins of every script, the full stylesheet (now inlined),
# spare logo variants and so on. A file is kept if its path, its path inside assets/, or even
# just its file name appears anywhere in the built HTML, CSS or JS - deliberately generous, so
# a script that builds a file name from parts still finds its file. Only the build output is
# touched; the source folder keeps everything.

def step_prune():
    # Start from the pages and follow only the scripts/stylesheets they actually load, so comments
    # inside unused files (the unminified twins mention each other) can't keep each other alive.
    corpus, seen = "", set()
    queue = sorted(OUT.glob("*.html"))
    while queue:
        f = queue.pop()
        if f in seen:
            continue
        seen.add(f)
        text = f.read_text(errors="ignore")
        corpus += text
        for ref in re.findall(r'["\'(]([^"\'()\s]+\.(?:js|css))', text):
            target = (OUT / ref.lstrip("/")).resolve()
            if target.is_file() and target not in seen:
                queue.append(target)
    dropped = []
    for f in sorted((OUT / "assets").rglob("*")):
        if not f.is_file():
            continue
        rel = f.relative_to(OUT).as_posix()
        if f.suffix in (".js", ".css") and rel not in corpus:
            pass  # scripts/styles must be referenced by full path to stay
        elif rel in corpus or rel[len("assets/"):] in corpus or f.name in corpus:
            continue
        f.unlink()
        dropped.append(rel)
    print(f"  left out {len(dropped)} unreferenced files:", ", ".join(dropped))


# --- Step: square favicons for Google ------------------------------------------
# Nikki's pages use the 298x256 logo WebP as the tab icon. Google's search results want a square
# icon in a multiple of 48 px or they may show a grey globe (it happened in June 2026). This makes
# square PNGs of that same artwork, centred on a transparent square (the Apple touch icon gets the
# page's cream background, since iOS fills transparency with black), and declares them next to
# Nikki's own icon link. Needs ImageMagick (`magick`).

ICON_SRC = "assets/brand/fox-logo-2.webp"
ICON_BG = "#fdf5f0"  # the pages' theme-color


def step_favicons():
    src = OUT / ICON_SRC
    icons = OUT / "assets" / "icons"
    icons.mkdir(exist_ok=True)
    made = VENDOR / "logo"
    if (made / "favicon-32.png").exists():
        # The new logo's hand-made set: a fox-head crop for the small sizes (the full logo with its
        # lettering is unreadable at 16-48 px) and the full logo on cream for the Apple icon.
        for size in (32, 48, 96):
            shutil.copy2(made / f"favicon-{size}.png", icons / f"favicon-{size}.png")
        shutil.copy2(made / "favicon-180.png", icons / "apple-touch-icon.png")
    else:
        make_favicons_from(src, icons)
    add_icon_links()


def make_favicons_from(src, icons):
    for size in (32, 48, 96):
        subprocess.run(["magick", str(src), "-strip", "-define", "png:exclude-chunks=date,time", "-resize", f"{size}x{size}", "-background", "none",
                        "-gravity", "center", "-extent", f"{size}x{size}", str(icons / f"favicon-{size}.png")], check=True)
    subprocess.run(["magick", str(src), "-strip", "-define", "png:exclude-chunks=date,time", "-resize", "160x160", "-background", ICON_BG, "-gravity", "center",
                    "-extent", "180x180", "-flatten", str(icons / "apple-touch-icon.png")], check=True)


def add_icon_links():
    links = ('<link rel="icon" type="image/png" sizes="32x32" href="assets/icons/favicon-32.png">\n'
             '<link rel="icon" type="image/png" sizes="48x48" href="assets/icons/favicon-48.png">\n'
             '<link rel="icon" type="image/png" sizes="96x96" href="assets/icons/favicon-96.png">\n'
             '<link rel="apple-touch-icon" sizes="180x180" href="assets/icons/apple-touch-icon.png">\n')
    own = f'<link rel="icon" href="{ICON_SRC}">'
    for page in pages():
        html = page.read_text()
        assert html.count(own) == 1, f"{page.name}: Nikki's icon link not found once"
        page.write_text(html.replace(own, own + "\n" + links.rstrip("\n")))


# --- Step: forms, Luma, booking (only when config.json says so) -----------------
# build/config.json holds the form-service endpoint, the Luma link and the booking link. With all
# of them empty this step changes nothing, so the site keeps Nikki's email-draft behaviour.
# Otherwise it writes assets/integrations.js (from build/integrations.js, with the settings filled
# in) and loads it after site.min.js on every page.

CONFIG_FILE = Path(__file__).resolve().parent / "config.json"


def step_integrations():
    import json
    cfg = json.loads(CONFIG_FILE.read_text()) if CONFIG_FILE.exists() else {}
    keys = ("form_endpoint", "course_endpoint", "updates_endpoint", "luma_url", "booking_url")
    if not any(cfg.get(k) for k in keys):
        print("  nothing configured in config.json - forms stay as email drafts")
        return
    settings = {k: cfg.get(k, "") for k in keys}
    for k in ("course_field_names", "course_extra_fields", "course_no_cors"):
        settings[k] = cfg.get(k) or ({} if k != "course_no_cors" else False)
    settings["updates_groups"] = cfg.get("updates_groups") or {}  # topic tick box value -> MailerLite group id
    settings["messages"] = cfg.get("messages", {})
    js = (Path(__file__).resolve().parent / "integrations.js").read_text()
    assert "/*CONFIG*/{}" in js
    js = js.replace("/*CONFIG*/{}", json.dumps(settings, ensure_ascii=False))
    (OUT / "assets" / "integrations.js").write_text(js)
    # 10 Dec 2026: assets are cached for up to a day, so a changed script reached returning visitors
    # late (Nikki saw the old thank-you text). The address carries a short hash of the script, so a
    # new version is fetched as soon as the page (cached five minutes) is.
    import hashlib
    ver = hashlib.sha256(js.encode()).hexdigest()[:8]
    tag = '<script src="assets/site.min.js"></script>'
    for page in pages():
        html = page.read_text()
        assert html.count(tag) == 1, f"{page.name}: site.min.js tag not found once"
        page.write_text(html.replace(tag, tag + f'\n<script src="assets/integrations.js?v={ver}" defer></script>'))
    print("  integrations on:", ", ".join(k for k in keys if cfg.get(k)))


# --- Step: small fixes to Nikki's pages ----------------------------------------
# Content fixes agreed with David, applied on top of her source so her files stay as delivered.

HOME_TITLE = "Paidia Consulting | AI consultancy"


# The course page's description used straight quotes inside the attribute, which ended it at
# "AI, from zero to ". Curly quotes keep the whole sentence (David, 5 Nov).
COURSE_DESC_BROKEN = 'content="AI, from zero to "I get it": a free'
COURSE_DESC_FIXED = 'content="AI, from zero to “I get it”: a free'

# Desktop menu: when the header slides back in after scrolling up, the pill can be briefly narrower
# than its contents, and "Our work" / "Contact us" broke onto two lines (the pill grew taller and
# stayed that way). Menu labels never wrap on desktop; nothing else changes. Appended to the
# stylesheet before the css step, so it is inlined like the rest.
MENU_NOWRAP_CSS = "\n@media (min-width:901px){.site-header .nav a{white-space:nowrap}}\n"
# Short pages on tall screens (the updates page, the "page not found" page) left the footer in the
# middle of the window with empty page below it (Nikki, 10 Dec 2026). The page is a column at least
# as tall as the window and main takes up any spare height, so the footer always sits at the bottom.
# Pages taller than the window are unchanged.
FOOTER_BOTTOM_CSS = "\nbody{min-height:100vh;min-height:100svh;display:flex;flex-direction:column}main{flex:1 0 auto}\n"


def step_fixes():
    home = OUT / "index.html"
    html = home.read_text()
    if "<title>B4</title>" in html:
        home.write_text(html.replace("<title>B4</title>", f"<title>{HOME_TITLE}</title>", 1))
        print("  home page title:", HOME_TITLE)
    course = OUT / "course.html"
    html = course.read_text()
    if COURSE_DESC_BROKEN in html:
        course.write_text(html.replace(COURSE_DESC_BROKEN, COURSE_DESC_FIXED, 1))
        print("  course page description: curly quotes round “I get it”")
    css = OUT / "assets" / "site.min.css"
    if ".site-header .nav a{white-space:nowrap}" not in css.read_text():
        with css.open("a") as f:
            f.write(MENU_NOWRAP_CSS)
        print("  desktop menu labels: no line breaks")
    if "main{flex:1 0 auto}" not in css.read_text():
        with css.open("a") as f:
            f.write(FOOTER_BOTTOM_CSS)
        print("  footer sits at the bottom of the window on short pages")


# --- Step: privacy policy update (approved by David, 5 Nov 2026) ----------------
# Nikki's privacy page carries the May 2026 policy word for word. The new site collects data
# through web forms (Formspark), email-course sign-ups (MailerLite) and, until 11 Nov 2026, office-hours registration (Luma), which the old wording
# ("when you contact us via email") did not cover. Only these passages change.
# 11 Nov 2026 (David): Luma lines removed; office hours are now free Lightning Lessons booked on Maven.
# 10 Dec 2026 (Nikki): free updates by topic (updates page and the contact form's tick boxes); 2.5 says
# what we collect for them (email, topics chosen, role and name if given) and that people confirm by email.

PRIVACY_DATE = "21 December 2026"
PRIVACY_EDITS = [
    ("Last updated 4 May 2026.", f"Last updated {PRIVACY_DATE}."),
    ("<h3>2.2 Business Enquiries</h3>\n        <p>When you contact us via email, we collect:</p>",
     "<h3>2.2 Business Enquiries and Bookings</h3>\n        <p>When you contact us by email or through the forms on our website "
     "(for example the contact form or the course booking form), we collect:</p>"),
    ("<li>Your organisation (if provided)</li>\n          <li>The content of your message</li>",
     "<li>Your organisation and role (if provided)</li>\n          <li>Your phone number (if provided)</li>\n"
     "          <li>The content of your message or booking request</li>"),
    ("used solely to respond to your enquiry and,", "used solely to respond to your enquiry or booking and,"),
    ("Where you have given explicit consent (e.g., for research participation)",
     "Where you have given explicit consent (e.g., for research participation, or to receive our email course and updates)"),
    ("email services, and accounting software,",
     "email services, website form handling (Formspark), email course and mailing list (MailerLite), "
     "counting website visits (GoatCounter), and accounting software,"),
    # 21 Dec 2026: visits and link clicks are counted with GoatCounter (see step_counter), and the sign-up box
    # (step_popup, Nikki, 21 Dec) keeps a note in the browser's local and session storage, said here.
    ("Our main website (paidiaconsulting.com) does not use cookies, analytics, or tracking technologies. "
     "We do not collect any personal data from casual website visitors.",
     "Our main website (paidiaconsulting.com) does not use cookies. "
     "So that our free updates sign-up box does not appear more often than it should, your browser keeps a small note on your device: "
     "that the box has been shown on this visit (cleared when you close the tab) and, if you close the box or sign up, the date you "
     "closed it or that you have signed up, so it stays away for 30 days or for good. This note never leaves your device, we cannot "
     "see it, and you can remove it at any time by clearing your browser&rsquo;s data for our site. "
     "To see which pages and links are used, we count visits with GoatCounter, a privacy-friendly analytics service. "
     "It records the page you view, the site that sent you, which of our links and buttons you click, and your browser, "
     "type of device and country. It does not record your IP address or anything else that identifies you, and it does "
     "not follow you across other websites. We keep only the totals, and we do not share or sell them. GoatCounter&rsquo;s "
     "own <a href=\"https://www.goatcounter.com/privacy\">privacy policy</a> explains exactly what it collects. "
     "Links on our site to Maven, YouTube or LinkedIn take you to those sites, which have their own privacy policies and "
     "may use cookies. We do not collect any personal data from casual website visitors."),
    ("<li><strong>Legitimate interests:</strong> To respond to business enquiries and manage our business operations</li>",
     "<li><strong>Legitimate interests:</strong> To respond to business enquiries and manage our business operations, "
     "and to count visits to our website so we can see which pages and links are useful</li>"),
    ("<li><strong>Research data:</strong> As specified by the research institution's ethics approval and data management plan</li>",
     "<li><strong>Research data:</strong> As specified by the research institution's ethics approval and data management plan</li>\n"
     "          <li><strong>Email course and update subscribers:</strong> Until you unsubscribe</li>"),
]
# Runs after the research data line above has added the subscribers line.
PRIVACY_EDITS.append(
    ("<li><strong>Email course and update subscribers:</strong> Until you unsubscribe</li>",
     "<li><strong>Email course and update subscribers:</strong> Until you unsubscribe</li>\n"
     "          <li><strong>Website visit counts:</strong> Kept only as totals, with nothing that identifies you</li>"))
PRIVACY_25 = (
    "\n        <h3>2.5 Email Course and Updates</h3>\n"
    "        <p>If you sign up for our free email course, or ask to receive updates or new blog posts, we collect your "
    "email address and use it only to send what you asked for. Sign-ups are handled by our mailing-list provider (MailerLite), "
    "and every email includes a link to unsubscribe.</p>\n"
    "        <p>When you sign up for free updates, on our updates page or by ticking a box on the contact form, we also keep the "
    "topics you chose, and your role and name if you gave them, so we can send you what is relevant. We send a confirmation "
    "email first, and nothing more until you click the link in it.</p>\n"
)
PRIVACY_25_ANCHOR = "and to the project-specific data handling addendum referenced there.</p>"


def step_privacy():
    page = OUT / "privacy.html"
    html = page.read_text()
    for old, new in PRIVACY_EDITS:
        assert html.count(old) == 1, f"privacy.html: expected once: {old[:60]!r}"
        html = html.replace(old, new)
    assert html.count(PRIVACY_25_ANCHOR) == 1, "privacy.html: 2.4 ending not found once"
    html = html.replace(PRIVACY_25_ANCHOR, PRIVACY_25_ANCHOR + PRIVACY_25)
    page.write_text(html)
    print("  privacy policy updated (forms, sign-ups, Formspark, MailerLite), dated", PRIVACY_DATE)


# --- Step: one line about data under the sign-up and booking forms --------------
# David, 5 Nov 2026 (to pass on to Nikki): only the contact form said "Unsubscribe any time".
# Same "note" style as her form messages; it sits just above the hidden thank-you line.

FORM_NOTES = {
    "course.html": 'We only use your email to send the course. Unsubscribe any time. <a href="privacy.html">Privacy policy</a>.',
    "learn.html": 'We only use your email to send the course. Unsubscribe any time. <a href="privacy.html">Privacy policy</a>.',
    "book.html": 'We use these details only to handle your booking. <a href="privacy.html">Privacy policy</a>.',
}
FORM_MSG = '<p class="note form-msg" hidden>'


def step_formnotes():
    for name, text in FORM_NOTES.items():
        page = OUT / name
        html = page.read_text()
        n = html.count(FORM_MSG)
        if n == 0 and name == "learn.html" and "<form" not in html:
            # 3 Dec 2026 (Nikki): the email course sign-up moved off What we offer, so the page has no form.
            print("  no form on learn.html (email course sign-up no longer on this page)")
            continue
        assert n >= 1, f"{name}: form message line not found"
        html = html.replace(FORM_MSG, f'<p class="note form-privacy">{text}</p>\n      ' + FORM_MSG)
        page.write_text(html)
        print(f"  privacy line added under {n} form(s) on {name}")
    # The course page's forms sit on a navy panel, where the grey "note" style reads at about 2.7:1
    # contrast (below the 4.5:1 minimum). Notes inside those forms take the panel's light text colour.
    css = OUT / "assets" / "site.min.css"
    rule = "\n.cp-form .note{color:rgba(255,255,255,.75)}\n.cp-form .note a{color:inherit}\n"
    # David, 5 Nov 2026: a sent form should look sent. integrations.js adds "is-sent" on success;
    # the fields give way to the thank-you line, made bigger and bolder with a tick.
    # !important since 10 Dec 2026: the contact form's topic boxes carry an inline display:grid,
    # which beat this rule and left them showing under the thank-you.
    rule += ("form.is-sent>:not(.form-msg):not(h2){display:none!important}\n"
             "form.is-sent .form-msg{font-size:1.15em;font-weight:600;color:inherit}\n"
             # it takes focus only so focus isn't lost; the site's focus ring would draw a box round it
             "form.is-sent .form-msg:focus{outline:none!important;box-shadow:none!important}\n"
             "form.is-sent .form-msg::before{content:\"\\2713\\00a0\"}\n")
    if ".cp-form .note{" not in css.read_text():
        with css.open("a") as f:
            f.write(rule)


# --- Step: the new logo (David, 5 Nov 2026) -------------------------------------
# Nikki's redrawn logo as transparent stills (same file names as B4's), plus the header animation
# re-made to end on the new logo, so the video-to-still hand-over stays invisible. They must ship
# together: the new animation over the old still (or the reverse) visibly jumps.

NEW_LOGO_FILES = ["fox-logo-3.webp", "fox-logo-3-222.webp", "fox-logo-2.webp", "fox-logo-3.mp4"]


def step_newlogo():
    src = VENDOR / "logo"
    for name in NEW_LOGO_FILES:
        shutil.copy2(src / name, OUT / "assets" / "brand" / name)
    print("  new logo stills + header animation in assets/brand/")


# --- Step: link previews (LinkedIn, WhatsApp, Slack...) -------------------------
# Neither the old nor the new site had Open Graph tags, so shared links showed no picture.
# One 1200x630 JPEG (the home hero still, centre crop) plus each page's own title and description.

SITE_URL = "https://paidiaconsulting.com/"


def step_social():
    img = OUT / "assets" / "social-card.jpg"
    subprocess.run(["magick", str(OUT / "assets" / "hero" / "highlands-still.webp"), "-resize", "1200x630^",
                    "-gravity", "center", "-extent", "1200x630", "-quality", "82", "-strip", str(img)], check=True)
    for page in pages():
        html = page.read_text()
        if 'property="og:' in html:
            continue
        title = re.search(r"<title>(.*?)</title>", html, re.S).group(1).strip()
        desc_m = re.search(r'<meta name="description" content="([^"]*)"', html)
        desc = desc_m.group(1) if desc_m else ""
        url = SITE_URL + ("" if page.name == "index.html" else page.name)
        tags = (f'<meta property="og:type" content="website">\n'
                f'<meta property="og:site_name" content="Paidia Consulting">\n'
                f'<meta property="og:title" content="{title}">\n'
                f'<meta property="og:description" content="{desc}">\n'
                f'<meta property="og:url" content="{url}">\n'
                f'<meta property="og:image" content="{SITE_URL}assets/social-card.jpg">\n'
                f'<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n'
                f'<meta name="twitter:card" content="summary_large_image">\n')
        anchor = re.search(r'<meta name="theme-color"[^>]*>\n', html)
        html = html[:anchor.end()] + tags + html[anchor.end():]
        page.write_text(html)


# --- Step: the "page not found" page works at any address --------------------
# Caddy serves 404.html for any address that is not a page (see handle_errors in the Caddyfile),
# so it can appear at /anything/at/all. Every other page uses relative paths (assets/..., learn.html);
# a <base> tag makes those resolve from the site root here too. With <base>, a link to "#main" would
# mean "/#main" (the home page), so in-page links are pointed back at the current address.

def step_notfound():
    page = OUT / "404.html"
    if not page.exists():
        return
    html = page.read_text()
    charset = '<meta charset="utf-8">'
    assert html.count(charset) == 1, "404.html: charset tag not found once"
    html = html.replace(charset, charset + '\n<base href="/">')
    fix = ('<script>document.querySelectorAll(\'a[href^="#"]\').forEach(function(a){'
           'a.setAttribute("href",location.pathname+location.search+a.getAttribute("href"))})</script>')
    assert html.count("</body>") == 1, "404.html: </body> not found once"
    page.write_text(html.replace("</body>", fix + "\n</body>"))


# --- Step: count visits and clicks with GoatCounter (21 Dec 2026) -----------------
# GoatCounter (paidia.goatcounter.com) counts page views without cookies or anything stored on
# the visitor's device; the privacy step says so in 2.1. The script tag goes before </body> on every
# page, and the links and buttons worth counting get a data-goatcounter-click name here, by address,
# so Nikki's next export needs no change. A click shows in GoatCounter as an event under that name,
# with the page it was on as its referrer. Set "goatcounter" in config.json to "" to switch it off.

# Readable names for known videos and lessons; anything new falls back to its id.
CLICK_LABELS = {
    "pHAtwgXYkEg": "non-techies-1", "wyfmtByl8Jw": "non-techies-2", "fdpDyLW3eZk": "non-techies-3",
    "DNXDW81Em30": "non-techies-4", "AM115AQ9JxA": "factory-1",
    "eb1b31": "factory-1", "ffe13a": "factory-2", "2266d6": "factory-3", "51d235": "factory-4",
}


def click_name(href):
    m = re.match(r"https://www\.youtube\.com/watch\?v=([\w-]+)", href)
    if m:
        return "youtube-" + CLICK_LABELS.get(m.group(1), m.group(1))
    m = re.match(r"https://maven\.com/p/(\w+)", href)
    if m:
        return "maven-lesson-" + CLICK_LABELS.get(m.group(1), m.group(1))
    if href.startswith("https://maven.com/paidia/"):
        return "maven-course-" + href.split("/")[4].split("?")[0]
    if href.startswith("https://maven.com/paidia"):
        return "maven-school"
    if href.startswith("mailto:"):
        return "email"
    if "linkedin.com" in href:
        return "linkedin"
    if re.match(r"(/|)contact(\.html)?([?#].*)?$", href):
        return "contact"
    if re.match(r"(/|)updates(\.html)?([?#].*)?$", href):
        return "updates"
    return None


SUBMIT_NAMES = {r'class="[^"]*\bup-form\b[^"]*"': "signup-updates", r'id="form"': "send-contact"}


def step_counter():
    import json
    cfg = json.loads(CONFIG_FILE.read_text()) if CONFIG_FILE.exists() else {}
    url = cfg.get("goatcounter", "")
    if not url:
        print("  no goatcounter address in config.json - no counting")
        return
    tag = f'<script data-goatcounter="{url}" async src="//gc.zgo.at/count.js"></script>'
    named = 0
    for page in pages():
        html = page.read_text()
        assert html.count("</body>") >= 1, f"{page.name}: </body> not found"

        def name_link(m):
            nonlocal named
            a, href = m.group(0), m.group(1)
            n = click_name(href)
            if not n or "data-goatcounter-click" in a:
                return a
            named += 1
            return a[:-1] + f' data-goatcounter-click="{n}">'
        html = re.sub(r'<a\b[^>]*?\bhref="([^"]+)"[^>]*>', name_link, html)
        for attr, n in SUBMIT_NAMES.items():
            html = re.sub(r'(<form\b[^>]*' + attr + r'[^>]*>.*?<button\b[^>]*type="submit")',
                          lambda m: m.group(1) + f' data-goatcounter-click="{n}"', html, count=1, flags=re.S)
        i = html.rfind("</body>")
        page.write_text(html[:i] + tag + "\n" + html[i:])
    print(f"  goatcounter on every page, {named} links named")


# --- Step: the free updates sign-up box (21 Dec 2026) --------------------------
# Nikki's design (Claude Design canvas "Paidia subscription pop-up", design system 2.0) and timing:
# once a visit, at 40% of a page or after 40 seconds, never on Contact, Free updates or Privacy,
# away for 30 days after "No thanks", never again after signing up. The behaviour is in
# build/signup-popup.js; this step adds the box, its styles and the script, so Nikki's next export
# needs no change. On wide screens it is a box at the bottom right; at 600px or narrower a slim bar
# linking to the updates page. The box's form is an updates form (up-form), so integrations.js
# sends it to MailerLite like the updates page. It runs after the css and counter steps, so its
# styles are not purged and the counter does not rename its buttons (they carry their own
# data-goatcounter-click names). The script goes on every page, the box only on the others: the
# script also notes a sign-up made on the updates or contact page, so the box stays away after it.
# The logo is Nikki's December 2026 fox round the ball (as on the videos), in vendor/popup/.

POPUP_SKIP = {"contact.html", "updates.html", "privacy.html", "404.html"}
POPUP_LOGOS = ["paidia-logo-ball-144.webp", "paidia-logo-ball-88.webp"]
POPUP_X = ('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
           'stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>')
POPUP_HTML = f"""<div class="pu" id="signup-box" hidden>
<section class="pu-box" role="dialog" aria-labelledby="pu-title">
<div class="pu-top"><img src="assets/brand/paidia-logo-ball-144.webp" width="69" height="72" alt="Paidia Consulting">
<button type="button" class="pu-x" data-pu-close aria-label="Close" data-goatcounter-click="popup-close">{POPUP_X}</button></div>
<form class="up-form pu-form" data-mail data-subject="Free updates sign-up (box)" aria-labelledby="pu-title">
<h2 id="pu-title" class="pu-h">Stay in touch.</h2>
<p class="pu-line">Stay up to date with new lessons or insights</p>
<label class="pu-field">Email<input type="email" name="email" required autocomplete="email"></label>
<fieldset class="pu-topics"><legend>What would you like to hear about?</legend>
<label class="pu-check"><input type="checkbox" name="topic" value="everyday">Using AI in Your Everyday Work</label>
<label class="pu-check"><input type="checkbox" name="topic" value="engineering">AI for Engineering and Product Teams</label>
</fieldset>
<label class="pu-trap" aria-hidden="true">Leave this empty<input type="text" name="website" tabindex="-1" autocomplete="off"></label>
<div class="pu-actions"><button class="pu-btn" type="submit" data-goatcounter-click="signup-box">Keep me posted</button>
<button type="button" class="pu-ghost" data-pu-close data-goatcounter-click="popup-no-thanks">No thanks</button></div>
<p class="pu-note">We only use your email to send these updates. Unsubscribe any time. <a href="privacy.html">Privacy policy</a>.</p>
<p class="pu-note form-msg" hidden></p>
</form>
<button type="button" class="pu-ghost pu-back" data-pu-close hidden>Back to the page</button>
</section>
<section class="pu-bar" aria-label="Free updates">
<img src="assets/brand/paidia-logo-ball-88.webp" width="42" height="44" alt="">
<div class="pu-bar-t"><b>Free updates</b><span>Stay up to date with new lessons or insights</span></div>
<a class="pu-btn" href="updates.html" data-goatcounter-click="popup-bar-sign-up">Sign up</a>
<button type="button" class="pu-x" data-pu-close aria-label="Close" data-goatcounter-click="popup-close">{POPUP_X}</button>
</section>
</div>
"""
# Design system 2.0 colours (the site's d4 tokens, with their values as fallbacks) and type scale.
POPUP_CSS = """<style id="signup-box-css">
.pu{position:fixed;z-index:90;right:32px;bottom:32px;color:var(--d4-navy,#182b4a);font-family:inherit;text-align:left}
.pu[hidden]{display:none}
.pu-box{width:400px;max-width:calc(100vw - 32px);max-height:calc(100vh - 64px);max-height:calc(100svh - 64px);overflow:auto;box-sizing:border-box;padding:24px 28px;background:#fff;border:1px solid var(--d4-line,#dbe2ed);border-radius:16px;box-shadow:0 3px 7px rgba(48,39,107,.14),0 18px 34px -6px rgba(48,39,107,.22);display:flex;flex-direction:column;gap:16px;opacity:0;transform:translateY(24px);transition:opacity .5s cubic-bezier(.2,.7,.2,1),transform .5s cubic-bezier(.2,.7,.2,1)}
.pu.is-in .pu-box,.pu.is-in .pu-bar{opacity:1;transform:none}
.pu-top{display:flex;align-items:flex-start;justify-content:space-between}
.pu-top img{width:69px;height:72px;display:block}
.pu .pu-x{width:44px;height:44px;margin:-8px -12px 0 0;padding:0;border:0;border-radius:999px;background:transparent;color:var(--d4-navy,#182b4a);cursor:pointer;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.pu .pu-x:hover{background:var(--d4-soft,#ebe7fd)}
.pu-form{display:flex;flex-direction:column;gap:16px;margin:0}
.pu-form .pu-h{margin:0;font-size:28px;line-height:1.2;font-weight:800;color:inherit}
.pu-form .pu-line{margin:-8px 0 0;font-size:17px;line-height:1.5;color:var(--d4-muted,#364966)}
.pu .pu-field{display:flex;flex-direction:column;gap:6px;font-size:15px;font-weight:600;color:inherit}
.pu .pu-field input{height:48px;box-sizing:border-box;padding:0 14px;font:inherit;font-size:17px;font-weight:400;color:var(--d4-navy,#182b4a);border:1px solid var(--d4-navy,#182b4a);border-radius:8px;background:#fff;width:100%}
.pu-topics{border:0;margin:0;padding:0;min-width:0;display:flex;flex-direction:column}
.pu-topics legend{padding:0;margin-bottom:4px;font-size:15px;font-weight:600}
.pu .pu-check{display:flex;flex-direction:row;align-items:center;gap:12px;min-height:44px;font-size:17px;line-height:1.35;font-weight:400}
.pu .pu-check input{width:22px;height:22px;margin:0;flex:0 0 auto;accent-color:var(--d4-violet,#5643b8)}
.pu-trap{position:absolute!important;left:-9999px;width:1px;height:1px;overflow:hidden}
.pu-actions{display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.pu .pu-btn{height:48px;padding:0 22px;border:0;border-radius:8px;background:var(--d4-violet,#5643b8);color:#fff;font:inherit;font-size:17px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;text-decoration:none;white-space:nowrap}
.pu .pu-btn:hover{background:var(--d4-violet-h,#44349c);color:#fff}
.pu .pu-btn:disabled{opacity:.6;cursor:default}
.pu .pu-ghost{height:44px;padding:0 4px;border:0;background:transparent;color:var(--d4-muted,#364966);font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.pu .pu-ghost:hover{text-decoration:underline}
.pu .pu-back{align-self:flex-start;color:var(--d4-violet,#5643b8);font-size:17px;font-weight:700}
.pu .pu-back[hidden]{display:none}
.pu-note{margin:0;font-size:14px;line-height:1.5;color:var(--d4-muted,#364966)}
.pu-note a{color:var(--d4-violet,#5643b8)}
.pu-note[hidden]{display:none}
.pu-form.is-sent>:not(.form-msg):not(h2){display:none!important}
.pu-form .form-msg{font-size:17px;color:var(--d4-navy,#182b4a)}
.pu-form.is-sent .form-msg{font-size:20px;line-height:1.45;font-weight:600}
.pu-form.is-sent .form-msg::before{content:"\\2713\\00a0";color:var(--d4-violet,#5643b8)}
.pu-form .form-msg:focus{outline:none!important;box-shadow:none!important}
.pu :focus-visible{outline:3px solid var(--d4-violet,#5643b8);outline-offset:2px}
.pu-bar{display:none}
@media (max-width:600px){
.pu{left:12px;right:12px;bottom:12px;bottom:calc(12px + env(safe-area-inset-bottom))}
.pu-box{display:none}
.pu-bar{display:flex;align-items:center;gap:12px;box-sizing:border-box;padding:12px 6px 12px 12px;background:#fff;border:1px solid var(--d4-line,#dbe2ed);border-radius:16px;box-shadow:0 3px 7px rgba(48,39,107,.14),0 18px 34px -6px rgba(48,39,107,.22);opacity:0;transform:translateY(24px);transition:opacity .5s cubic-bezier(.2,.7,.2,1),transform .5s cubic-bezier(.2,.7,.2,1)}
.pu-bar img{width:42px;height:44px;flex:0 0 auto;display:block}
.pu-bar-t{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.pu-bar-t b{font-size:17px;line-height:1.3;font-weight:800}
.pu-bar-t span{font-size:14px;line-height:1.4;color:var(--d4-muted,#364966)}
.pu-bar .pu-btn{padding:0 16px;font-size:15px;flex:0 0 auto}
.pu-bar .pu-x{margin:0}
}
@media (max-width:360px){.pu-bar img,.pu-bar-t span{display:none}}
@media (prefers-reduced-motion:reduce){.pu-box,.pu-bar{transition:none;transform:none}}
</style>
"""


def step_popup():
    js = (Path(__file__).resolve().parent / "signup-popup.js").read_text()
    (OUT / "assets" / "signup-popup.js").write_text(js)
    for name in POPUP_LOGOS:
        shutil.copy2(VENDOR / "popup" / name, OUT / "assets" / "brand" / name)
    import hashlib
    ver = hashlib.sha256(js.encode()).hexdigest()[:8]
    script = f'<script src="assets/signup-popup.js?v={ver}" defer></script>\n'
    boxes = 0
    for page in pages():
        html = page.read_text()
        assert html.count("</body>") == 1, f"{page.name}: </body> not found once"
        add = script if page.name in POPUP_SKIP else POPUP_CSS + POPUP_HTML + script
        boxes += page.name not in POPUP_SKIP
        page.write_text(html.replace("</body>", add + "</body>"))
    print(f"  sign-up box on {boxes} pages (not on {', '.join(sorted(POPUP_SKIP))})")


STEPS = {"shell": step_shell, "fixes": step_fixes, "privacy": step_privacy, "formnotes": step_formnotes, "newlogo": step_newlogo, "fonts": step_fonts, "css": step_css, "preload": step_preload,
         "gsap": step_gsap, "favicons": step_favicons, "social": step_social, "integrations": step_integrations,
         "prune": step_prune, "notfound": step_notfound, "counter": step_counter, "popup": step_popup}


def main():
    global SRC, OUT
    ap = argparse.ArgumentParser()
    ap.add_argument("--steps", default=",".join(ALL_STEPS))
    ap.add_argument("--src", type=Path, default=SRC, help="Nikki's site as delivered (never modified)")
    ap.add_argument("--out", type=Path, default=OUT, help="where the optimised copy is written (replaced)")
    args = ap.parse_args()
    SRC, OUT = args.src.resolve(), args.out.resolve()
    steps = [s for s in args.steps.split(",") if s]
    unknown = [s for s in steps if s not in STEPS]
    if unknown:
        sys.exit(f"unknown steps: {unknown}")
    fresh_copy()
    for s in steps:
        STEPS[s]()
        print("applied", s)
    print("built", OUT)


if __name__ == "__main__":
    main()
