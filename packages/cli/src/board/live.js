// The live channel on the page (POL-AnnounceBoardChanges, ADR 0069, ST-166, G12): one server-sent event stream to the
// board, never a poll. The server names what changed – a kind (state, queue, review, renders) and the project – and the
// page fetches through the routes it already uses. Three parts, each a plain function so a test can drive it:
//   openLive      the stream, its loss ("Live updates paused · reconnecting…") and its return, 1 s then at most every 10 s;
//   liveReloads   which parts of the page an announcement concerns;
//   liveReloader  reloads them, but never under the user's hands: a part with a field the user typed in, a dialog or a
//                 playing medium is left as it is and shows "New data · Refresh" until the user clicks it or is done.
import { addStrings, el, t } from './lib.js';

addStrings({
  de: { livePaused: 'Live-Updates pausiert · verbindet neu …', liveNew: 'Neue Daten · Aktualisieren' },
  en: { livePaused: 'Live updates paused · reconnecting…', liveNew: 'New data · Refresh' },
});

/** The stream's address. */
export const LIVE_URL = '/api/events';
/** The first reconnect comes after this many milliseconds, each later one after twice as many, up to the maximum. */
export const RECONNECT_FIRST = 1000;
export const RECONNECT_MAX = 10000;
/** Announcements that arrive within this window are handled together. */
export const GATHER = 40;

/** How long to wait before the reconnect after `failures` failed tries in a row (0 for the first). */
export function reconnectDelay(failures) {
  return Math.min(RECONNECT_MAX, RECONNECT_FIRST * Math.pow(2, failures));
}

/**
 * Open the stream. `on.change(events)` gets the announcements gathered in one window, `on.lost(true|false)` says whether
 * the channel is lost, and `on.back()` is called when it returns after a loss – the page then reloads what it shows.
 * `deps` is for tests: { EventSource, setTimeout, clearTimeout }. Returns { close }, or null without EventSource.
 */
export function openLive(on, deps) {
  const d = Object.assign({
    EventSource: typeof EventSource === 'undefined' ? undefined : EventSource,
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    clearTimeout: function (id) { clearTimeout(id); },
  }, deps);
  if (!d.EventSource) return null;
  let source = null, retry = null, lost = false, failures = 0, closed = false;
  let gathered = [], gathering = null;

  const flush = function () {
    gathering = null;
    const events = gathered;
    gathered = [];
    if (events.length) on.change(events);
  };
  const connect = function () {
    retry = null;
    if (closed) return;
    source = new d.EventSource(LIVE_URL);
    source.onopen = function () {
      failures = 0;
      if (!lost) return;
      lost = false;
      on.lost(false);
      on.back();
    };
    source.addEventListener('change', function (message) {
      let event;
      try { event = JSON.parse(message.data); } catch (error) { return; }
      if (!event || typeof event.kind !== 'string' || typeof event.project !== 'string') return;
      gathered.push(event);
      if (gathering === null) gathering = d.setTimeout(flush, GATHER);
    });
    source.onerror = function () {
      // The browser would try again by itself, but without the pace the board asks for: close it and wait.
      source.close();
      source = null;
      if (!lost) { lost = true; on.lost(true); }
      retry = d.setTimeout(connect, reconnectDelay(failures++));
    };
  };
  connect();
  return {
    close: function () {
      closed = true;
      if (source) source.close();
      if (retry !== null) d.clearTimeout(retry);
      if (gathering !== null) d.clearTimeout(gathering);
    },
  };
}

/** The slug and kind of a project's or series' view key ("project:demo-song"), or null for any other view. */
function viewOwner(active) {
  const match = /^(project|release|review|series):([a-z0-9-]+)$/.exec(String(active || ''));
  return match ? { kind: match[1], slug: match[2] } : null;
}

/**
 * What announcements concern, for the view `active` (its key, as in app.js): `nav` the Agent chip (a question or a
 * report came or went), `panel` the agent panel of the project on screen, `main` the view itself – the overview and the
 * project list show every project, a project's views and a series' only that one (a series shows its episodes, so any).
 * `events` null means everything: the channel came back and any of it may have changed.
 */
export function liveReloads(events, active) {
  const owner = viewOwner(active);
  if (events === null) return { nav: true, panel: owner !== null, main: owner !== null || active === 'overview' || active === 'projects' };
  const mine = function (event) { return owner !== null && event.project === owner.slug; };
  return {
    nav: events.some(function (event) { return event.kind === 'review'; }),
    panel: owner !== null && events.some(function (event) { return event.kind === 'review' && mine(event); }),
    main: events.length > 0 && (active === 'overview' || active === 'projects' || (owner !== null && (owner.kind === 'series' || events.some(mine)))),
  };
}

/**
 * Reload what an announcement concerns, unless the user is busy there. `deps`: { active(), busy(area), reload(area),
 * notice(area, shown) } with `area` 'nav', 'panel' or 'main'. A busy area is marked and shows the notice; the notice's
 * click (`now`) reloads it anyway, and `retry` – called when something may have ended the busy state – reloads the
 * marked areas that are free again.
 */
export function liveReloader(deps) {
  const stale = { panel: false, main: false };
  const reload = function (area) {
    stale[area] = false;
    deps.notice(area, false);
    deps.reload(area);
  };
  const handle = function (plan) {
    if (plan.nav) deps.reload('nav');
    ['panel', 'main'].forEach(function (area) {
      if (!plan[area]) return;
      if (deps.busy(area)) { stale[area] = true; deps.notice(area, true); } else reload(area);
    });
  };
  const forget = function (area) {
    if (!stale[area]) return;
    stale[area] = false;
    deps.notice(area, false);
  };
  return {
    change: function (events) { handle(liveReloads(events, deps.active())); },
    back: function () { handle(liveReloads(null, deps.active())); },
    /** The click on "New data · Refresh": reload that area now, whatever the user is doing there. */
    now: function (area) { if (stale[area]) reload(area); },
    retry: function () { ['panel', 'main'].forEach(function (area) { if (stale[area] && !deps.busy(area)) reload(area); }); },
    /** The area was drawn again (Refresh, another view): nothing waits for it any more. */
    forget: function (area) { if (area === undefined) { forget('panel'); forget('main'); } else forget(area); },
    stale: function (area) { return stale[area]; },
  };
}

/** The notice's button: "New data · Refresh". */
export function noticeButton(onclick) {
  return el('button', { type: 'button', class: 'small live-notice', text: t('liveNew'), onclick: onclick });
}
