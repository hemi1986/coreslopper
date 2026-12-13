// The Agent tab of a project or series (RM-AgentTab, ADR 0069, ST-176): the agent reports an agent put there with
// `agent-report`, each in the full width, newest first and drawn by the surface renderer; then the answered and dismissed
// board questions, newest first, the newest 20 and "Show older"; then the last hosted sessions that ended, when there are any.
// Routes: #/p/<slug>/agent and #/s/<slug>/agent. The tab is a view like the others: the live channel redraws it when the
// board announces a change of the project, and Refresh reads it again.
import { addStrings, api, el, local, setLang, showError, t, viewTabs } from './lib.js';
import { fileUrl, sessionEndReason } from './agent.js';
import { renderSurface } from './surface.js';

addStrings({
  de: {
    agentTabReports: 'Berichte', agentTabQuestions: 'Fragen', agentTabSessions: 'Sitzungen',
    agentTabNoReports: 'Noch keine Berichte. Ein Agent legt hier eine Zusammenfassung ab, wenn er eine hat.',
    agentTabShown: function (time) { return 'gezeigt ' + time; },
    agentTabCannotShow: 'Dieser Bericht kann nicht gezeigt werden: ',
    agentTabAnswered: function (time, answer) { return 'Beantwortet ' + time + ': ' + answer; },
    agentTabDismissed: function (time) { return 'Verworfen ' + time; },
    agentTabOlder: 'Ältere anzeigen',
    agentTabSessionEnded: function (time, reason) { return 'beendet ' + time + ' · ' + reason; },
  },
  en: {
    agentTabReports: 'Reports', agentTabQuestions: 'Questions', agentTabSessions: 'Sessions',
    agentTabNoReports: 'No reports yet. An agent puts a summary here when it has one.',
    agentTabShown: function (time) { return 'shown ' + time; },
    agentTabCannotShow: 'This report cannot be shown: ',
    agentTabAnswered: function (time, answer) { return 'Answered ' + time + ': ' + answer; },
    agentTabDismissed: function (time) { return 'Dismissed ' + time; },
    agentTabOlder: 'Show older',
    agentTabSessionEnded: function (time, reason) { return 'ended ' + time + ' · ' + reason; },
  },
});

/** How many past questions each "Show older" adds. */
export const PAST_QUESTIONS_STEP = 20;

/** The answer of a past question as one line: the action's name and what it carried. */
function answerText(answer) {
  const context = Object.keys(answer.context || {}).map(function (key) {
    const value = answer.context[key];
    return key + ': ' + (typeof value === 'string' ? value : JSON.stringify(value));
  });
  return context.length ? answer.action + ' (' + context.join(', ') + ')' : answer.action;
}

function reportCard(report, scope, slug) {
  if (report.unreadable !== undefined) {
    return el('section', { class: 'card report-card unreadable', 'data-key': report.key }, [el('p', { class: 'error', text: t('agentTabCannotShow') + report.unreadable })]);
  }
  return el('section', { class: 'card report-card', 'data-key': report.key }, [
    el('h4', { text: report.title }),
    el('p', { class: 'sub', text: t('agentTabShown')(local(report.shownAt)) }),
    renderSurface(report.surface, {
      file: fileUrl(scope, slug),
      shot: function (shot) { return scope === 'series' ? null : '#/p/' + slug + '/contact-sheet/' + encodeURIComponent(shot); },
      name: 'report-' + report.key,
    }),
  ]);
}

/**
 * Draw the tab's parts into `container` from the board's answer of /api/agent/(projects|series)/<slug>/tab: Reports, then
 * Questions when there are any, then Sessions when the host kept any. `options.older()` is called by "Show older", which is
 * offered while past questions are not shown.
 */
export function renderAgentTab(container, tab, now, options) {
  const parts = [];
  parts.push(el('section', { class: 'agent-tab-reports' }, [el('h3', { text: t('agentTabReports') })].concat(
    tab.reports.length ? tab.reports.map(function (report) { return reportCard(report, tab.scope, tab.slug); }) : [el('p', { class: 'empty', text: t('agentTabNoReports') })]
  )));
  if (tab.questionsTotal > 0) {
    const rows = tab.questions.map(function (question) {
      const status = question.status === 'answered' ? t('agentTabAnswered')(local(question.at), answerText(question.answer || { action: '' })) : t('agentTabDismissed')(local(question.at));
      return el('li', { 'data-key': question.key }, [el('b', { text: question.title }), el('span', { class: 'sub', text: ' · ' + status })]);
    });
    const more = tab.questions.length < tab.questionsTotal && options && options.older
      ? el('button', { type: 'button', class: 'small agent-tab-older', text: t('agentTabOlder'), onclick: options.older })
      : null;
    parts.push(el('section', { class: 'agent-tab-questions' }, [el('h3', { text: t('agentTabQuestions') }), el('ul', { class: 'activity' }, rows), more]));
  }
  if (tab.sessions && tab.sessions.length) {
    const rows = tab.sessions.map(function (entry) {
      return el('li', { 'data-session': entry.session }, [el('span', { text: t('agentTabSessionEnded')(local(entry.endedAt), sessionEndReason(entry)) + (entry.firstMessage ? ' · ' + entry.firstMessage : '') })]);
    });
    parts.push(el('section', { class: 'agent-tab-sessions' }, [el('h3', { text: t('agentTabSessions') }), el('ul', { class: 'activity' }, rows)]));
  }
  parts.forEach(function (part) { container.appendChild(part); });
}

/** How many past questions the tab on screen asked for, per project or series. */
const asked = new Map();

function tabUrl(scope, slug, questions) {
  return '/api/agent/' + (scope === 'series' ? 'series' : 'projects') + '/' + encodeURIComponent(slug) + '/tab?questions=' + questions;
}

/** Show the Agent tab of a project (`scope` 'project') or series ('series'). */
export function showAgentTab(scope, slug) {
  setLang(null);
  const key = scope + '/' + slug;
  const production = scope === 'series' ? '/api/production/series/' : '/api/production/projects/';
  const count = asked.get(key) || PAST_QUESTIONS_STEP;
  return Promise.all([api(production + encodeURIComponent(slug)), api(tabUrl(scope, slug, count))]).then(function (both) {
    const detail = both[0];
    const main = document.getElementById('main');
    main.innerHTML = '';
    const title = scope === 'series' ? detail.title : (detail.artist ? detail.artist + ' – ' : '') + detail.title;
    main.appendChild(el('header', { class: 'project' }, [el('h2', { text: title })]));
    main.appendChild(viewTabs(slug, 'agent', Boolean(detail.hasRelease), scope === 'series'));
    renderAgentTab(main, both[1], Date.now(), {
      older: function () {
        asked.set(key, count + PAST_QUESTIONS_STEP);
        return showAgentTab(scope, slug);
      },
    });
    return both[1];
  }).catch(showError);
}
