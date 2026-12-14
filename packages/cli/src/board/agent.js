// The agent panel (RM-WaitingForUser, ADR 0069, ST-162, G13, G15): at the right edge of every project and series view,
// collapsible, open or closed as this browser last left it. Its part "Waiting for you" shows every open board question
// of the project as its surface, oldest first; the Agent chip in the top bar counts what waits in every project and
// lists it. A click on an action of a question's surface sends the answer (ST-163); the card then reads the answer and
// the Agent chip is read again. Dismiss (ST-164) takes the card out of the panel and reads the Agent chip again.
// Otherwise the panel changes on Refresh and, live, when the board announces a change (live.js, ST-166).
// Its part "Session" (ST-168) starts an agent session with a first message of the user's own and shows the hosted
// session of the project; the next action of the production view starts one with its command (`startInBoard`). The part
// is also where the user talks to the agent (ST-169): the conversation (the user's messages, the agent's text as it is
// written, one line per tool call, a turn's cost) with the message input under it. The live channel announces a changed
// conversation on its own (kind `conversation`), and the page draws it in place – the message input, its text and its
// focus stay untouched – so the agent's text arrives while the user writes the next message. "Stop" (ST-170) sits beside the
// input while a turn runs: one click interrupts the turn, and the session stays. "End session" (ST-171) ends it: during a running
// turn the board first asks "The agent is still working. End anyway?"; an ended session keeps its conversation and says when
// and why it ended, with its total cost estimate.
// An ended session offers "Resume" and `claude --resume <id>` to copy (ST-174); "Earlier sessions" lists the project's last hosted sessions
// with when and why they ended, each opens its conversation and offers the same two. A resume is only ever the user's click.
// A tool call the workspace's rules do not allow waits for the user (ST-172): its card sits under "Waiting for you" with "Allow once",
// "Always allow" (only when Claude Code suggests a rule, labelled with it) and "Deny" with an optional note, and its line sits at its
// place in the conversation, which then reads the decision. The cards are drawn again only when the set of waiting requests changes.
import { addStrings, ago, api, copyButton, el, getLang, local, pending, post, t } from './lib.js';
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
    agentChipSessions: function (n) { return 'Agent: ' + n + (n === 1 ? ' Sitzung' : ' Sitzungen'); },
    agentChipBoth: function (n, waiting) { return 'Agent: ' + n + (n === 1 ? ' Sitzung' : ' Sitzungen') + ' · ' + waiting + ' wartend'; },
    agentChipIdle: 'Agent: bereit', agentSessionRunning: function (time) { return 'läuft seit ' + time; },
    agentSession: 'Sitzung', agentStart: 'Sitzung starten', agentStartInBoard: 'Im Board starten',
    agentFirstMessage: 'Erste Nachricht (optional)',
    agentStates: { running: 'Arbeitet', idle: 'Bereit', ended: 'Beendet' }, agentStartedAt: function (time) { return 'gestartet ' + time; },
    agentMessagePlaceholder: 'Schreibe dem Agenten oder tippe / für einen Befehl.', agentMessage: 'Nachricht an den Agenten', agentSend: 'Senden',
    agentStopped: 'Von dir gestoppt', agentStop: 'Stopp', agentStopRefused: { 'nothing-running': 'Nichts läuft.', 'not-sent': 'Der Stopp konnte nicht an Claude Code gesendet werden.' },
    agentSessionWaiting: function (n) { return n + ' wartend'; },
    agentEnd: 'Sitzung beenden', agentEndConfirm: 'Der Agent arbeitet noch. Trotzdem beenden?',
    agentEndRefused: { 'no-session': 'Es läuft keine Sitzung.', confirm: 'Der Agent arbeitet noch. Trotzdem beenden?' },
    agentEndedAt: function (time) { return 'Sitzung beendet ' + time; },
    agentEndReasons: {
      user: 'Von dir beendet.', 'idle 60 min': 'Nach 60 Minuten ohne Aktivität beendet.', 'board stopped': 'Beendet, weil das Board gestoppt wurde.',
      login: 'Claude Code konnte sich nicht anmelden.', exited: 'Claude Code wurde beendet.',
      exitedCode: function (code) { return 'Claude Code wurde beendet (Code ' + code + ').'; }, exitedSignal: function (signal) { return 'Claude Code wurde beendet (Signal ' + signal + ').'; }
    },
    agentEndedCost: function (usd) { return 'Gesamt geschätzt ' + dollars(usd); }, agentEndedSubscription: 'Gesamt von deinem Abo gedeckt',
    agentQueued: 'in der Warteschlange', agentConversationEmpty: 'Sitzung gestartet. Schreibe dem Agenten oder tippe / für einen Befehl.',
    agentShowEarlier: function (n) { return 'Frühere zeigen (' + n + ')'; },
    agentCostEstimate: function (usd) { return 'geschätzt ' + dollars(usd); }, agentCostSubscription: 'von deinem Abo gedeckt',
    agentMessageRefused: {
      'no-session': 'Keine Sitzung läuft. Starte zuerst eine.',
      'too-long': 'Eine Nachricht hat höchstens 20.000 Zeichen.',
      empty: 'Schreibe zuerst eine Nachricht.',
      'not-sent': 'Die Nachricht konnte nicht an Claude Code gesendet werden.'
    },
    agentQuestionAsked: function (title) { return 'Auf dem Board gefragt: ' + title; },
    agentYou: 'Du', agentFromBoard: 'Board', agentNoSession: 'Keine Sitzung läuft. Starte eine, um den Agenten hier arbeiten zu lassen.',
    agentClaimBoard: function (time) { return 'Eine Sitzung läuft im Board (seit ' + time + ').'; },
    agentClaimTerminal: function (age) { return 'Eine Sitzung ist im Terminal aktiv (zuletzt aktiv vor ' + age + ').'; },
    agentStartRefused: {
      'hosted-claim': function (time) { return 'Im Board läuft schon eine Sitzung (seit ' + time + ').'; },
      'terminal-claim': function (minutes) { return 'Im Terminal ist eine Sitzung aktiv (zuletzt aktiv vor ' + minutes + ' min). Beende sie dort oder warte, bis sie 10 Minuten ruhig war.'; },
      limit: 'Drei Sitzungen laufen schon. Beende zuerst eine.',
      off: 'Gehostete Sitzungen sind abgeschaltet (board.agent).',
      'no-claude': 'Claude Code wurde nicht gefunden. Installiere es oder setze CORESLOPPER_CLAUDE_BIN; kopiere bis dahin den Befehl in ein Terminal.',
      container: 'Der Board-Container hostet keine Sitzung; kopiere den Befehl in ein Terminal.',
      config: 'config/defaults.yaml kann nicht gelesen werden, daher sind gehostete Sitzungen nicht verfügbar. Repariere die Datei oder kopiere den Befehl in ein Terminal.',
      'no-session': 'Es gibt keine beendete Sitzung zum Fortsetzen.',
      gone: 'Claude Code hat diese Sitzung nicht mehr. Starte eine neue.',
      'not-started': function (detail) { return 'Claude Code konnte diese Sitzung nicht fortsetzen' + (detail ? ': ' + detail : '.'); }
    },
    agentResume: 'Fortsetzen', agentResumeTerminal: 'Im Terminal fortsetzen:', agentResumedAt: function (time) { return 'Fortgesetzt ' + time; },
    agentResumedSince: function (time) { return 'fortgesetzt ' + time; },
    agentEarlierSessions: 'Frühere Sitzungen', agentOpenSession: 'Öffnen', agentCurrentSession: 'Zurück zur aktuellen Sitzung',
    agentEarlierEnded: function (time, reason) { return 'beendet ' + time + ' · ' + reason; },
    agentAnswered: function (time, label) { return 'Beantwortet ' + time + ': ' + label; },
    agentPermissionWants: 'Der Agent möchte ausführen:', agentAllowOnce: 'Einmal erlauben', agentAlwaysAllow: 'Immer erlauben', agentDeny: 'Ablehnen',
    agentDenyNote: 'Hinweis an den Agenten (optional)',
    agentPermissionDecided: {
      'allow once': function (time) { return 'Einmal erlaubt ' + time; },
      'always allow': function (time, rule) { return 'Immer erlaubt ' + time + (rule ? ': ' + rule : ''); },
      deny: function (time, note) { return 'Abgelehnt ' + time + (note ? ': ' + note : ''); }
    },
    agentPermissionRefused: {
      'not-waiting': 'Diese Anfrage wartet nicht mehr.', 'too-long': 'Ein Hinweis hat höchstens 500 Zeichen.',
      'no-rule': 'Claude Code schlägt für diesen Aufruf keine Regel vor.', 'not-sent': 'Die Entscheidung konnte nicht an Claude Code gesendet werden.'
    },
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
    agentChipSessions: function (n) { return 'Agent: ' + n + (n === 1 ? ' session' : ' sessions'); },
    agentChipBoth: function (n, waiting) { return 'Agent: ' + n + (n === 1 ? ' session' : ' sessions') + ' · ' + waiting + ' waiting'; },
    agentChipIdle: 'Agent: idle', agentSessionRunning: function (time) { return 'running since ' + time; },
    agentSession: 'Session', agentStart: 'Start session', agentStartInBoard: 'Start in board',
    agentFirstMessage: 'First message (optional)',
    agentStates: { running: 'Working', idle: 'Idle', ended: 'Ended' }, agentStartedAt: function (time) { return 'started ' + time; },
    agentMessagePlaceholder: 'Write to the agent, or type / for a command.', agentMessage: 'Message to the agent', agentSend: 'Send',
    agentStopped: 'Stopped by you', agentStop: 'Stop', agentStopRefused: { 'nothing-running': 'Nothing is running.', 'not-sent': 'The stop could not be sent to Claude Code.' },
    agentSessionWaiting: function (n) { return n + ' waiting'; },
    agentEnd: 'End session', agentEndConfirm: 'The agent is still working. End anyway?',
    agentEndRefused: { 'no-session': 'No session is running.', confirm: 'The agent is still working. End anyway?' },
    agentEndedAt: function (time) { return 'Session ended ' + time; },
    agentEndReasons: {
      user: 'Ended by you.', 'idle 60 min': 'Ended after 60 minutes without activity.', 'board stopped': 'Ended because the board stopped.',
      login: 'Claude Code could not log in.', exited: 'Claude Code exited.',
      exitedCode: function (code) { return 'Claude Code exited (code ' + code + ').'; }, exitedSignal: function (signal) { return 'Claude Code exited (signal ' + signal + ').'; }
    },
    agentEndedCost: function (usd) { return 'Total est. ' + dollars(usd); }, agentEndedSubscription: 'Total covered by your subscription',
    agentQueued: 'queued', agentConversationEmpty: 'Session started. Write to the agent, or type / for a command.',
    agentShowEarlier: function (n) { return 'Show earlier (' + n + ')'; },
    agentCostEstimate: function (usd) { return 'est. ' + dollars(usd); }, agentCostSubscription: 'covered by your subscription',
    agentMessageRefused: {
      'no-session': 'No session is running. Start one first.',
      'too-long': 'A message has at most 20,000 characters.',
      empty: 'Write a message first.',
      'not-sent': 'The message could not be sent to Claude Code.'
    },
    agentQuestionAsked: function (title) { return 'Asked on the board: ' + title; },
    agentYou: 'You', agentFromBoard: 'Board', agentNoSession: 'No session is running. Start one to let the agent work here.',
    agentClaimBoard: function (time) { return 'A session is running in the board (since ' + time + ').'; },
    agentClaimTerminal: function (age) { return 'A session is active in the terminal (last active ' + age + ' ago).'; },
    agentStartRefused: {
      'hosted-claim': function (time) { return 'A session is already running in the board (since ' + time + ').'; },
      'terminal-claim': function (minutes) { return 'A session is active in the terminal (last active ' + minutes + ' min ago). Finish it there, or wait until it has been quiet for 10 minutes.'; },
      limit: 'Three sessions are already running. End one first.',
      off: 'Hosted sessions are switched off (board.agent).',
      'no-claude': 'Claude Code was not found. Install it or set CORESLOPPER_CLAUDE_BIN; until then copy the command into a terminal.',
      container: 'The board container hosts no session; copy the command into a terminal.',
      config: 'config/defaults.yaml cannot be read, so hosted sessions are not available. Fix the file, or copy the command into a terminal.',
      'no-session': 'There is no ended session to resume.',
      gone: 'Claude Code no longer has this session. Start a new one.',
      'not-started': function (detail) { return 'Claude Code could not resume this session' + (detail ? ': ' + detail : '.'); }
    },
    agentResume: 'Resume', agentResumeTerminal: 'Continue in a terminal:', agentResumedAt: function (time) { return 'Resumed ' + time; },
    agentResumedSince: function (time) { return 'resumed ' + time; },
    agentEarlierSessions: 'Earlier sessions', agentOpenSession: 'Open', agentCurrentSession: 'Back to the current session',
    agentEarlierEnded: function (time, reason) { return 'ended ' + time + ' · ' + reason; },
    agentAnswered: function (time, label) { return 'Answered ' + time + ': ' + label; },
    agentPermissionWants: 'The agent wants to run:', agentAllowOnce: 'Allow once', agentAlwaysAllow: 'Always allow', agentDeny: 'Deny',
    agentDenyNote: 'Note to the agent (optional)',
    agentPermissionDecided: {
      'allow once': function (time) { return 'Allowed once ' + time; },
      'always allow': function (time, rule) { return 'Always allowed ' + time + (rule ? ': ' + rule : ''); },
      deny: function (time, note) { return 'Denied ' + time + (note ? ': ' + note : ''); }
    },
    agentPermissionRefused: {
      'not-waiting': 'This request is no longer waiting.', 'too-long': 'A note has at most 500 characters.',
      'no-rule': 'Claude Code suggests no rule for this call.', 'not-sent': 'The decision could not be sent to Claude Code.'
    },
    agentRefusedAnswered: 'This question was already answered.', agentRefusedDismissed: 'This question was dismissed.',
    agentRefusedChanged: 'The question changed since it was shown. Refresh and answer again.',
    agentRefusedRequired: function (name) { return name + ' is required.'; },
    agentRefusedNoAction: function (name) { return 'This question has no action "' + name + '".'; },
    agentRefusedNoQuestion: function (key, series) { return 'No question "' + key + '" in this ' + (series ? 'series.' : 'project.'); }
  },
});

