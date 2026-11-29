// The contact sheet tab of a project page (RM-ContactSheet): one card per shot of the resolved storyboard, in playing
// order, with its keyframe once assets/keyframes/<shot>.png exists, else its still from review/stills/ (ST-082, marked
// "Still"), else a placeholder with the shot's source. The server builds it on every request, so the user's refresh
// shows a keyframe or still filed after the page loaded. "Render stills" streams its progress; nothing here polls.
import { addStrings, api, el, pending, postLines, projectFile, setLang, showError, t, viewTabs } from './lib.js';

addStrings({
  de: {
    sheetNone: 'Noch kein Storyboard.', sheetInvalid: 'Das Storyboard ist nicht gültig:', sheetUnchecked: 'Das Storyboard lässt sich nicht prüfen, weil das Projekt nicht gültig ist:', sheetEmpty: 'Das Storyboard hat keine Shots.',
    sheetShots: function (n) { return n + ' Shots'; }, sheetNoKeyframe: 'noch kein Keyframe',
    sources: { motion: 'Motion', 'ai-clip': 'AI-Clip', footage: 'Footage', mixed: 'Gemischt' },
    purposes: { keyframe: 'Keyframe', clip: 'Clip', lipsync: 'Lip-Sync' }, sheetNoModel: 'kein Modell konfiguriert', sheetOverride: 'Shot-Override',
    sheetStill: 'Still', sheetStillFailed: 'Still fehlgeschlagen:', sheetRenderStills: 'Stills rendern',
    stillStatus: { rendered: 'gerendert', current: 'aktuell', failed: 'fehlgeschlagen' },
    sheetStillsDone: function (d) { return d.rendered + ' gerendert, ' + d.current + ' aktuell, ' + d.failed + ' fehlgeschlagen. Aktualisieren, um die Stills zu sehen.'; }
  },
  en: {
    sheetNone: 'No storyboard yet.', sheetInvalid: 'The storyboard is not valid:', sheetUnchecked: 'The storyboard cannot be checked because the project is not valid:', sheetEmpty: 'The storyboard has no shots.',
    sheetShots: function (n) { return n + ' shots'; }, sheetNoKeyframe: 'no keyframe yet',
    sources: { motion: 'Motion', 'ai-clip': 'AI clip', footage: 'Footage', mixed: 'Mixed' },
    purposes: { keyframe: 'Keyframe', clip: 'Clip', lipsync: 'Lip-sync' }, sheetNoModel: 'no model configured', sheetOverride: 'Shot override',
    sheetStill: 'Still', sheetStillFailed: 'Still failed:', sheetRenderStills: 'Render stills',
    stillStatus: { rendered: 'rendered', current: 'current', failed: 'failed' },
    sheetStillsDone: function (d) { return d.rendered + ' rendered, ' + d.current + ' current, ' + d.failed + ' failed. Refresh to see the stills.'; }
  }
});

/** Seconds as m:ss.s. */
export function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = (seconds - minutes * 60).toFixed(1);
  return minutes + ':' + (rest.length < 4 ? '0' : '') + rest;
}

function sourceLabel(source) { return t('sources')[source] || source; }

const PURPOSES = ['keyframe', 'clip', 'lipsync'];

/** The card's models (ADR 0060): one line per purpose, "Clip: <model> · <provider>", a shot's own value with its chip. */
function modelLines(models) {
  if (!models) return null;
  const lines = PURPOSES.filter(function (purpose) { return models[purpose]; }).map(function (purpose) {
    const m = models[purpose];
    return el('div', { class: 'sheet-model', 'data-purpose': purpose }, [
      el('span', { text: t('purposes')[purpose] + ': ' + (m.model || t('sheetNoModel')) + ' · ' + m.provider }),
      m.override ? el('span', { class: 'chip override', text: t('sheetOverride') }) : null
    ]);
  });
  return lines.length ? el('div', { class: 'sheet-models' }, lines) : null;
}

/** A picture that opens full size on a click. */
function frame(file, alt) {
  return el('a', { class: 'sheet-frame', href: file, target: '_blank', rel: 'noopener' }, [el('img', { src: file, loading: 'lazy', alt: alt })]);
}

const fileOf = function (slug, picture) { return picture && projectFile(slug, picture.path) + '?v=' + encodeURIComponent(picture.modified); };

