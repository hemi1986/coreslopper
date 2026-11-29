// The contact sheet tab of a project page (RM-ContactSheet): one card per shot of the resolved storyboard, in playing
// order, with its keyframe once assets/keyframes/<shot>.png exists, else its still from review/stills/ (ST-082, marked
// "Still"), else a placeholder with the shot's source. The server builds it on every request, so the user's refresh
// shows a keyframe or still filed after the page loaded. "Render stills" streams its progress; nothing here polls.
// A click on a card opens the shot's modal (ST-083) at #/p/<slug>/contact-sheet/<shot>: the picture large, the
// shot's facts and models, the filed clip with every attempt of its queue item, and the prompts.
import { addStrings, api, copyButton, el, go, pending, postLines, projectFile, setLang, showError, t, viewTabs } from './lib.js';

addStrings({
  de: {
    sheetNone: 'Noch kein Storyboard.', sheetInvalid: 'Das Storyboard ist nicht gültig:', sheetUnchecked: 'Das Storyboard lässt sich nicht prüfen, weil das Projekt nicht gültig ist:', sheetEmpty: 'Das Storyboard hat keine Shots.',
    sheetShots: function (n) { return n + ' Shots'; }, sheetNoKeyframe: 'noch kein Keyframe',
    sources: { motion: 'Motion', 'ai-clip': 'AI-Clip', footage: 'Footage', mixed: 'Gemischt' },
    purposes: { keyframe: 'Keyframe', clip: 'Clip', lipsync: 'Lip-Sync' }, sheetNoModel: 'kein Modell konfiguriert', sheetOverride: 'Shot-Override',
    sheetStill: 'Still', sheetStillFailed: 'Still fehlgeschlagen:', sheetRenderStills: 'Stills rendern',
    stillStatus: { rendered: 'gerendert', current: 'aktuell', failed: 'fehlgeschlagen' },
    sheetStillsDone: function (d) { return d.rendered + ' gerendert, ' + d.current + ' aktuell, ' + d.failed + ' fehlgeschlagen. Aktualisieren, um die Stills zu sehen.'; },
    shotUnknown: 'Dieser Shot ist nicht im Storyboard', shotClose: 'Schließen', shotClip: 'Clip', shotNoClip: 'noch kein Clip abgelegt',
    shotAttempts: 'Versuche', shotNoAttempts: 'keine Versuche in der Queue', shotFiled: 'abgelegt', shotNotJudged: 'nicht bewertet',
    shotVerdicts: { pass: 'bestanden', fail: 'durchgefallen' }, shotNoModel: 'Modell unbekannt', shotNoFile: 'Datei fehlt',
    shotQueueError: 'Die Queue lässt sich nicht lesen:', shotPrompts: 'Prompts', shotNoPrompt: 'kein Prompt',
    shotPromptKinds: { keyframe: 'Keyframe', video: 'Video' }
  },
  en: {
    sheetNone: 'No storyboard yet.', sheetInvalid: 'The storyboard is not valid:', sheetUnchecked: 'The storyboard cannot be checked because the project is not valid:', sheetEmpty: 'The storyboard has no shots.',
    sheetShots: function (n) { return n + ' shots'; }, sheetNoKeyframe: 'no keyframe yet',
    sources: { motion: 'Motion', 'ai-clip': 'AI clip', footage: 'Footage', mixed: 'Mixed' },
    purposes: { keyframe: 'Keyframe', clip: 'Clip', lipsync: 'Lip-sync' }, sheetNoModel: 'no model configured', sheetOverride: 'Shot override',
    sheetStill: 'Still', sheetStillFailed: 'Still failed:', sheetRenderStills: 'Render stills',
    stillStatus: { rendered: 'rendered', current: 'current', failed: 'failed' },
    sheetStillsDone: function (d) { return d.rendered + ' rendered, ' + d.current + ' current, ' + d.failed + ' failed. Refresh to see the stills.'; },
    shotUnknown: 'This shot is not in the storyboard', shotClose: 'Close', shotClip: 'Clip', shotNoClip: 'no clip filed yet',
    shotAttempts: 'Attempts', shotNoAttempts: 'no attempts in the queue', shotFiled: 'filed', shotNotJudged: 'not judged',
    shotVerdicts: { pass: 'pass', fail: 'fail' }, shotNoModel: 'model unknown', shotNoFile: 'file missing',
    shotQueueError: 'The queue cannot be read:', shotPrompts: 'Prompts', shotNoPrompt: 'no prompt',
    shotPromptKinds: { keyframe: 'Keyframe', video: 'Video' }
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

/** The address of a project's contact sheet, and of a shot's modal over it (ST-083). */
export function sheetHash(slug) { return '#/p/' + slug + '/contact-sheet'; }
export function shotHash(slug, shot) { return sheetHash(slug) + '/' + encodeURIComponent(shot); }

/** A picture that opens the shot's modal on a click. */
function frame(href, file, alt) {
  return el('a', { class: 'sheet-frame', href: href }, [el('img', { src: file, loading: 'lazy', alt: alt })]);
}

const fileOf = function (slug, picture) { return picture && projectFile(slug, picture.path) + '?v=' + encodeURIComponent(picture.modified); };

/**
 * One shot's card: the keyframe, else the still (with its "Still" chip), else a placeholder with the source; then the
 * shot's facts and the error of a failed still. A click anywhere on it opens the shot's modal.
 */
export function shotCard(slug, card) {
  const keyframe = fileOf(slug, card.keyframe);
  const still = !keyframe && fileOf(slug, card.still);
  const href = shotHash(slug, card.id);
  return el('figure', { class: 'sheet-card', 'data-shot': card.id, onclick: function () { go(href); } }, [
    keyframe ? frame(href, keyframe, card.id)
      : still ? el('div', { class: 'sheet-still' }, [frame(href, still, card.id), el('span', { class: 'chip still', text: t('sheetStill') })])
        : el('a', { class: 'sheet-frame placeholder', href: href }, [el('b', { text: sourceLabel(card.source) }), el('span', { text: t('sheetNoKeyframe') })]),
    el('figcaption', {}, [
      el('div', { class: 'sheet-head' }, [el('a', { href: href }, [el('b', { text: card.id })]), el('span', { class: 'chip', text: sourceLabel(card.source) })]),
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

/** One attempt in the clip strip: its number, score and verdict, the provider and model, and the filed mark. */
function attemptButton(attempt, play) {
  const verdict = attempt.verdict ? t('shotVerdicts')[attempt.verdict] : t('shotNotJudged');
  const button = el('button', {
    class: 'shot-attempt' + (attempt.filed ? ' filed' : ''), 'data-attempt': String(attempt.n), disabled: attempt.file ? undefined : true,
    onclick: function () { play(attempt, button); }
  }, [
    el('b', { text: 'a' + attempt.n }),
    el('span', { class: 'shot-attempt-verdict' + (attempt.verdict ? ' ' + attempt.verdict : ''), text: (attempt.score !== undefined ? attempt.score + ' · ' : '') + verdict }),
    el('span', { class: 'sub', text: (attempt.provider || '–') + ' · ' + (attempt.model || t('shotNoModel')) }),
    attempt.filed ? el('span', { class: 'chip filed', text: t('shotFiled') }) : null,
    attempt.file ? null : el('span', { class: 'sub', text: t('shotNoFile') })
  ]);
  return button;
}

/** The clip part of the modal: a player with the filed clip, and the strip of attempts; a click plays that attempt. */
function clipPart(slug, clip) {
  const filed = fileOf(slug, clip.filed);
  const player = filed ? el('video', { class: 'shot-player', src: filed, controls: true, autoplay: true, muted: true, playsinline: true }) : null;
  const holder = el('div', { class: 'shot-player-box' }, [player || el('p', { class: 'empty', text: t('shotNoClip') })]);
  const play = function (attempt, button) {
    let video = holder.querySelector ? holder.querySelector('video') : null;
    if (!video) {
      holder.innerHTML = '';
      video = holder.appendChild(el('video', { class: 'shot-player', controls: true, autoplay: true, muted: true, playsinline: true }));
    }
    video.src = fileOf(slug, attempt.file);
    if (video.play) video.play().catch(function () {});
    Array.prototype.forEach.call(strip.children, function (other) { if (other.classList) other.classList.toggle('playing', other === button); });
  };
  const strip = el('div', { class: 'shot-attempts' }, clip.attempts.map(function (attempt) { return attemptButton(attempt, play); }));
  return el('section', { class: 'shot-clip' }, [
    el('h4', { text: t('shotClip') }),
    holder,
    el('h4', { text: t('shotAttempts') + ' (' + clip.attempts.length + ')' }),
    clip.queueError ? el('p', { class: 'error', text: t('shotQueueError') + ' ' + clip.queueError }) : null,
    clip.attempts.length ? strip : el('p', { class: 'empty', text: t('shotNoAttempts') })
  ]);
}

/** The prompts part: the keyframe and the video prompt as read-only text, each with a copy button, or "no prompt". */
function promptsPart(prompts) {
  return el('section', { class: 'shot-prompts' }, [el('h4', { text: t('shotPrompts') })].concat(['keyframe', 'video'].map(function (kind) {
    const text = prompts[kind];
    return el('div', { class: 'shot-prompt', 'data-prompt': kind }, [
      el('div', { class: 'shot-prompt-head' }, [el('b', { text: t('shotPromptKinds')[kind] }), text ? copyButton(text, { copy: t('copy'), copied: t('copied') }) : null]),
      text ? el('pre', { text: text }) : el('p', { class: 'empty', text: t('shotNoPrompt') })
    ]);
  })));
}

/** A shot's modal (ST-083) over the grid; closing it goes back to the contact sheet's address. */
export function shotModal(slug, detail) {
  const card = detail.card;
  const close = function () { go(sheetHash(slug)); };
  const picture = fileOf(slug, card.keyframe) || fileOf(slug, card.still);
  const overlay = el('div', {
    class: 'shot-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': card.id, tabindex: '-1', 'data-shot': card.id,
    onclick: function (event) { if (event.target === overlay) close(); },
    onkeydown: function (event) { if (event.key === 'Escape') close(); }
  }, [
    el('div', { class: 'shot-modal-box' }, [
      el('div', { class: 'shot-modal-head' }, [
        el('h3', { text: card.id }), el('span', { class: 'chip', text: sourceLabel(card.source) }),
        el('button', { class: 'small shot-close', text: t('shotClose'), onclick: close })
      ]),
      picture ? el('a', { class: 'shot-picture', href: picture, target: '_blank', rel: 'noopener' }, [el('img', { src: picture, alt: card.id })])
        : el('div', { class: 'shot-picture placeholder' }, [el('b', { text: sourceLabel(card.source) }), el('span', { text: t('sheetNoKeyframe') })]),
      card.keyframe || !card.still ? null : el('span', { class: 'chip still', text: t('sheetStill') }),
      el('div', { class: 'shot-facts' }, [
        el('div', { class: 'sub', text: card.section + ' · ' + clock(card.startSeconds) + '–' + clock(card.endSeconds) }),
        modelLines(card.models),
        el('p', { text: card.description }),
        card.text ? el('p', { class: 'sheet-text', text: '“' + card.text + '”' }) : null
      ]),
      detail.clip ? clipPart(slug, detail.clip) : null,
      promptsPart(detail.prompts)
    ])
  ]);
  return overlay;
}

/**
 * The contact sheet tab of a project: `#/p/<slug>/contact-sheet`, and with a shot, `#/p/<slug>/contact-sheet/<shot>`:
 * the grid with that shot's modal over it, or the grid with "This shot is not in the storyboard".
 */
export function showContactSheet(slug, shot) {
  setLang(null);
  const base = '/api/production/projects/' + encodeURIComponent(slug);
  const reads = [api(base), api(base + '/contact-sheet')];
  if (shot) reads.push(api(base + '/contact-sheet/' + encodeURIComponent(shot)));
  return Promise.all(reads).then(function (all) {
    const p = all[0];
    const detail = all[2];
    const main = document.getElementById('main');
    main.innerHTML = '';
    main.appendChild(el('header', { class: 'project' }, [el('h2', { text: (p.artist ? p.artist + ' – ' : '') + p.title })]));
    main.appendChild(viewTabs(slug, 'contact-sheet', p.hasRelease));
    if (detail && detail.status === 'unknown') main.appendChild(el('p', { class: 'error shot-unknown', text: t('shotUnknown') + ': ' + detail.shot }));
    sheetBody(slug, all[1]).forEach(function (node) { main.appendChild(node); });
    if (detail && detail.status === 'ok') {
      const modal = main.appendChild(shotModal(slug, detail));
      if (modal.focus) modal.focus();
    }
  }).catch(showError);
}