/** A dollar figure as the board's language writes it ("$0.42", "0,42 $"). */
function dollars(usd) {
  return new Intl.NumberFormat(getLang() === 'de' ? 'de-DE' : 'en-US', { style: 'currency', currency: 'USD' }).format(usd);
}

/** How many conversation entries the panel shows, and how many more each "Show earlier" adds (the host keeps up to 1000). */
export const CONVERSATION_SHOWN = 200;
const CONVERSATION_KEPT = 1000;
/** The longest message; the page checks it before it sends a text that the board's request limit would refuse in other words. */
const MESSAGE_MAX = 20000;
/** The longest note a denial carries to the agent. */
const NOTE_MAX = 500;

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
/** What the user wrote into the message input of the panel on screen and has not sent, by `scope/slug` of the panel's data. */
const drafts = new Map();
/** How many conversation entries the panel on screen asked for ("Show earlier" asks for 200 more). */
let entriesAsked = CONVERSATION_SHOWN;
/** The earlier session the panel on screen opened from "Earlier sessions"; null shows the last one. */
let sessionOpened = null;
/** What the user typed into the questions of the panel on screen; forgotten when another project's panel replaces it. */
let keptInputs = new Map();
/** The notes the user is writing to a denial, by request id; they survive a redraw of the panel. */
const notes = new Map();

