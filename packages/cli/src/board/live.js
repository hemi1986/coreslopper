// The live channel on the page (POL-AnnounceBoardChanges, ADR 0069, ST-166, G12): one server-sent event stream to the
// board, never a poll. The server names what changed – a kind (state, queue, review, renders, progress, session) and the project – and the
// page fetches through the routes it already uses. Three parts, each a plain function so a test can drive it:
//   openLive      the stream, its loss ("Live updates paused · reconnecting…") and its return, 1 s then at most every 10 s;
//   liveReloads   which parts of the page an announcement concerns;
//   liveReloader  reloads them, but never under the user's hands: a part with a field the user typed in, a dialog or a
//                 playing medium is left as it is and shows "New data · Refresh" until the user clicks it or is done.
import { addStrings, el, t } from './lib.js';
import { liveBusy, watchEdits } from './nav.js';
import { agentOwner, refreshConversation, showAgentPanel } from './agent.js';

addStrings({
  de: { liveNew: 'Neue Daten · Aktualisieren' },
  en: { liveNew: 'New data · Refresh' },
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

/**
 * The slug and kind of a project's or series' view key ("project:demo-song"), or null for any other view. A project
 * document (`document:<slug>`) belongs to its project, but its text depends on no announced file.
 */
function viewOwner(active) {
  const match = /^(project|document|release|review|series|agent|series-agent):([a-z0-9-]+)$/.exec(String(active || ''));
  return match ? { kind: match[1], slug: match[2] } : null;
}

/**
 * What announcements concern, for the view `active` (its key, as in app.js): `nav` the Agent chip (a question, a
 * report or a session came or went), `panel` the agent panel of the project on screen, `main` the view itself – the overview and the
 * project list show every project, a project's views and a series' only that one (a series shows its episodes, so any).
 * The review player shows finished renders only, so the progress of a running one does not concern it.
 * `events` null means everything: the channel came back and any of it may have changed.
 */
export function liveReloads(events, active) {
  const owner = viewOwner(active);
  const isDocument = owner !== null && owner.kind === 'document';
  const isReview = owner !== null && owner.kind === 'review';
  if (events === null) return { nav: true, panel: owner !== null, main: !isDocument && (owner !== null || active === 'overview' || active === 'projects') };
  const mine = function (event) { return owner !== null && event.project === owner.slug; };
  const shown = function (event) { return mine(event) && !(isReview && event.kind === 'progress'); };
  return {
    // A question or report came or went, or a hosted session started, changed or ended (the chip counts them).
    nav: events.some(function (event) { return event.kind === 'review' || event.kind === 'session'; }),
    panel: owner !== null && events.some(function (event) { return (event.kind === 'review' || event.kind === 'session') && mine(event); }),
    main: !isDocument && events.length > 0 && (active === 'overview' || active === 'projects' || (owner !== null && (owner.kind === 'series' || events.some(shown)))),
  };
}

/**
 * Whether the conversation of the hosted session of the project on screen changed (ST-169): the agent's text arrives piece
 * by piece, so this is its own announcement, and it concerns the conversation only – never the view, never the chip.
 */
export function liveConversation(events, active) {
  const owner = viewOwner(active);
  return owner !== null && events.some(function (event) { return event.kind === 'conversation' && event.project === owner.slug; });
}

/**
 * Reload what an announcement concerns, unless the user is busy there. `deps`: { active(), busy(area), reload(area),
 * notice(area, shown) } with `area` 'nav', 'panel', 'main' or – reload only – 'conversation'. A busy area is marked and shows the notice; the notice's
 * click (`now`) reloads it anyway, and `retry` – called when something may have ended the busy state – reloads the
 * marked areas that are free again. `reload(area, now)` may answer a promise of `false`: the user became busy while the
 * data loaded, so nothing was drawn and the area waits like a busy one. `now` is true for the notice's click, which draws anyway.
 */
export function liveReloader(deps) {
  const stale = { panel: false, main: false };
  const reload = function (area, now) {
    stale[area] = false;
    deps.notice(area, false);
    Promise.resolve(deps.reload(area, now === true)).then(function (drawn) {
      if (drawn !== false) return;
      stale[area] = true;
      deps.notice(area, true);
    });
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
    change: function (events) {
      const others = events.filter(function (event) { return event.kind !== 'conversation'; });
      const plan = others.length ? liveReloads(others, deps.active()) : null;
      if (plan) handle(plan);
      // The conversation is drawn in place and never under the user's hands, so it is read even where the panel waits for them.
      if (liveConversation(events, deps.active()) && !(plan && plan.panel && !deps.busy('panel'))) deps.reload('conversation');
    },
    back: function () { handle(liveReloads(null, deps.active())); },
    /** The click on "New data · Refresh": reload that area now, whatever the user is doing there. */
    now: function (area) { if (stale[area]) reload(area, true); },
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

/**
 * The page's live wiring (app.js calls it once): the reloader over the page's containers, the notices, the check for
 * "the user is done" and the stream itself. `o`: { active() the view key, main, panel, mainNotice (the notice's host),
 * reloadMain(now) draws the view again without a spinner (a promise of false: it held back, see liveReloader), reloadNav() reads what waits and draws the bar, lost(isLost) }.
 * `o.deps` is for tests: { EventSource, setTimeout, clearTimeout, document, MutationObserver }.
 * Returns { reloader, channel, routed(redrawPanel) } – `routed` is called by the router after it drew a view.
 */
export function wireLive(o) {
  const d = Object.assign({
    document: typeof document === 'undefined' ? undefined : document,
    MutationObserver: typeof MutationObserver === 'undefined' ? undefined : MutationObserver,
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    clearTimeout: function (id) { clearTimeout(id); },
  }, o.deps);
  watchEdits(o.main);
  watchEdits(o.panel);

  let panelNotice = null;
  const reloader = liveReloader({
    active: o.active,
    busy: function (area) { return liveBusy(area === 'main' ? o.main : o.panel); },
    reload: function (area, now) {
      if (area === 'nav') return o.reloadNav();
      if (area === 'panel') return showAgentPanel(o.panel, o.active(), true);
      if (area === 'conversation') return refreshConversation(o.panel, o.active());
      return o.reloadMain(now);
    },
    notice: function (area, shown) {
      if (area === 'main') {
        o.mainNotice.innerHTML = '';
        o.mainNotice.hidden = !shown;
        if (shown) o.mainNotice.appendChild(noticeButton(function () { reloader.now('main'); }));
        return;
      }
      if (panelNotice) { panelNotice.remove(); panelNotice = null; }
      if (shown) { panelNotice = noticeButton(function () { reloader.now('panel'); }); o.panel.insertBefore(panelNotice, o.panel.firstChild); }
    },
  });

  // Once the user is done – a medium stopped, a dialog closed, a field left or saved – a view that waited is reloaded.
  let doneTimer = null;
  const maybeDone = function () {
    if (doneTimer !== null) d.clearTimeout(doneTimer);
    doneTimer = d.setTimeout(function () { doneTimer = null; reloader.retry(); }, 300);
  };
  if (d.document) ['pause', 'ended', 'focusout', 'change', 'click', 'keyup'].forEach(function (type) { d.document.addEventListener(type, maybeDone, true); });
  if (d.MutationObserver) {
    const observer = new d.MutationObserver(maybeDone);
    observer.observe(o.main, { childList: true, subtree: true });
    observer.observe(o.panel, { childList: true, subtree: true });
  }

  const channel = openLive({
    change: function (events) { reloader.change(events); },
    lost: o.lost,
    back: function () { reloader.back(); },
  }, d);

  return {
    reloader: reloader,
    channel: channel,
    /** The router drew a view: what waited for the old one is gone, and so is the notice of a panel drawn again. */
    routed: function (redrawPanel) {
      reloader.forget('main');
      const owner = agentOwner(o.active());
      if (redrawPanel || o.panel.getAttribute('data-owner') !== (owner ? owner.scope + '/' + owner.slug : null)) reloader.forget('panel');
    },
  };
}
