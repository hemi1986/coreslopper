// The agent panel (RM-WaitingForUser, ADR 0069, ST-162, G13, G15): at the right edge of every project and series view,
// collapsible, open or closed as this browser last left it. Its part "Waiting for you" shows every open board question
// of the project as its surface, oldest first; the Agent chip in the top bar counts what waits in every project and
// lists it. A click on an action of a question's surface sends the answer (ST-163); the card then reads the answer and
// the Agent chip is read again. Dismiss (ST-164) takes the card out of the panel and reads the Agent chip again.
// Otherwise the panel changes on Refresh and, live, when the board announces a change (live.js, ST-166).
// While a terminal session works on the project, the panel names it (RM-SessionClaim, ADR 0081); the board runs no agent itself.
import { addStrings, ago, api, el, local, pending, post, t } from './lib.js';
import { renderSurface } from './surface.js';

addStrings({
  de: {
    agentPanel: 'Agent', agentHide: 'Agent-Panel einklappen', agentShowPanel: 'Agent-Panel ausklappen',
    agentWaiting: 'Wartet auf dich',
    agentEmpty: 'Nichts wartet auf dich. Ein Agent fragt hier, wenn du etwas ansehen oder anhören sollst.',
    agentAsked: function (age, by) { return 'gefragt vor ' + age + ' · ' + by; },
    agentTerminal: 'Terminal-Session', agentBoard: 'Board-Session',
    agentDismiss: 'Verwerfen', agentCannotShow: 'Diese Frage kann nicht angezeigt werden: ',
    agentShowAll: function (n) { return 'Alle zeigen (' + n + ')'; },
    agentChip: function (n) { return 'Agent: ' + n + ' wartend'; }, agentChipList: 'Was wartet',
    agentClaim: function (age) { return 'Eine Sitzung ist im Terminal aktiv (zuletzt aktiv vor ' + age + ').'; },
    agentAnswered: function (time, label) { return 'Beantwortet ' + time + ': ' + label; },
    agentRefusedAnswered: 'Diese Frage wurde schon beantwortet.', agentRefusedDismissed: 'Diese Frage wurde verworfen.',
    agentRefusedChanged: 'Die Frage hat sich geändert, seit sie angezeigt wurde. Aktualisieren und erneut antworten.',
    agentRefusedRequired: function (name) { return name + ' ist erforderlich.'; },
    agentRefusedNoAction: function (name) { return 'Diese Frage hat keine Aktion „' + name + '“.'; },
    agentRefusedNoQuestion: function (key, series) { return 'Keine Frage „' + key + '“ in ' + (series ? 'dieser Serie.' : 'diesem Projekt.'); }
  },
  en: {
    agentPanel: 'Agent', agentHide: 'Collapse the agent panel', agentShowPanel: 'Expand the agent panel',
    agentWaiting: 'Waiting for you',
    agentEmpty: 'Nothing is waiting for you. An agent asks here when you need to look or listen.',
    agentAsked: function (age, by) { return 'asked ' + age + ' ago · ' + by; },
    agentTerminal: 'terminal session', agentBoard: 'board session',
    agentDismiss: 'Dismiss', agentCannotShow: 'This question cannot be shown: ',
    agentShowAll: function (n) { return 'Show all (' + n + ')'; },
    agentChip: function (n) { return 'Agent: ' + n + ' waiting'; }, agentChipList: 'What waits',
    agentClaim: function (age) { return 'A session is active in the terminal (last active ' + age + ' ago).'; },
    agentAnswered: function (time, label) { return 'Answered ' + time + ': ' + label; },
    agentRefusedAnswered: 'This question was already answered.', agentRefusedDismissed: 'This question was dismissed.',
    agentRefusedChanged: 'The question changed since it was shown. Refresh and answer again.',
    agentRefusedRequired: function (name) { return name + ' is required.'; },
    agentRefusedNoAction: function (name) { return 'This question has no action "' + name + '".'; },
    agentRefusedNoQuestion: function (key, series) { return 'No question "' + key + '" in this ' + (series ? 'series.' : 'project.'); }
  },
});

/** How many questions the panel shows before "Show all". */
export const AGENT_PANEL_SHOWN = 5;
/** Where this browser keeps whether the panel is open. */
export const AGENT_PANEL_KEY = 'coreslopper.board.agent-panel';

