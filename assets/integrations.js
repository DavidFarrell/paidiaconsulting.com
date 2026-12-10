/* Paidia site integrations (added by site-src/build/optimise.py, step "integrations").
   Settings come from site-src/build/config.json; the build writes them into CONFIG below.
   - Forms: the pages build an email draft (mailto:) when a form is sent. If a form endpoint is set,
     the form is posted to it instead and the page's existing message line shows a thank-you. If no endpoint is
     set, or the post fails, nothing here interferes and the email draft still works.
   - Updates (10 Dec 2026): the updates page (form.up-form) and the contact form's topic tick boxes sign
     people up to the MailerLite form in updates_endpoint, joining the interest group of each topic ticked.
     A filled-in hidden "website" field means a bot: the form says thank you and sends nothing.
   - Booking: if a booking link is set (Maven), every [data-book] link goes there. */
(function () {
  var CONFIG = {"form_endpoint": "https://submit-form.com/ivIHXUlW3", "course_endpoint": "https://assets.mailerlite.com/jsonp/2772038/forms/203317767813727334/subscribe", "updates_endpoint": "https://assets.mailerlite.com/jsonp/2772038/forms/206468578534229717/subscribe", "luma_url": "", "booking_url": "", "course_field_names": {"email": "fields[email]"}, "course_extra_fields": {"ml-submit": "1", "anticsrf": "true"}, "course_no_cors": false, "updates_groups": {"everyday": "206468371386992188", "engineering": "206468439992174320"}, "messages": {"contact": "Thank you. Your message has reached us and we will reply by email.", "booking": "Thank you. We have your booking request and will email you to confirm your place.", "course": "Thank you, you are on the list. Day one arrives when the course opens.", "failed": "Sorry, that did not send. Please email us at info@paidiaconsulting.com.", "updates": "Thank you. Please check your inbox and click the link in our email to confirm.", "pick_topic": "Please tick at least one topic."}};
  var MSG = CONFIG.messages || {};

  function endpointFor(form) {
    if (form.matches('.up-form')) return CONFIG.updates_endpoint;
    if (form.matches('.cp-form, .ln-form')) return CONFIG.course_endpoint || CONFIG.form_endpoint;
    return CONFIG.form_endpoint;
  }
  function kindOf(form) {
    if (form.matches('.up-form')) return 'updates';
    if (form.matches('.cp-form, .ln-form')) return 'course';
    if (form.querySelector('[name="task"]')) return 'booking';
    return 'contact';
  }
  function say(form, text) {
    var m = form.querySelector('.form-msg');
    if (m && text) { m.textContent = text; m.hidden = false; }
  }

  // The topic boxes ticked on a form, as MailerLite interest group ids.
  function topicGroups(form) {
    var map = CONFIG.updates_groups || {}, ids = [];
    form.querySelectorAll('input[name="topic"]:checked').forEach(function (b) { if (map[b.value]) ids.push(map[b.value]); });
    return ids;
  }
  // What MailerLite's form expects: its own field names, the groups chosen, and its two hidden fields.
  function updatesData(form, groups) {
    var d = new FormData(), el = form.elements;
    function v(n) { return ((el[n] || {}).value || '').trim(); }
    d.append('fields[email]', v('email'));
    if (v('first')) d.append('fields[name]', v('first'));
    if (v('last')) d.append('fields[last_name]', v('last'));
    if (v('role')) d.append('fields[role]', v('role'));
    groups.forEach(function (id) { d.append('groups[]', id); });
    d.append('ml-submit', '1');
    d.append('anticsrf', 'true');
    return d;
  }
  function postJSON(url, data) {
    return fetch(url, { method: 'POST', body: data, headers: { Accept: 'application/json' } })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status);
        // MailerLite answers 200 with {"success":false} when it rejects a sign-up
        return r.json().catch(function () { return {}; }).then(function (b) { if (b.success === false) throw new Error('rejected'); });
      });
  }
  function done(form, kind) {
    if (kind === 'contact') thank(form); else say(form, MSG[kind]);
    form.reset();
    // The fields give way to the thank-you line (styled by the build), which takes focus
    // because the button it replaces had it.
    form.classList.add('is-sent');
    var m = form.querySelector('.form-msg');
    if (m) { m.setAttribute('tabindex', '-1'); m.focus(); }
  }

  // Contact enquiries get a fuller acknowledgement: thank them by name, confirm where the reply
  // will go, and offer one easy next step while they wait.
  function thank(form) {
    var first = ((form.elements.first || {}).value || '').trim();
    var email = ((form.elements.email || {}).value || '').trim();
    var h = form.querySelector('h2');
    if (h) h.textContent = first ? 'Thank you, ' + first + '.' : 'Thank you.';
    var m = form.querySelector('.form-msg');
    if (!m) return;
    m.textContent = '';
    m.appendChild(document.createTextNode('Your message has reached us, and we will be in touch shortly' + (email ? ' at ' : '.')));
    if (email) { var b = document.createElement('b'); b.textContent = email; m.appendChild(b); m.appendChild(document.createTextNode('.')); }
    var p = document.createElement('p'); p.className = 'note form-next';
    p.appendChild(document.createTextNode('If our reply does not turn up, check your spam folder or email us at '));
    var a = document.createElement('a'); a.href = 'mailto:info@paidiaconsulting.com'; a.textContent = 'info@paidiaconsulting.com';
    p.appendChild(a); p.appendChild(document.createTextNode('. In the meantime, you are welcome to '));
    var oh = document.createElement('a'); oh.href = 'learn.html#upcoming'; oh.textContent = 'join one of our free Lightning Lessons';
    p.appendChild(oh); p.appendChild(document.createTextNode('.'));
    if (form.getAttribute('data-topics') === 'yes') {
      p.appendChild(document.createTextNode(' To start your free updates, click the link in the confirmation email we have just sent you.'));
    } else if (form.getAttribute('data-topics') === 'failed') {
      p.appendChild(document.createTextNode(' Your sign-up for updates did not go through: please try again on '));
      var up = document.createElement('a'); up.href = 'updates.html'; up.textContent = 'our updates page';
      p.appendChild(up); p.appendChild(document.createTextNode('.'));
    }
    var old = form.querySelector('.form-next'); if (old) old.remove();
    m.insertAdjacentElement('afterend', p);
    m.hidden = false;
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.matches || !form.matches('form[data-mail]')) return;
    var url = endpointFor(form);
    if (!url) return; // no service configured: the email draft runs as before
    e.preventDefault();
    e.stopImmediatePropagation(); // capture phase, so the page's mailto handler never runs
    var kind = kindOf(form), data = new FormData(form);
    var trap = form.elements.website;
    if (trap && trap.value) { done(form, kind); return; } // a bot filled in the hidden field
    data.delete('website');
    var groups = topicGroups(form);
    if (kind === 'updates') {
      if (!groups.length) { say(form, MSG.pick_topic); var first = form.querySelector('input[name="topic"]'); if (first) first.focus(); return; }
      var ubtn = form.querySelector('[type="submit"]');
      if (ubtn) ubtn.disabled = true;
      postJSON(url, updatesData(form, groups))
        .then(function () { done(form, kind); })
        .catch(function () { say(form, MSG.failed); })
        .then(function () { if (ubtn) ubtn.disabled = false; });
      return;
    }
    // Contact form: topic boxes ticked means a sign-up for updates as well as the enquiry.
    var signUp = kind === 'contact' && groups.length && CONFIG.updates_endpoint ? updatesData(form, groups) : null;
    form.setAttribute('data-topics', signUp ? 'yes' : 'no');
    // A newsletter tool (course forms) may want its own field names and hidden fields, and may not
    // answer cross-site requests: course_* settings cover that. (MailerLite's embed endpoint does answer.)
    var course = kind === 'course' && CONFIG.course_endpoint, rename = (course && CONFIG.course_field_names) || {};
    if (course) {
      var renamed = new FormData();
      data.forEach(function (v, k) { renamed.append(rename[k] || k, v); });
      data = renamed;
      Object.keys(CONFIG.course_extra_fields || {}).forEach(function (k) { data.append(k, CONFIG.course_extra_fields[k]); });
    } else {
      // Formspark's names for the notification email's subject and sender name
      data.append('_email.subject', form.getAttribute('data-subject') || 'Paidia website form');
      data.append('_email.from', 'Paidia website');
      data.append('form', kind);
      data.append('page', location.pathname);
    }
    var blind = !!(course && CONFIG.course_no_cors); // the reply can't be read, so a sent request counts as success
    var btn = form.querySelector('[type="submit"], button:not([type])');
    if (btn) btn.disabled = true;
    fetch(url, blind ? { method: 'POST', body: data, mode: 'no-cors' } : { method: 'POST', body: data, headers: { Accept: 'application/json' } })
      .then(function (r) {
        if (blind) return;
        if (!r.ok) throw new Error(r.status);
        // MailerLite answers 200 with {"success":false} when it rejects a sign-up
        return r.json().catch(function () { return {}; }).then(function (b) { if (b.success === false) throw new Error('rejected'); });
      })
      .then(function () {
        // The enquiry has gone; the updates sign-up follows, and a failure there doesn't undo it.
        if (signUp) return postJSON(CONFIG.updates_endpoint, signUp).catch(function () { form.setAttribute('data-topics', 'failed'); });
      })
      .then(function () { done(form, kind); })
      .catch(function () { say(form, MSG.failed); })
      .then(function () { if (btn) btn.disabled = false; });
  }, true);

  function retarget(selector, url) {
    if (!url) return;
    document.querySelectorAll(selector).forEach(function (a) {
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
    });
  }
  function links() {
    retarget('[data-book]', CONFIG.booking_url);
  }
  // Screen readers announce the thank-you or failure line when it appears.
  document.querySelectorAll('form[data-mail] .form-msg').forEach(function (m) { m.setAttribute('role', 'status'); });

  // learn.js sets the sign-up button's mailto when it runs; set ours after everything has loaded.
  if (document.readyState === 'complete') links(); else window.addEventListener('load', links);
})();