let agentChanged = function () {};
/** Who draws the Agent chip again once what waits changed on the page (an answer). */
export function onAgentChange(fn) { agentChanged = fn; }

/** Load what waits in every project, for the chip; a failed request shows no chip. */
export function loadAgentSummary() {
  return api('/api/agent').then(function (body) { summary = body; return body; }, function () { summary = null; return null; });
}
/** What the last load read. */
export function agentSummary() { return summary; }

/** The clock time of an instant, as the next action and the panel say it ("14:02"). */
export function clock(iso) {
  return new Intl.DateTimeFormat(getLang(), { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

/**
 * The Agent chip and its list per project (G11 amended): `Agent: 2 waiting` while questions wait, `Agent: 1 session`
 * while the board hosts sessions (both, `Agent: 1 session · 2 waiting`), and `Agent: idle` when hosted sessions are on
 * and nothing runs or waits; with hosted sessions off or unavailable and nothing waiting, no chip.
 */
export function agentChip(waiting) {
  if (!waiting) return null;
  const hosted = waiting.hosted || { available: false, live: 0, sessions: [] };
  const sessions = hosted.live || 0;
  if (!waiting.total && !hosted.waiting && !sessions) return hosted.available ? el('span', { class: 'agent' }, [el('span', { class: 'small agent-chip idle', text: t('agentChipIdle') })]) : null;
  // What waits for the user: the open questions and the permission requests of the hosted sessions' turns (ST-170).
  const total = (waiting.total || 0) + (hosted.waiting || 0);
  const label = !sessions ? t('agentChip')(total) : total ? t('agentChipBoth')(sessions, total) : t('agentChipSessions')(sessions);
  const open = function () { openAgentPanel(); list.hidden = true; chip.setAttribute('aria-expanded', 'false'); };
  const rows = waiting.owners.map(function (owner) {
    return el('li', {}, [
      el('a', { href: ownerHash(owner.scope, owner.slug), onclick: open }, [owner.slug]),
      el('span', { class: 'count', text: String(owner.count) }),
    ]);
  }).concat((hosted.sessions || []).map(function (session) {
    return el('li', {}, [
      el('a', { href: ownerHash(session.scope, session.slug), onclick: open }, [session.slug]),
      el('span', { class: 'count', text: t('agentSessionRunning')(clock(session.since)) + (session.waiting ? ' · ' + t('agentSessionWaiting')(session.waiting) : '') }),
    ]);
  }));
  const list = el('div', { class: 'agent-list', id: 'agent-list', role: 'region', 'aria-label': t('agentChipList'), hidden: true }, [el('ul', {}, rows)]);
  const chip = el('button', { class: 'small agent-chip' + (total ? ' waiting' : ''), 'aria-expanded': 'false', 'aria-controls': 'agent-list', text: label });
  chip.addEventListener('click', function () {
    const shown = list.hidden;
    list.hidden = !shown;
    chip.setAttribute('aria-expanded', shown ? 'true' : 'false');
  });
  return el('span', { class: 'agent' }, [chip, list]);
}

/** A refused start in the board's language, by the reason the board names; the board's own text for any other. */
function startRefusalText(error) {
  const body = error.body || {};
  const words = t('agentStartRefused')[body.reason];
  if (words === undefined) return error.message;
  return typeof words === 'function' ? words((body.names || [])[0]) : words;
}

/**
 * Start an agent session for a project or series (CMD-StartAgentSession) with `message` as its first message, or none.
 * Resolves with what the board started, or rejects with the refusal's text as the error's message.
 */
export function startSession(scope, slug, message) {
  const url = '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/sessions';
  return post(url, message === undefined || message === '' ? {} : { message: message }).then(function (started) {
    // The new session is the project's last one: the panel no longer stays on an earlier session the user opened.
    sessionOpened = null;
    return loadAgentSummary().then(function () { agentChanged(); return started; });
  }, function (error) {
    throw new Error(startRefusalText(error));
  });
}

/**
 * Resume an ended hosted session of a project or series (CMD-ResumeAgentSession): `session` is its id, absent for the last one. Resolves with
 * what the board resumed (`{ project, session, resumedAt, state }`), or rejects with the refusal's text as the error's message.
 */
export function resumeSession(scope, slug, session) {
  const url = '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/resume';
  return post(url, session ? { session: session } : {}).then(function (resumed) {
    sessionOpened = null;
    return loadAgentSummary().then(function () { agentChanged(); return resumed; });
  }, function (error) {
    throw new Error(startRefusalText(error));
  });
}

/** A refused message in the board's language, by the reason the board names; the board's own text for any other. */
function messageRefusalText(error) {
  const words = t('agentMessageRefused')[(error.body || {}).reason];
  return words === undefined ? error.message : words;
}

/**
 * Send a message to the hosted session of a project or series (CMD-SendAgentMessage). Resolves with what the board sent
 * (`{ text, sentAt, queued }`), or rejects with the refusal's text as the error's message.
 */
export function sendMessage(scope, slug, text) {
  const url = '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/messages';
  return post(url, { message: text }).then(function (sent) { return sent; }, function (error) {
    throw new Error(messageRefusalText(error));
  });
}

/** A refused stop in the board's language, by the reason the board names; the board's own text for any other. */
function stopRefusalText(error) {
  const words = t('agentStopRefused')[(error.body || {}).reason];
  return words === undefined ? error.message : words;
}

/**
 * Stop the running turn of the hosted session of a project or series (CMD-StopAgentTurn). Resolves with what the board
 * stopped (`{ project, session, stoppedAt }`), or rejects with the refusal's text as the error's message.
 */
export function stopTurn(scope, slug) {
  const url = '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/stop';
  return post(url, {}).then(function (stopped) { return stopped; }, function (error) {
    throw new Error(stopRefusalText(error));
  });
}

/** A refused end in the board's language, by the reason the board names; the board's own text for any other. */
function endRefusalError(error) {
  const reason = (error.body || {}).reason;
  const words = t('agentEndRefused')[reason];
  const refused = new Error(words === undefined ? error.message : words);
  refused.reason = reason;
  return refused;
}

/**
 * End the hosted session of a project or series (CMD-EndAgentSession). `confirmed` says the user agreed to end it during a
 * running turn. Resolves with what the board ended (`{ project, session, endedAt, reason }`), or rejects with the refusal's text
 * as the error's message and its reason (`confirm`: the turn runs and the user must agree first) as the error's `reason`.
 */
export function endSession(scope, slug, confirmed) {
  const url = '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/end';
  return post(url, confirmed ? { confirmed: true } : {}).then(function (ended) { return ended; }, function (error) {
    throw endRefusalError(error);
  });
}

/** A refused decision in the board's language, by the reason the board names; the board's own text for any other. */
function permissionRefusalError(error) {
  const reason = (error.body || {}).reason;
  const words = t('agentPermissionRefused')[reason];
  const refused = new Error(words === undefined ? error.message : words);
  refused.reason = reason;
  return refused;
}

/**
 * Decide a waiting permission request of the hosted session of a project or series (CMD-DecidePermissionRequest): `decision` is
 * `allow once`, `always allow` or `deny`, `note` goes with a denial. Resolves with what the board decided (`{ request, decision, note?,
 * decidedAt }`), or rejects with the refusal's text as the error's message and its reason as the error's `reason`.
 */
export function decidePermission(scope, slug, request, decision, note) {
  const url = '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/permissions/' + encodeURIComponent(request) + '/decide';
  return post(url, note ? { decision: decision, note: note } : { decision: decision }).then(function (decided) { return decided; }, function (error) {
    throw permissionRefusalError(error);
  });
}

/** The line that says what holds a project's claim: a session in the board since a time, or a terminal session's last activity. */
function claimLine(claim) {
  return t(claim.origin === 'board' ? 'agentClaimBoard' : 'agentClaimTerminal')(claim.origin === 'board' ? clock(claim.since) : ago(claim.lastActivity || claim.since));
}

/**
 * The session part of a next action: "Start in board" beside the command to copy, or – while the project's claim is live –
 * what holds it. `next.session` is what the board offers (`{ startable, claim }`); `slug` and `scope` are the project's or
 * series'. A start puts the claim's line in place of the button and opens the project's panel.
 */
export function sessionControl(next, scope, slug) {
  const offer = next && next.session;
  if (!offer || !slug) return null;
  if (offer.claim) return el('span', { class: 'session-claim', role: 'status', text: claimLine(offer.claim) });
  if (!offer.startable || !next.command) return null;
  const refused = el('span', { class: 'error', role: 'alert', hidden: true });
  const wrap = el('span', { class: 'session-start' });
  const button = el('button', { type: 'button', class: 'small primary agent-start', text: t('agentStartInBoard'), onclick: pending(function (click) {
    if (click && click.stopPropagation) click.stopPropagation();
    refused.hidden = true;
    return startSession(scope, slug, next.command).then(function (started) {
      wrap.innerHTML = '';
      wrap.appendChild(el('span', { class: 'session-claim', role: 'status', text: claimLine({ origin: 'board', since: started.since }) }));
      openAgentPanel();
      reloadAgentPanel();
    }, function (error) {
      refused.textContent = error.message;
      refused.hidden = false;
    });
  }) });
  wrap.appendChild(button);
  wrap.appendChild(refused);
  return wrap;
}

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

/** What a permission request runs, as one line: the tool and what it runs or touches. */
function permissionCall(entry) { return entry.text ? entry.tool + ' · ' + entry.text : entry.tool; }

/** A decision as the card and the conversation word it: "Allowed once 14:03", "Denied 14:03: use the cached still". */
function decidedText(entry) {
  const words = t('agentPermissionDecided')[entry.decision];
  return words ? words(clock(entry.decidedAt), entry.decision === 'always allow' ? entry.rule : entry.note) : '';
}

/** What a decided card holds: the call, then what the user decided and when. */
function decidedParts(entry) {
  return [
    el('p', { class: 'permission-call', text: permissionCall(entry) }),
    entry.detail ? el('pre', { class: 'permission-detail', text: entry.detail }) : null,
    el('p', { class: 'answered-with', role: 'status', text: decidedText(entry) }),
  ];
}

/** The reading of a request the user decided, as a card (it stays on the panel for the rest of the turn, see `decidedPermissions`). */
function decidedCard(entry) {
  return el('section', { class: 'permission-card decided', 'data-request': entry.request }, decidedParts(entry));
}

/**
 * The card of a permission request that waits (ST-172): "The agent wants to run:" with the tool and its input in full, a note field
 * for a denial, and "Allow once", "Always allow" – only when Claude Code suggests a rule, labelled with it – and "Deny". A decision turns
 * the card into its reading; a refusal says why and – for a request that no longer waits – draws the panel again.
 */
export function permissionCard(entry, scope, slug) {
  const refused = el('p', { class: 'error', role: 'alert', hidden: true });
  const note = el('textarea', { rows: '1', maxlength: String(NOTE_MAX), placeholder: t('agentDenyNote'), 'aria-label': t('agentDenyNote'), name: 'permission-note', 'data-note-for': entry.request, 'data-live-safe': '' });
  note.value = notes.get(entry.request) || '';
  note.addEventListener('input', function () { if (note.value) notes.set(entry.request, note.value); else notes.delete(entry.request); });
  let card = null;
  const decide = function (decision) {
    return pending(function () {
      refused.hidden = true;
      const text = note.value.trim();
      if (decision === 'deny' && text.length > NOTE_MAX) {
        refused.textContent = t('agentPermissionRefused')['too-long'];
        refused.hidden = false;
        return;
      }
      return decidePermission(scope, slug, entry.request, decision, decision === 'deny' ? text : '').then(function (decided) {
        notes.delete(entry.request);
        card.className = 'permission-card decided';
        card.innerHTML = '';
        decidedParts(Object.assign({}, entry, { decision: decided.decision, decidedAt: decided.decidedAt, note: decided.note })).forEach(function (part) { card.appendChild(part); });
        return Promise.all([loadAgentSummary().then(function () { agentChanged(); }), refreshConversation(lastPanel && lastPanel.container, lastPanel && lastPanel.active)]);
      }, function (error) {
        refused.textContent = error.message;
        refused.hidden = false;
        if (error.reason === 'not-waiting') return reloadAgentPanel();
      });
    });
  };
  const actions = [el('button', { type: 'button', class: 'small primary agent-allow', 'data-allow': 'once', text: t('agentAllowOnce'), onclick: decide('allow once') })];
  if (entry.rule) actions.push(el('button', { type: 'button', class: 'small agent-allow-always', 'data-allow': 'always', title: entry.rule, text: t('agentAlwaysAllow') + ' · ' + entry.rule, onclick: decide('always allow') }));
  actions.push(el('button', { type: 'button', class: 'small agent-deny', 'data-deny': '', text: t('agentDeny'), onclick: decide('deny') }));
  card = el('section', { class: 'permission-card', 'data-request': entry.request }, [
    el('h4', { text: t('agentPermissionWants') }),
    el('p', { class: 'permission-call', text: permissionCall(entry) }),
    entry.detail ? el('pre', { class: 'permission-detail', text: entry.detail }) : null,
    note,
    el('div', { class: 'question-actions' }, actions),
    refused,
  ]);
  return card;
}

/** The permission requests that wait in a panel, oldest first. */
function waitingPermissions(panel) { return (panel.session && panel.session.state !== 'ended' && panel.session.waiting) || []; }

/**
 * The requests the user decided during the turn that runs: the card reads the decision and its time for the rest of the turn, also
 * when the panel is drawn again. A turn ends with its cost line or the user's stop; an idle or ended session has none.
 */
function decidedPermissions(panel) {
  const view = panel.session;
  if (!view || view.state !== 'running') return [];
  let from = 0;
  view.conversation.forEach(function (entry, at) { if (entry.kind === 'cost' || entry.stopped) from = at + 1; });
  return view.conversation.slice(from).filter(function (entry) { return entry.kind === 'permission' && entry.decision; });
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

/** The panel last shown: where, and for which view. */
let lastPanel = null;
/** Read the shown panel again (after a start); nothing when no panel is shown. */
export function reloadAgentPanel() {
  return lastPanel ? showAgentPanel(lastPanel.container, lastPanel.active, true) : Promise.resolve();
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
  // A message being written keeps the focus across the redraw.
  const focused = typeof document !== 'undefined' ? document.activeElement : null;
  const inContainer = Boolean(focused && focused.hasAttribute && container.contains && container.contains(focused));
  const refocus = inContainer && focused.hasAttribute('data-message-input');
  // A note being written to a denial keeps its focus too (it is the request's own field).
  const refocusNote = inContainer && focused.hasAttribute('data-note-for') ? focused.getAttribute('data-note-for') : null;
  const caret = refocus || refocusNote ? { start: focused.selectionStart, end: focused.selectionEnd } : null;
  container.innerHTML = '';
  container.hidden = false;
  container.setAttribute('data-questions', questionsSignature(panel));
  container.setAttribute('data-requests', requestsSignature(panel));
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
    if (!cards.length) { shown.remove(); if (!permissions.length) content.appendChild(empty()); }
    setExpanded(toggle.getAttribute('aria-expanded') === 'true');
  };
  const cards = panel.questions.map(function (question) { return questionCard(question, panel.scope, panel.slug, now, gone, keptSurface(kept, question)); });
  const waiting = waitingPermissions(panel).map(function (entry) { return permissionCard(entry, panel.scope, panel.slug); });
  const permissions = waiting.concat(decidedPermissions(panel).map(decidedCard));
  const requests = el('div', { class: 'agent-permissions' }, permissions);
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
    requests,
    cards.length ? shown : permissions.length ? null : empty(),
    more,
  ]);
  container.appendChild(content);
  const session = sessionPart(panel);
  container.appendChild(session);
  const setExpanded = function (open) {
    container.className = 'agent-panel' + (open ? '' : ' collapsed');
    content.hidden = !open;
    session.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('title', open ? t('agentHide') : t('agentShowPanel'));
    toggle.textContent = open ? t('agentPanel') + ' ›' : '‹ ' + t('agentPanel') + (cards.length + waiting.length ? ' · ' + (cards.length + waiting.length) : '');
  };
  toggle.addEventListener('click', function () {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setPanelOpen(open);
    setExpanded(open);
  });
  setExpanded(panelOpen());
  expandDrawn = setExpanded;
  // The newest entry is in view, and the message being written has the focus it had.
  const box = session.querySelector('[data-conversation]');
  if (box) box.scrollTop = box.scrollHeight;
  const input = refocus
    ? session.querySelector('[data-message-input]')
    : refocusNote ? Array.from(requests.querySelectorAll('[data-note-for]')).find(function (node) { return node.getAttribute('data-note-for') === refocusNote; }) : null;
  if (input && input.focus) {
    input.focus();
    if (input.setSelectionRange) {
      // Where the caret and the selection were, as far as the text still reaches.
      const end = input.value.length;
      input.setSelectionRange(Math.min(typeof caret.start === 'number' ? caret.start : end, end), Math.min(typeof caret.end === 'number' ? caret.end : end, end));
    }
  }
}

/** One line of the conversation: the user's message, the agent's text, a tool call, a turn's cost, or what Claude Code or the board said. */
function conversationEntry(entry) {
  if (entry.kind === 'tool') return el('li', { class: 'entry tool' }, [el('span', { class: 'text', text: entry.text ? entry.tool + ' · ' + entry.text : entry.tool })]);
  if (entry.kind === 'question') return el('li', { class: 'entry question' }, [el('span', { class: 'text', text: t('agentQuestionAsked')(entry.text) })]);
  if (entry.kind === 'cost') {
    const words = entry.subscription ? t('agentCostSubscription') : typeof entry.usd === 'number' ? t('agentCostEstimate')(entry.usd) : entry.text;
    return el('li', { class: 'entry cost' }, [el('span', { class: 'text', text: words })]);
  }
  if (entry.kind === 'permission') {
    // At its place in the conversation: the call, then what became of it. The buttons are on the card under "Waiting for you".
    const fate = entry.waiting ? '' : entry.decision ? decidedText(entry) : t('agentPermissionRefused')['not-waiting'];
    return el('li', { class: 'entry permission' + (entry.waiting ? ' waiting' : ''), 'data-request': entry.request }, [
      el('span', { class: 'text', text: t('agentPermissionWants') + ' ' + permissionCall(entry) }),
      fate ? el('span', { class: 'hint', text: ' · ' + fate }) : null,
      entry.detail ? el('pre', { class: 'permission-detail', text: entry.detail }) : null,
    ]);
  }
  if (entry.stopped) return el('li', { class: 'entry notice stopped' }, [el('span', { class: 'text', text: t('agentStopped') })]);
  if (entry.resumed) return el('li', { class: 'entry notice resumed' }, [el('span', { class: 'text', text: t('agentResumedAt')(clock(entry.at)) })]);
  // A message the board sent – an answer nobody waited for (ST-175) – is the board's, not the user's.
  const label = entry.kind === 'user' ? (entry.board ? t('agentFromBoard') : t('agentYou')) + ': ' : '';
  return el('li', { class: 'entry ' + entry.kind + (entry.board ? ' board' : '') }, [
    el('span', { class: 'text', text: label + entry.text }),
    entry.queued ? el('span', { class: 'queued', text: ' ' + t('agentQueued') }) : null,
    entry.hint ? el('span', { class: 'hint', text: ' ' + entry.hint }) : null
  ]);
}

/**
 * The conversation with the board questions at their place (RM-AgentConversation): each question the agent asked during this
 * session – open or answered, `asked` as the board lists them – is one line before the first entry that came after its
 * `askedAt`. A question older than the entries the panel shows is left out.
 */
function withQuestions(view, asked) {
  const first = view.earlier > 0 && view.conversation.length ? Date.parse(view.conversation[0].at) : -Infinity;
  const since = Date.parse(view.since);
  // A session that ended keeps the questions of its own time only: a terminal session may ask more afterwards.
  const until = view.endedAt ? Date.parse(view.endedAt) : Infinity;
  const lines = (asked || []).filter(function (question) {
    const at = Date.parse(question.askedAt);
    return at >= since && at >= first && at <= until;
  }).map(function (question) { return { kind: 'question', text: question.title, at: question.askedAt }; });
  const merged = [];
  let next = 0;
  view.conversation.forEach(function (entry) {
    while (next < lines.length && Date.parse(lines[next].at) < Date.parse(entry.at)) merged.push(lines[next++]);
    merged.push(entry);
  });
  return merged.concat(lines.slice(next));
}

/** What the conversation box holds: "Show earlier", the entries – or, while there are none, what to do next. */
function conversationParts(view, asked) {
  const entries = withQuestions(view, asked);
  const parts = [];
  if (view.earlier > 0 && entriesAsked < CONVERSATION_KEPT) {
    parts.push(el('button', { type: 'button', class: 'small agent-earlier', text: t('agentShowEarlier')(view.earlier), onclick: function () {
      entriesAsked = Math.min(CONVERSATION_KEPT, entriesAsked + CONVERSATION_SHOWN);
      reloadAgentPanel();
    } }));
  }
  if (entries.length) parts.push(el('ol', { class: 'conversation' }, entries.map(conversationEntry)));
  else if (view.state !== 'ended') parts.push(el('p', { class: 'empty', text: t('agentConversationEmpty') }));
  return parts;
}

/** Why a session ended, in the board's language: the reason, then the last error line Claude Code gave. */
function endReasonLine(view) {
  const words = t('agentEndReasons');
  let text = view.endText;
  if (view.endReason === 'Claude Code exited') {
    text = view.endLogin ? words.login : typeof view.endCode === 'number' ? words.exitedCode(view.endCode) : view.endSignal ? words.exitedSignal(view.endSignal) : words.exited;
  } else if (view.endReason === 'user' || view.endReason === 'idle 60 min' || view.endReason === 'board stopped') {
    text = words[view.endReason];
  }
  return text || '';
}

/** The note of an ended session: when and why it ended, and the session's total cost estimate. */
function endedNote(view) {
  const parts = [t('agentEndedAt')(clock(view.endedAt || view.since)), endReasonLine(view)];
  if (view.endDetail) parts.push(view.endDetail);
  if (view.subscription) parts.push(t('agentEndedSubscription'));
  else if (typeof view.totalUsd === 'number') parts.push(t('agentEndedCost')(view.totalUsd));
  return el('p', { class: 'session-ended', role: 'status', 'data-session-ended': '', text: parts.filter(Boolean).join(' · ') });
}

/** The state line of a hosted session: "Working · started 14:02". */
function stateLine(view) {
  return t('agentStates')[view.state] + ' · ' + (view.resumedAt ? t('agentResumedSince')(clock(view.resumedAt)) : t('agentStartedAt')(clock(view.since)));
}

/** Whether the conversation box is scrolled to its end (or cannot scroll), so a new entry should stay in view. */
function atEnd(box) { return !(box.scrollHeight > 0) || box.scrollTop + box.clientHeight >= box.scrollHeight - 24; }

/** The message input and its send: Enter sends, Shift+Enter is a new line. A refusal keeps the text in the input. */
function messageForm(panel) {
  const key = panel.scope + '/' + panel.slug;
  const input = el('textarea', { rows: '2', placeholder: t('agentMessagePlaceholder'), 'aria-label': t('agentMessage'), name: 'agent-message', 'data-message-input': '', 'data-live-safe': '' });
  input.value = drafts.get(key) || '';
  const refused = el('p', { class: 'error', role: 'alert', hidden: true });
  // Stop is there while a turn runs; the page shows and hides it with the session's state, in place (`updateConversation`).
  const stop = el('button', { type: 'button', class: 'small agent-stop', 'data-stop': '', text: t('agentStop'), hidden: !panel.session || panel.session.state !== 'running' });
  stop.addEventListener('click', pending(function () {
    refused.hidden = true;
    return stopTurn(panel.scope, panel.slug).then(function () {
      // The turn ended: the conversation says so, and a request that waited no longer counts in the Agent chip.
      return Promise.all([refreshConversation(lastPanel && lastPanel.container, lastPanel && lastPanel.active), loadAgentSummary().then(function () { agentChanged(); })]);
    }, function (error) {
      refused.textContent = error.message;
      refused.hidden = false;
    });
  }));
  // End session is always there while the session is live: during a running turn the board asks first (the server decides which).
  const endButton = el('button', { type: 'button', class: 'small agent-end', 'data-end': '', text: t('agentEnd') });
  const ended = function () { return Promise.all([reloadAgentPanel(), loadAgentSummary().then(function () { agentChanged(); })]); };
  const refuse = function (error) {
    refused.textContent = error.message;
    refused.hidden = false;
    // A session that is no longer there: the panel says so.
    if (error.reason === 'no-session') return reloadAgentPanel();
  };
  endButton.addEventListener('click', pending(function () {
    refused.hidden = true;
    return endSession(panel.scope, panel.slug, false).then(ended, function (error) {
      if (error.reason !== 'confirm') return refuse(error);
      if (!window.confirm(t('agentEndConfirm'))) return;
      return endSession(panel.scope, panel.slug, true).then(ended, refuse);
    });
  }));
  const form = el('form', { class: 'message-form' }, [
    input,
    el('div', { class: 'question-actions' }, [el('button', { type: 'submit', class: 'small primary agent-send', text: t('agentSend') }), stop, endButton]),
    refused,
  ]);
  const send = pending(function () {
    const raw = input.value;
    const text = raw.trim();
    refused.hidden = true;
    if (!text) return;
    // A text far over the limit would be refused by the board's request limit in other words: say the rule's words.
    if (text.length > MESSAGE_MAX) {
      refused.textContent = t('agentMessageRefused')['too-long'];
      refused.hidden = false;
      return;
    }
    return sendMessage(panel.scope, panel.slug, text).then(function () {
      // Whatever the user went on writing meanwhile stays.
      if (input.value === raw) { input.value = ''; drafts.delete(key); }
      return refreshConversation(lastPanel && lastPanel.container, lastPanel && lastPanel.active);
    }, function (error) {
      refused.textContent = error.message;
      refused.hidden = false;
    });
  });
  form.addEventListener('submit', send);
  input.addEventListener('input', function () { if (input.value) drafts.set(key, input.value); else drafts.delete(key); });
  input.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send({ currentTarget: form, preventDefault: function () {} });
  });
  return form;
}

