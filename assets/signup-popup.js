/* Free updates sign-up box (added by site-src/build/optimise.py, step "popup", 21 Dec 2026).
   Timing (agreed 21 Dec 2026): once a visit, when the reader is 40% of the way down the page or has
   been on it for 40 seconds, whichever comes first. Never on Contact, Free updates or Privacy (the
   build leaves the box off those pages). After "No thanks" or the close button it stays away for 30
   days; once someone has signed up for updates anywhere on the site it never shows again.
   On wide screens it is a box at the bottom right; on phones a slim bar linking to the updates page,
   so it never covers the page (Google marks down pop-ups that cover content on phones).
   The box's form is a normal updates form (class up-form), so integrations.js sends it to MailerLite
   exactly as it sends the updates page.
   What the browser keeps (the privacy policy, section 2.1, says so): in local storage, "closed" with
   the date, or "signed up"; in session storage, which the browser clears when the tab is closed,
   that the box has been shown this visit. Nothing is sent anywhere. */
(function () {
  var KEY = 'paidia-signup-box', SHOWN = 'paidia-signup-box-shown';
  var DAYS = 30, SCROLL = 0.4, WAIT = 40000;

  function read() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  function signedUp() { var s = read(); return !!(s && s.s === 'signed'); }

  var box = document.getElementById('signup-box');

  // Any successful updates sign-up on the site (the updates page, the contact form with a topic
  // ticked, or this box) means the box never needs to show again.
  function watch(form) {
    new MutationObserver(function () {
      if (!form.classList.contains('is-sent')) return;
      if (form.matches('.up-form') || form.getAttribute('data-topics') === 'yes') {
        write({ s: 'signed' });
        if (box && box.contains(form)) sent(form);
      }
    }).observe(form, { attributes: true, attributeFilter: ['class'] });
  }
  document.querySelectorAll('form[data-mail]').forEach(watch);

  if (!box) return;
  var state = read();
  if (state && (state.s === 'signed' || (state.s === 'closed' && Date.now() - state.t < DAYS * 864e5))) return;
  try { if (sessionStorage.getItem(SHOWN)) return; } catch (e) {}

  var shown = false, timer;
  function scrolled() {
    var room = document.documentElement.scrollHeight - window.innerHeight;
    return room > 0 && window.scrollY / room >= SCROLL;
  }
  function onScroll() { if (scrolled()) show(); }
  function show() {
    if (shown) return;
    shown = true;
    clearTimeout(timer);
    window.removeEventListener('scroll', onScroll);
    try { sessionStorage.setItem(SHOWN, '1'); } catch (e) {}
    box.hidden = false;
    // The course page (workshop.html) has its own booking bar, which slides up at the foot of the
    // window as the reader scrolls: always sit above where it will be.
    var bar = document.querySelector('.w-sticky');
    if (bar && bar.offsetHeight) box.style.bottom = (parseFloat(getComputedStyle(bar).bottom) + bar.offsetHeight + 12) + 'px';
    // one frame later, so the slide-in plays (none with reduced motion, see the styles)
    requestAnimationFrame(function () { requestAnimationFrame(function () { box.classList.add('is-in'); }); });
  }
  function close() {
    if (!signedUp()) write({ s: 'closed', t: Date.now() });
    var had = box.contains(document.activeElement);
    box.classList.remove('is-in');
    box.hidden = true;
    // focus was in the box: hand it to the page, not to nowhere
    if (had) { var m = document.querySelector('main') || document.body; m.setAttribute('tabindex', '-1'); m.focus({ preventScroll: true }); }
  }
  function sent(form) {
    var h = form.querySelector('h2');
    if (h) h.textContent = 'Nearly there.';
    var back = box.querySelector('.pu-back');
    if (back) back.hidden = false;
  }

  box.querySelectorAll('[data-pu-close]').forEach(function (b) { b.addEventListener('click', close); });
  box.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  window.addEventListener('scroll', onScroll, { passive: true });
  timer = setTimeout(show, WAIT);
  onScroll(); // a page reopened part-way down
})();
