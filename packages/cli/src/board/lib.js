// Shared helpers of the board page: DOM building, the JSON API, languages, dates.

const strings = { de: {}, en: {} };
let lang = (navigator.language || 'en').toLowerCase().indexOf('de') === 0 ? 'de' : 'en';
const browserLang = lang;

/** Register a view's strings: { de: {...}, en: {...} }. */
export function addStrings(table) {
  Object.keys(table).forEach(function (code) { Object.assign(strings[code], table[code]); });
}
export function t(key) {
  const value = (strings[lang] || strings.en)[key];
  return value === undefined ? strings.en[key] : value;
}
export function getLang() { return lang; }
/** The release view speaks the project's language; every other view the browser's. */
export function setLang(code) { lang = code && code.toLowerCase().indexOf('de') === 0 ? 'de' : code ? 'en' : browserLang; document.documentElement.lang = lang; }

export function el(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach(function (key) {
    if (key === 'class') node.className = attrs[key];
    else if (key === 'text') node.textContent = attrs[key];
    else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), attrs[key]);
    else if (attrs[key] !== undefined && attrs[key] !== null && attrs[key] !== false) node.setAttribute(key, attrs[key] === true ? '' : attrs[key]);
  });
  (children || []).forEach(function (child) { if (child !== null && child !== undefined && child !== false) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child); });
  return node;
}

export function api(path, options) {
  return fetch(path, options).then(function (res) { return res.json().then(function (body) { if (!res.ok) { const error = new Error(body.error || res.statusText); error.body = body; throw error; } return body; }); });
}
export function post(path, payload) {
  return api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload || {}) });
}

/**
 * Post and read the answer as a stream of JSON lines (Rent GPU, Render stills): `onLine` gets each object as it arrives.
 * A refusal before the stream (not ok, or no body) comes as one `{ error }` object.
 */
export function postLines(path, payload, onLine) {
  return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload || {}) }).then(function (res) {
    if (!res.ok || !res.body) {
      return res.json().catch(function () { return {}; }).then(function (body) { onLine({ error: body.error || res.statusText }); });
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const take = function (line) {
      if (!line.trim()) return;
      let message;
      try { message = JSON.parse(line); } catch (error) { return; }
      onLine(message);
    };
    const next = function () {
      return reader.read().then(function (chunk) {
        if (chunk.done) { take(buffer); return; }
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        lines.forEach(take);
        return next();
      });
    };
    return next();
  });
}