/** Whether the panel is open in this browser; open until the user collapses it. */
export function panelOpen() {
  try { return localStorage.getItem(AGENT_PANEL_KEY) !== 'closed'; } catch (error) { return true; }
}
export function setPanelOpen(open) {
  try { localStorage.setItem(AGENT_PANEL_KEY, open ? 'open' : 'closed'); } catch (error) { /* a browser without storage keeps it open */ }
}

/** The project or series of a route's view key, or null: a project's views (production, release, review) and a series. */
export function agentOwner(active) {
  const match = /^(project|document|release|review|series|agent|series-agent):([a-z0-9-]+)$/.exec(String(active || ''));
  if (!match) return null;
  return { scope: match[1] === 'series' || match[1] === 'series-agent' ? 'series' : 'projects', slug: match[2] };
}

/** The address of a project's or series' page. */
function ownerHash(scope, slug) { return (scope === 'series' ? '#/s/' : '#/p/') + slug; }

let summary = null;
/** What the user typed into the questions of the panel on screen; forgotten when another project's panel replaces it. */
let keptInputs = new Map();
let agentChanged = function () {};
/** Who draws the Agent chip again once what waits changed on the page (an answer). */
export function onAgentChange(fn) { agentChanged = fn; }

/** Load what waits in every project, for the chip; a failed request shows no chip. */
export function loadAgentSummary() {
  return api('/api/agent').then(function (body) { summary = body; return body; }, function () { summary = null; return null; });
}
/** What the last load read. */
export function agentSummary() { return summary; }

/** The Agent chip and its list per project (G11 amended): `Agent: 2 waiting` while questions wait, else no chip. */
export function agentChip(waiting) {
  if (!waiting || !waiting.total) return null;
  const open = function () { openAgentPanel(); list.hidden = true; chip.setAttribute('aria-expanded', 'false'); };
  const rows = waiting.owners.map(function (owner) {
    return el('li', {}, [
      el('a', { href: ownerHash(owner.scope, owner.slug), onclick: open }, [owner.slug]),
      el('span', { class: 'count', text: String(owner.count) }),
    ]);
  });
  const list = el('div', { class: 'agent-list', id: 'agent-list', role: 'region', 'aria-label': t('agentChipList'), hidden: true }, [el('ul', {}, rows)]);
  const chip = el('button', { class: 'small agent-chip waiting', 'aria-expanded': 'false', 'aria-controls': 'agent-list', text: t('agentChip')(waiting.total) });
  chip.addEventListener('click', function () {
    const shown = list.hidden;
    list.hidden = !shown;
    chip.setAttribute('aria-expanded', shown ? 'true' : 'false');
  });
  return el('span', { class: 'agent' }, [chip, list]);
}

/** The line that says a terminal session works on the project, and when it was last active. */
export function claimLine(claim) { return t('agentClaim')(ago(claim.lastActivity || claim.since)); }

/** A file of the panel's project or series on the board's file route. */
export function fileUrl(scope, slug) {
  const route = scope === 'series' ? '/series-files/' : '/files/';
  return function (path) { return route + encodeURIComponent(slug) + '/' + String(path).split('/').map(encodeURIComponent).join('/'); };
}

/**
 * One question card (G15): title, "asked <n> min ago · <session>", the surface and Dismiss; or the reason it cannot be
 * shown, with Dismiss only. `onGone(card)` takes a dismissed card out of the panel; `keep` (see renderSurface) carries
 * what the user typed and chose into the card drawn next for the same question.
 */
export function questionCard(question, scope, slug, now, onGone, keep) {
  const refused = el('p', { class: 'error', role: 'alert', hidden: true });
  let card = null;
  const dismiss = el('button', { type: 'button', class: 'small agent-dismiss', text: t('agentDismiss'), onclick: pending(function () {
    return dismissQuestion(card, refused, question, scope, slug, onGone);
  }) });
  if (question.unreadable !== undefined) {
    card = el('section', { class: 'question-card unreadable', 'data-key': question.key }, [
      el('p', { class: 'error', text: t('agentCannotShow') + question.unreadable }),
      refused,
      el('div', { class: 'question-actions' }, [dismiss]),
    ]);
    return card;
  }
  card = el('section', { class: 'question-card', 'data-key': question.key }, [
    el('h4', { text: question.title }),
    el('p', { class: 'sub', text: t('agentAsked')(ago(question.askedAt, now), question.askedBy === 'board' ? t('agentBoard') : t('agentTerminal')) }),
    renderSurface(question.surface, {
      file: fileUrl(scope, slug),
      shot: function (shot) { return scope === 'series' ? null : '#/p/' + slug + '/contact-sheet/' + encodeURIComponent(shot); },
      name: 'question-' + question.key,
      keep: keep,
      onAction: function (action, click) {
        return pending(function () { return answer(card, refused, question, scope, slug, action); })(click);
      },
    }),
    refused,
    el('div', { class: 'question-actions' }, [dismiss]),
  ]);
  return card;
}