/**
 * The panel's part "Session" (ST-168, ST-169): what holds the project's claim, the hosted session's state and its
 * conversation (the user's messages, the agent's text, one line per tool call, a turn's cost, and what Claude Code or the
 * board says, as they word it), the message input while the session is live, and – while a start is offered – the first
 * message input with "Start session".
 */
export function sessionPart(panel) {
  const view = panel.session;
  const offer = panel.offer || { startable: false, claim: null };
  const part = el('section', { class: 'agent-session' }, [el('h3', { text: t('agentSession') })]);
  // An earlier session is open: one click goes back to the project's last one, which may be running.
  if (sessionOpened) {
    part.appendChild(el('button', { type: 'button', class: 'small agent-current-session', 'data-current-session': '', text: t('agentCurrentSession'), onclick: function () {
      sessionOpened = null;
      reloadAgentPanel();
    } }));
  }
  if (view) {
    part.appendChild(el('p', { class: 'sub session-state', 'data-session-state': '', text: stateLine(view) }));
    if (view.state === 'ended') part.appendChild(endedNote(view));
    part.appendChild(el('div', { class: 'conversation-box', 'data-conversation': '' }, conversationParts(view, panel.asked)));
    if (view.state === 'ended' && view.session) part.appendChild(resumeControl(panel, view, offer));
  }
  if (offer.claim && !(view && view.state !== 'ended' && offer.claim.origin === 'board')) {
    part.appendChild(el('p', { class: 'session-claim', role: 'status', text: claimLine(offer.claim) }));
  }
  if (view && view.state !== 'ended') {
    part.appendChild(messageForm(panel));
  } else if (offer.startable) {
    const input = el('textarea', { rows: '3', maxlength: '20000', placeholder: t('agentFirstMessage'), 'aria-label': t('agentFirstMessage'), name: 'agent-first-message' });
    const refused = el('p', { class: 'error', role: 'alert', hidden: true });
    const form = el('form', { class: 'session-form' }, [
      input,
      el('div', { class: 'question-actions' }, [el('button', { type: 'submit', class: 'small primary agent-start', text: t('agentStart') })]),
      refused,
    ]);
    form.addEventListener('submit', pending(function () {
      refused.hidden = true;
      return startSession(panel.scope, panel.slug, input.value).then(function () { return reloadAgentPanel(); }, function (error) {
        refused.textContent = error.message;
        refused.hidden = false;
      });
    }));
    part.appendChild(form);
  } else if (!view && !offer.claim) {
    part.appendChild(el('p', { class: 'empty', text: t('agentNoSession') }));
  }
  const earlier = panel.earlierSessions || [];
  if (earlier.length) part.appendChild(earlierSessions(panel, earlier));
  return part;
}