/**
 * One shot's card: the keyframe, else the still (with its "Still" chip), opening full size, else a placeholder with the
 * source; then the shot's facts and the error of a failed still.
 */
export function shotCard(slug, card) {
  const keyframe = fileOf(slug, card.keyframe);
  const still = !keyframe && fileOf(slug, card.still);
  return el('figure', { class: 'sheet-card', 'data-shot': card.id }, [
    keyframe ? frame(keyframe, card.id)
      : still ? el('div', { class: 'sheet-still' }, [frame(still, card.id), el('span', { class: 'chip still', text: t('sheetStill') })])
        : el('div', { class: 'sheet-frame placeholder' }, [el('b', { text: sourceLabel(card.source) }), el('span', { text: t('sheetNoKeyframe') })]),
    el('figcaption', {}, [
      el('div', { class: 'sheet-head' }, [el('b', { text: card.id }), el('span', { class: 'chip', text: sourceLabel(card.source) })]),
      el('div', { class: 'sub', text: card.section + ' · ' + clock(card.startSeconds) + '–' + clock(card.endSeconds) }),
      modelLines(card.models),
      el('p', { text: card.description }),
      card.text ? el('p', { class: 'sheet-text', text: '“' + card.text + '”' }) : null,
      card.stillError ? el('p', { class: 'error sheet-still-error', text: t('sheetStillFailed') + ' ' + card.stillError }) : null
    ])
  ]);
}

/** Render stills: post, then show each streamed shot in `log` until the stream ends. */
export function renderStills(slug, log) {
  log.innerHTML = '';
  const say = function (text, error) { log.appendChild(el('li', error ? { class: 'error', text: text } : { text: text })); };
  return postLines('/api/production/projects/' + encodeURIComponent(slug) + '/contact-sheet/stills', {}, function (message) {
    if (message.done) say(t('sheetStillsDone')(message.done));
    else if (message.shot) say(message.shot + ': ' + (t('stillStatus')[message.status] || message.status) + (message.error ? ' – ' + message.error : ''), message.status === 'failed');
    else if (message.error) say(message.error, true);
  });
}

/** What the tab shows for a contact sheet: no storyboard, the validation error, or the grid. */
export function sheetBody(slug, sheet) {
  if (sheet.status === 'none') return [el('p', { class: 'empty', text: t('sheetNone') })];
  if (sheet.status === 'invalid') {
    return [el('div', { class: 'card sheet-invalid' }, [
      el('p', { class: 'error', text: (sheet.scope === 'storyboard' ? t('sheetInvalid') : t('sheetUnchecked')) + ' ' + sheet.error }),
      sheet.details.length ? el('ul', {}, sheet.details.map(function (line) { return el('li', { class: 'error', text: line }); })) : null
    ])];
  }
  if (!sheet.cards.length) return [el('p', { class: 'empty', text: t('sheetEmpty') })];
  const log = el('ul', { class: 'sheet-log', 'aria-live': 'polite' });
  return [
    el('div', { class: 'sheet-bar' }, [
      el('p', { class: 'sub', text: t('sheetShots')(sheet.cards.length) + ' · ' + clock(sheet.durationSeconds) }),
      el('button', { class: 'sheet-stills', text: t('sheetRenderStills'), onclick: pending(function () { return renderStills(slug, log); }) })
    ]),
    log,
    el('div', { class: 'sheet' }, sheet.cards.map(function (card) { return shotCard(slug, card); }))
  ];
}

/** The contact sheet tab of a project: `#/p/<slug>/contact-sheet`. */
export function showContactSheet(slug) {
  setLang(null);
  const base = '/api/production/projects/' + encodeURIComponent(slug);
  return Promise.all([api(base), api(base + '/contact-sheet')]).then(function (both) {
    const p = both[0];
    const main = document.getElementById('main');
    main.innerHTML = '';
    main.appendChild(el('header', { class: 'project' }, [el('h2', { text: (p.artist ? p.artist + ' – ' : '') + p.title })]));
    main.appendChild(viewTabs(slug, 'contact-sheet', p.hasRelease));
    sheetBody(slug, both[1]).forEach(function (node) { main.appendChild(node); });
  }).catch(showError);
}