/** A route of a question: `answer` or `dismiss`. */
function questionUrl(scope, slug, key, what) {
  return '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/questions/' + encodeURIComponent(key) + '/' + what;
}

/**
 * Send the answer (CMD-AnswerBoardQuestion). Answered, the card reads "Answered <time>: <label>" and offers nothing
 * more, and the Agent chip is read again; refused, the card says why and keeps what the user chose and typed.
 */
function answer(card, refused, question, scope, slug, action) {
  refused.hidden = true;
  // askedAt names the surface the user saw: the board refuses the answer when the agent asked again since.
  return post(questionUrl(scope, slug, question.key, 'answer'), { action: action.name, data: action.data, askedAt: question.askedAt }).then(function (answered) {
    card.className = 'question-card answered';
    card.innerHTML = '';
    card.appendChild(el('h4', { text: question.title }));
    card.appendChild(el('p', { class: 'answered-with', role: 'status', text: t('agentAnswered')(local(answered.answeredAt), action.label) }));
    return loadAgentSummary().then(function () { agentChanged(); });
  }, function (error) {
    refused.textContent = refusalText(error, scope);
    refused.hidden = false;
  });
}

/**
 * Dismiss the question (CMD-DismissBoardQuestion), one click without a confirmation. Dismissed – or, for a file the
 * board cannot read, moved aside – the card leaves the panel and the Agent chip is read again; refused, the card says
 * why and stays.
 */
function dismissQuestion(card, refused, question, scope, slug, onGone) {
  refused.hidden = true;
  // askedAt names the question the card shows: the board refuses the dismissal when the agent asked again since.
  // A card that cannot be shown has none, and its file is moved aside.
  const sent = question.unreadable === undefined ? { askedAt: question.askedAt } : {};
  return post(questionUrl(scope, slug, question.key, 'dismiss'), sent).then(function () {
    if (onGone) onGone(card); else card.remove();
    return loadAgentSummary().then(function () { agentChanged(); });
  }, function (error) {
    refused.textContent = refusalText(error, scope);
    refused.hidden = false;
  });
}

/** A refused answer or dismissal in the board's language, by the reason the board names; the board's own text for any other. */
function refusalText(error, scope) {
  const body = error.body || {};
  const names = Array.isArray(body.names) ? body.names.map(String) : [];
  switch (body.reason) {
    case 'answered': return t('agentRefusedAnswered');
    case 'dismissed': return t('agentRefusedDismissed');
    case 'changed': return t('agentRefusedChanged');
    case 'required': if (names.length) return names.map(t('agentRefusedRequired')).join(' '); break;
    case 'no-action': if (names.length) return t('agentRefusedNoAction')(names[0]); break;
    case 'no-question': if (names.length) return t('agentRefusedNoQuestion')(names[0], scope === 'series'); break;
  }
  return error.message;
}

/**
 * What the last drawing of a question's surface ended with, for the next one: the same question (its key and the time
 * it was asked) keeps the user's input, one the agent asked again starts empty.
 */
function keptSurface(kept, question) {
  if (!kept || question.unreadable !== undefined) return undefined;
  const known = kept.get(question.key);
  if (known && known.askedAt === question.askedAt) return known.keep;
  const entry = { askedAt: question.askedAt, keep: {} };
  kept.set(question.key, entry);
  return entry.keep;
}

/** The drawn panel's switch: collapse or expand it in place, keeping what the user picked and typed. */
let expandDrawn = null;

/**
 * Open the agent panel (a link of the Agent chip): stored for this browser, and the drawn panel expanded in place –
 * a link to the project on screen changes no address, and a tab of the same project keeps its panel.
 */
export function openAgentPanel() {
  setPanelOpen(true);
  if (expandDrawn) expandDrawn(true);
}