/**
 * An ended session's way on (CMD-ResumeAgentSession): `claude --resume <id>` to copy continues it in a terminal – always, the terminal is a
 * full second way – and "Resume" continues it in the board, where the board can host a session. Resume is offered while the project is free
 * or held – the board then refuses with what holds it, and says so here; only a click resumes. A resumed session is the project's last one.
 */
function resumeControl(panel, view, offer) {
  const refused = el('p', { class: 'error', role: 'alert', hidden: true });
  const command = 'claude --resume ' + view.session;
  const hosted = summary && summary.hosted;
  const canHost = offer.startable || Boolean(offer.claim && (!hosted || hosted.available));
  const button = !canHost ? null : el('button', { type: 'button', class: 'small primary agent-resume', 'data-resume': view.session, text: t('agentResume'), onclick: pending(function () {
    refused.hidden = true;
    return resumeSession(panel.scope, panel.slug, view.session).then(function () {
      return reloadAgentPanel();
    }, function (error) {
      refused.textContent = error.message;
      refused.hidden = false;
    });
  }) });
  return el('div', { class: 'session-resume' }, [
    button ? el('div', { class: 'question-actions' }, [button]) : null,
    el('p', { class: 'sub' }, [el('span', { text: t('agentResumeTerminal') + ' ' }), el('code', { class: 'resume-command', text: command }), copyButton(command, { copy: t('copy'), copied: t('copied') })]),
    refused,
  ]);
}

