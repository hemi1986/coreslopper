// The board navigation (ADR 0058): a bar across the top with fixed entries only – the work group and the library
// group, then + New as the one primary button, and Guide and Refresh set apart. It lists no project and no series;
// the project list (#/projects) does.
import { addStrings, el, go, t } from './lib.js';
import { gpuChip } from './gpu.js';
import { agentChip } from './agent.js';

addStrings({
  de: { board: 'Board', navWork: 'Arbeit', navLibrary: 'Bibliothek', navProduction: 'Produktion', navProjects: 'Projekte', navCalendar: 'Release-Kalender', navCharacters: 'Figuren', navSets: 'Sets', navSounds: 'Sounds', navNew: '+ Neu', navGuide: 'Anleitung', refresh: 'Aktualisieren', refreshKept: 'Ansicht behalten: ein Video läuft oder eine Eingabe ist nicht gespeichert.', livePaused: 'Live-Updates pausiert · verbindet neu …' },
  en: { board: 'Board', navWork: 'Work', navLibrary: 'Library', navProduction: 'Production', navProjects: 'Projects', navCalendar: 'Release calendar', navCharacters: 'Characters', navSets: 'Sets', navSounds: 'Sounds', navNew: '+ New', navGuide: 'Guide', refresh: 'Refresh', refreshKept: 'View kept: a video is playing or an input is not saved.', livePaused: 'Live updates paused · reconnecting…' },
});

/** The fixed entries, in order: [key, string, hash]. */
export const NAV_GROUPS = [
  { label: 'navWork', entries: [['overview', 'navProduction', '#/'], ['projects', 'navProjects', '#/projects'], ['calendar', 'navCalendar', '#/calendar']] },
  { label: 'navLibrary', entries: [['characters', 'navCharacters', '#/characters'], ['sets', 'navSets', '#/sets'], ['sounds', 'navSounds', '#/sounds']] },
];

/** The entry a route marks: a project's views and a series mark Projects. */
export function activeEntry(active) {
  const kind = String(active || 'overview').split(':')[0];
  if (kind === 'default-models') return 'overview';
  return kind === 'project-models' || kind === 'series-models' || kind === 'project' || kind === 'document' || kind === 'release' || kind === 'review' || kind === 'series' || kind === 'agent' || kind === 'series-agent' ? 'projects' : kind;
}

function entry(text, hash, selected, className) {
  return el('button', { class: className + (selected ? ' active' : ''), 'aria-current': selected ? 'page' : null, onclick: function () { go(hash); } }, [text]);
}

/**
 * Draw the bar into `container`: `active` is the route's view key, `kept` whether the last refresh kept the view,
 * `gpu` the vast GPU status the last load or Refresh read (its chip sits right of Refresh, G11), `agent` what waits for
 * the user in every project (the Agent chip beside it, shown only while anything waits; G11 amended), `liveLost`
 * whether the live channel is lost (the bar then says so, G12).
 */
export function renderNav(container, active, kept, onRefresh, gpu, agent, liveLost) {
  const current = activeEntry(active);
  container.innerHTML = '';
  container.appendChild(el('span', { class: 'brand', text: t('board') }));
  const groups = el('nav', { class: 'nav-groups', 'aria-label': t('board') }, NAV_GROUPS.map(function (group) {
    return el('div', { class: 'nav-group', role: 'group', 'aria-label': t(group.label) }, [el('span', { class: 'nav-label', text: t(group.label) })].concat(group.entries.map(function (item) {
      return entry(t(item[1]), item[2], current === item[0], 'nav-item');
    })));
  }));
  container.appendChild(groups);
  container.appendChild(el('div', { class: 'nav-tools' }, [
    entry(t('navNew'), '#/new', current === 'new', 'primary nav-new'),
    el('span', { class: 'nav-apart' }, [
      entry(t('navGuide'), '#/guide', current === 'guide', 'small nav-guide'),
      el('button', { class: 'small refresh', text: '↻ ' + t('refresh'), onclick: onRefresh }),
      agentChip(agent),
      gpuChip(gpu)
    ])
  ]));
  if (kept) container.appendChild(el('p', { class: 'refresh-kept', role: 'status', text: t('refreshKept') }));
  if (liveLost) container.appendChild(el('p', { class: 'live-paused', role: 'status', text: t('livePaused') }));
}

/** Whether a refresh keeps the view in `main`: a video or audio plays, or a field holds unsaved input (ADR 0049). */
export function viewBusy(main) {
  const playing = Array.prototype.some.call(main.querySelectorAll('video, audio'), function (media) { return !media.paused && !media.ended; });
  return playing || main.querySelector('[data-edited]') !== null;
}

/**
 * Whether a live update leaves the view in `main` alone (G12): what a refresh keeps (a playing medium, an edited field),
 * and also a medium paused mid-way, a dialog or an enlarged image over the page, and a field the user is in right now.
 */
export function liveBusy(main) {
  if (viewBusy(main)) return true;
  // A medium paused mid-way is a frame or a moment the user is studying; a redraw would start it again.
  if (Array.prototype.some.call(main.querySelectorAll('video, audio'), function (media) { return media.currentTime > 0 && !media.ended; })) return true;
  if (typeof document === 'undefined') return false;
  if (document.querySelector && document.querySelector('dialog[open], [aria-modal="true"]') !== null) return true;
  const focused = document.activeElement;
  // The agent panel's message input is no reason to wait: the conversation beside it is drawn in place (ST-169).
  if (focused && focused.hasAttribute && focused.hasAttribute('data-live-safe')) return false;
  return Boolean(focused && focused.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName) && main.contains && main.contains(focused));
}

/**
 * Mark a field the user typed in, so neither Refresh nor a live update redraws its view under their hands. A field marked
 * `data-live-safe` (the agent panel's message input, whose text the panel keeps across a redraw) is not marked.
 */
export function watchEdits(container) {
  container.addEventListener('input', function (event) {
    if (event.target && event.target.setAttribute && !(event.target.hasAttribute && event.target.hasAttribute('data-live-safe'))) event.target.setAttribute('data-edited', '');
  });
}