/**
 * Draw the panel into `container` from a panel answer of /api/agent/…: the switch, and "Waiting for you" with the
 * oldest five questions and "Show all (<n>)" for more. Collapsed, only the switch shows; collapsing and expanding
 * change the drawn panel and never draw it again. `kept` (a Map, per project) holds what the user typed into a question
 * and chose in it, so a panel drawn again for a live update shows the same question as the user left it (G12).
 */
export function renderAgentPanel(container, panel, now, kept) {
  container.innerHTML = '';
  container.hidden = false;
  const toggle = el('button', { type: 'button', class: 'small agent-toggle' });
  container.appendChild(el('div', { class: 'agent-head' }, [toggle]));
  const empty = function () { return el('p', { class: 'empty', text: t('agentEmpty') }); };
  // A dismissed card leaves the panel: the next hidden one moves up, and with none left the part reads as empty.
  const gone = function (card) {
    const at = cards.indexOf(card);
    if (at < 0) return;
    cards.splice(at, 1);
    card.remove();
    if (folded) {
      if (at < AGENT_PANEL_SHOWN && cards.length >= AGENT_PANEL_SHOWN) shown.appendChild(cards[AGENT_PANEL_SHOWN - 1]);
      if (cards.length > AGENT_PANEL_SHOWN) more.textContent = t('agentShowAll')(cards.length);
      else { more.remove(); folded = false; }
    }
    if (!cards.length) { shown.remove(); content.appendChild(empty()); }
    setExpanded(toggle.getAttribute('aria-expanded') === 'true');
  };
  const cards = panel.questions.map(function (question) { return questionCard(question, panel.scope, panel.slug, now, gone, keptSurface(kept, question)); });
  const shown = el('div', { class: 'agent-questions' }, cards.slice(0, AGENT_PANEL_SHOWN));
  const more = cards.length > AGENT_PANEL_SHOWN ? el('button', { type: 'button', class: 'small agent-more', text: t('agentShowAll')(cards.length), onclick: function () {
    cards.slice(AGENT_PANEL_SHOWN).forEach(function (card) { shown.appendChild(card); });
    more.remove();
    folded = false;
  } }) : null;
  // Whether "Show all" still hides the cards after the first five.
  let folded = more !== null;
  const content = el('section', { class: 'agent-waiting' }, [
    el('h3', { text: t('agentWaiting') }),
    cards.length ? shown : empty(),
    more,
  ]);
  container.appendChild(content);
  const claim = panel.claim ? el('p', { class: 'sub session-claim', role: 'status', text: claimLine(panel.claim) }) : null;
  if (claim) container.appendChild(claim);
  const setExpanded = function (open) {
    container.className = 'agent-panel' + (open ? '' : ' collapsed');
    content.hidden = !open;
    if (claim) claim.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('title', open ? t('agentHide') : t('agentShowPanel'));
    toggle.textContent = open ? t('agentPanel') + ' ›' : '‹ ' + t('agentPanel') + (cards.length ? ' · ' + cards.length : '');
  };
  toggle.addEventListener('click', function () {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setPanelOpen(open);
    setExpanded(open);
  });
  setExpanded(panelOpen());
  expandDrawn = setExpanded;
}

/**
 * Show the panel of the route's project or series in `container`, or hide it on any other view. `reload` false keeps
 * a panel that already shows that project (a tab change, a shot's modal); true reads it again (first load, Refresh).
 */
export function showAgentPanel(container, active, reload) {
  const owner = agentOwner(active);
  if (!owner) {
    container.innerHTML = '';
    container.hidden = true;
    container.removeAttribute('data-owner');
    expandDrawn = null;
    keptInputs = new Map();
    return Promise.resolve();
  }
  const key = owner.scope + '/' + owner.slug;
  if (!reload && container.getAttribute('data-owner') === key) return Promise.resolve();
  if (container.getAttribute('data-owner') !== key) keptInputs = new Map();
  container.setAttribute('data-owner', key);
  return api('/api/agent/' + owner.scope + '/' + encodeURIComponent(owner.slug)).then(function (panel) {
    if (container.getAttribute('data-owner') !== key) return;
    renderAgentPanel(container, panel, Date.now(), keptInputs);
  }, function (error) {
    if (container.getAttribute('data-owner') !== key) return;
    container.innerHTML = '';
    container.hidden = false;
    container.appendChild(el('p', { class: 'error', text: t('failed') + ': ' + error.message }));
  });
}