/** Why an ended session of the project's history ended, in the board's language. */
export function sessionEndReason(entry) {
  const words = t('agentEndReasons');
  if (entry.endReason === 'Claude Code exited') return entry.endLogin ? words.login : typeof entry.endCode === 'number' ? words.exitedCode(entry.endCode) : entry.endSignal ? words.exitedSignal(entry.endSignal) : words.exited;
  return words[entry.endReason] || entry.endText || '';
}

/** "Earlier sessions": the project's last hosted sessions with when and why they ended; each opens its conversation. */
function earlierSessions(panel, sessions) {
  const reasonOf = sessionEndReason;
  const rows = sessions.map(function (entry) {
    const open = el('button', { type: 'button', class: 'small agent-open-session', 'data-open-session': entry.session, text: t('agentOpenSession'), onclick: function () {
      sessionOpened = entry.session;
      reloadAgentPanel();
    } });
    return el('li', { 'data-session': entry.session }, [
      el('span', { class: 'text', text: t('agentEarlierEnded')(clock(entry.endedAt), reasonOf(entry)) + (entry.firstMessage ? ' · ' + entry.firstMessage : '') }),
      open,
    ]);
  });
  return el('div', { class: 'agent-earlier-sessions' }, [el('h4', { text: t('agentEarlierSessions') }), el('ul', {}, rows)]);
}