/** A calendar time as written ("Fr 11.12.2026 · 18:00"), without converting its zone. */
export function when(at) {
  if (!at) return '';
  const day = at.slice(0, 10), parts = day.split('-');
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
  const date = lang === 'de' ? parts[2] + '.' + parts[1] + '.' + parts[0] : day;
  return weekday + ' ' + date + ' · ' + at.slice(11, 16);
}
/** An instant in the browser's zone. */
export function local(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat(lang, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}
/** "5 min", "3 h", "2 d" since an instant. */
export function ago(iso, now) {
  const minutes = Math.max(0, Math.round(((now || Date.now()) - Date.parse(iso)) / 60000));
  if (minutes < 60) return minutes + ' min';
  if (minutes < 48 * 60) return Math.round(minutes / 60) + ' h';
  return Math.round(minutes / 1440) + ' d';
}
export function usd(value) { return '$' + (value || 0).toFixed(2); }
export function bytes(value) {
  if (value > 1e9) return (value / 1e9).toFixed(1) + ' GB';
  if (value > 1e6) return (value / 1e6).toFixed(1) + ' MB';
  return Math.round(value / 1e3) + ' kB';
}
function encodePath(path) { return path.split('/').map(encodeURIComponent).join('/'); }
/** A file of a release folder. */
export function media(slug, path) { return '/media/' + encodeURIComponent(slug) + '/' + encodePath(path); }
/** The address of a picture's small preview (ADR 0080): what a list shows, while its link opens the picture itself. */
export function thumb(url) { return url && url + (url.indexOf('?') < 0 ? '?' : '&') + 'w=480'; }
/** A file of a project, relative to the project. */
export function projectFile(slug, path) { return '/files/' + encodeURIComponent(slug) + '/' + encodePath(path); }

/**
 * A link to Meridian's plan viewer (`plates.html` or `shots.html`) of a project or, with `scope` 'series', a series
 * canon (HS-309): its own route, in a new tab that gets no opener.
 */
export function planViewerLink(scope, slug, name, text) {
  const route = scope === 'series' ? '/series-world-plan/' : '/world-plan/';
  return el('a', { href: route + encodeURIComponent(slug) + '/' + name, target: '_blank', rel: 'noopener noreferrer', text: text });
}

export function copyButton(value, labels) {
  const button = el('button', { class: 'copy', text: labels.copy });
  button.onclick = function (event) {
    event.stopPropagation();
    navigator.clipboard.writeText(value).then(function () {
      button.textContent = labels.copied; button.classList.add('copied');
      setTimeout(function () { button.textContent = labels.copy; button.classList.remove('copied'); }, 1400);
    });
  };
  return button;
}

/** Send one file as the raw request body, with progress. */
export function upload(url, file, onProgress) {
  return new Promise(function (resolve, reject) {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = function () {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch (e) { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body); else reject(new Error(body.error || xhr.statusText));
    };
    xhr.onerror = function () { reject(new Error('upload failed')); };
    xhr.send(file);
  });
}

/** The address after `#`, decoded; a pasted or hand-edited one with a stray `%` (`#/projects?q=100%`) stays raw. */
export function decodedHash(raw) {
  try { return decodeURIComponent(raw); } catch (error) { return raw; }
}
export function go(hash) { if (location.hash !== hash) location.hash = hash; }

export function showError(error) {
  const main = document.getElementById('main');
  main.appendChild(el('p', { class: 'error', text: t('failed') + ': ' + error.message }));
}

addStrings({
  de: { failed: 'Fehler', copy: 'Kopieren', copied: 'Kopiert', loading: 'lädt …' },
  en: { failed: 'Error', copy: 'Copy', copied: 'Copied', loading: 'loading …' },
});

// Feedback while the board waits for the server (ST-022). A spinner follows only the person's own action: opening a
// view, Refresh, or a button that sends a request. A live update (ADR 0069, ST-166) shows none: the old view stays
// until the new one replaces it.

/** How long a view may load before its spinner shows, so a fast answer does not flicker. */
export const LOADING_DELAY = 200;
let waiting = 0;
let loadingRound = 0;

/** The page's live region tells a screen reader that the board is loading. */
function announce(change) {
  waiting = Math.max(0, waiting + change);
  const status = document.getElementById('status');
  if (status) status.textContent = waiting ? t('loading') : '';
}

function stopLoading(main) {
  main.classList.remove('loading');
  Array.prototype.slice.call(main.children).forEach(function (child) { if (child.classList.contains('view-spinner')) child.remove(); });
}

/**
 * Show the main area's spinner while a view loads: `work` is the promise of the view's load. The spinner appears
 * after LOADING_DELAY and hides the old content until the view answers; a newer load replaces an older one.
 */
export function loading(work) {
  const round = ++loadingRound;
  const main = document.getElementById('main');
  let shown = false;
  stopLoading(main);
  const timer = setTimeout(function () {
    if (round !== loadingRound) return;
    shown = true;
    main.classList.add('loading');
    main.appendChild(el('div', { class: 'view-spinner', 'aria-hidden': 'true' }, [el('span', { class: 'spinner' })]));
    announce(1);
  }, LOADING_DELAY);
  return Promise.resolve(work).finally(function () {
    clearTimeout(timer);
    if (shown) announce(-1);
    if (round === loadingRound) stopLoading(main);
  });
}

/**
 * The click or submit handler of a button that sends a request. `run(event)` returns the request's promise, or
 * nothing when it sends none (a declined confirm). While the promise is open the button is disabled and shows a
 * small spinner beside its label, so a double click sends one request; afterwards it is enabled again, and a
 * refusal shows where `run` shows it. On a form the handler also stops the page from submitting.
 * `{ spinner: false }` disables the button without a spinner: an upload shows its percentage instead.
 */
export function pending(run, options) {
  const spinner = !options || options.spinner !== false;
  return function (event) {
    const target = event.currentTarget;
    const form = target.tagName === 'FORM';
    if (form) event.preventDefault();
    if (target.hasAttribute('data-pending')) return;
    const result = run(event);
    if (!result || typeof result.then !== 'function') return;
    const button = form ? event.submitter || target.querySelector('button[type="submit"], button:not([type])') : target;
    target.setAttribute('data-pending', '');
    let mark = null;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      if (spinner) { mark = el('span', { class: 'spinner', 'aria-hidden': 'true' }); button.appendChild(mark); }
    }
    announce(1);
    return Promise.resolve(result).catch(showError).finally(function () {
      announce(-1);
      target.removeAttribute('data-pending');
      if (!button) return;
      button.disabled = false;
      button.removeAttribute('aria-busy');
      if (mark) mark.remove();
    });
  };
}

/**
 * The tabs of a project page: production, the contact sheet, review, and release once the project has a release package or
 * calendar, then the Agent tab. A series (`series`) has production and the Agent tab.
 */
export function viewTabs(slug, active, hasRelease, series) {
  const nav = el('nav', { class: 'tabs' });
  const tab = function (id, label, hash) {
    nav.appendChild(el('button', { class: 'tab' + (active === id ? ' active' : ''), onclick: function () { go(hash); } }, [label]));
  };
  if (series) {
    tab('production', t('tabProduction'), '#/s/' + slug);
    tab('agent', t('tabAgent'), '#/s/' + slug + '/agent');
    return nav;
  }
  tab('production', t('tabProduction'), '#/p/' + slug);
  tab('contact-sheet', t('tabContactSheet'), '#/p/' + slug + '/contact-sheet');
  tab('review', t('tabReview'), '#/p/' + slug + '/review');
  if (hasRelease) tab('release', t('tabRelease'), '#/p/' + slug + '/release');
  tab('agent', t('tabAgent'), '#/p/' + slug + '/agent');
  return nav;
}

addStrings({
  de: { tabProduction: 'Produktion', tabContactSheet: 'Contact Sheet', tabReview: 'Review', tabRelease: 'Release', tabAgent: 'Agent', postCreditsScene: 'Post-Credits-Szene' },
  en: { tabProduction: 'Production', tabContactSheet: 'Contact sheet', tabReview: 'Review', tabRelease: 'Release', tabAgent: 'Agent', postCreditsScene: 'Post-Credits Scene' },
});