/** What identifies the questions a panel shows: when it is the same, a conversation update need not draw the panel again. */
function questionsSignature(panel) {
  return panel.questions.map(function (question) { return question.key + '@' + (question.askedAt || question.unreadable || ''); }).join('|');
}

/** What identifies the permission requests a panel shows as cards. */
function requestsSignature(panel) {
  return waitingPermissions(panel).map(function (entry) { return entry.request; }).join('|') + '/' + decidedPermissions(panel).map(function (entry) { return entry.request; }).join('|');
}

/**
 * Draw a changed conversation into the panel on screen without drawing the panel again, so the message input – its text, its
 * focus, a word being composed – and the questions the user is answering stay as they are. Only for a panel that already
 * shows this live session with its message input and the same questions; false when the panel has to be drawn again.
 */
function updateConversation(container, panel) {
  const box = container.querySelector('[data-conversation]');
  const state = container.querySelector('[data-session-state]');
  const view = panel.session;
  if (!box || !state || !container.querySelector('[data-message-input]') || !view || view.state === 'ended') return false;
  if (container.getAttribute('data-questions') !== questionsSignature(panel) || container.getAttribute('data-requests') !== requestsSignature(panel)) return false;
  const stick = atEnd(box);
  state.textContent = stateLine(view);
  const stop = container.querySelector('[data-stop]');
  if (stop) stop.hidden = view.state !== 'running';
  box.innerHTML = '';
  conversationParts(view, panel.asked).forEach(function (child) { box.appendChild(child); });
  if (stick) box.scrollTop = box.scrollHeight;
  return true;
}

/** The address of a panel's data; `entries` asks for more than the newest 200 conversation entries. */
function panelUrl(owner) {
  const query = [];
  if (entriesAsked > CONVERSATION_SHOWN) query.push('entries=' + entriesAsked);
  if (sessionOpened) query.push('session=' + encodeURIComponent(sessionOpened));
  return '/api/agent/' + owner.scope + '/' + encodeURIComponent(owner.slug) + (query.length ? '?' + query.join('&') : '');
}

/** Read the conversation of the panel on screen again and draw it in place; nothing when the panel cannot take it in place. */
export function refreshConversation(container, active) {
  const owner = container ? agentOwner(active) : null;
  if (!owner) return Promise.resolve();
  const key = owner.scope + '/' + owner.slug;
  if (container.getAttribute('data-owner') !== key) return Promise.resolve();
  return api(panelUrl(owner)).then(function (panel) {
    if (container.getAttribute('data-owner') !== key || updateConversation(container, panel)) return;
    // A permission request came or went and the questions are the same: its card is what the user must see, so the panel is drawn
    // again – the message being written, the notes and what was typed into the questions are kept.
    if (panel.session && panel.session.state !== 'ended' && container.getAttribute('data-questions') === questionsSignature(panel) && container.querySelector('[data-conversation]')) renderAgentPanel(container, panel, Date.now(), keptInputs);
  }, function () {});
}

/**
 * Show the panel of the route's project or series in `container`, or hide it on any other view. `reload` false keeps
 * a panel that already shows that project (a tab change, a shot's modal); true reads it again (first load, Refresh).
 */
export function showAgentPanel(container, active, reload) {
  lastPanel = { container: container, active: active };
  const owner = agentOwner(active);
  if (!owner) {
    container.innerHTML = '';
    container.hidden = true;
    container.removeAttribute('data-owner');
    expandDrawn = null;
    keptInputs = new Map();
    entriesAsked = CONVERSATION_SHOWN;
    sessionOpened = null;
    return Promise.resolve();
  }
  const key = owner.scope + '/' + owner.slug;
  if (!reload && container.getAttribute('data-owner') === key) return Promise.resolve();
  if (container.getAttribute('data-owner') !== key) { keptInputs = new Map(); entriesAsked = CONVERSATION_SHOWN; sessionOpened = null; }
  container.setAttribute('data-owner', key);
  return api(panelUrl(owner)).then(function (panel) {
    if (container.getAttribute('data-owner') !== key) return;
    if (updateConversation(container, panel)) return;
    renderAgentPanel(container, panel, Date.now(), keptInputs);
  }, function (error) {
    if (container.getAttribute('data-owner') !== key) return;
    container.innerHTML = '';
    container.hidden = false;
    container.appendChild(el('p', { class: 'error', text: t('failed') + ': ' + error.message }));
  });
}
