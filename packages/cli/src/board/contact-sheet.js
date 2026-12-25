// The contact sheet tab of a project page (RM-ContactSheet): one card per shot of the resolved storyboard, in playing
// order, with its keyframe once assets/keyframes/<shot>.png exists, else its still from review/stills/ (ST-082, marked
// "Still"), else a placeholder with the shot's source. The server builds it on every request, so the user's refresh
// shows a keyframe or still filed after the page loaded. "Render stills" streams its progress; nothing here polls.
// A click on a card opens the shot's modal (ST-083) at #/p/<slug>/contact-sheet/<shot>: the picture large, the
// shot's facts and models, the filed clip with every attempt of its queue item, and the prompts. "Send to agent"
// sends every draft shot note as one review round (ST-085); the tab lists those rounds with their replies.
import { addStrings, api, copyButton, el, go, local, pending, planViewerLink, post, postLines, projectFile, setLang, showError, t, thumb, viewTabs } from './lib.js';
import { groupModels, groupProviders, modelOptions, pickOf, presetLabel, valueOf } from './models.js';

addStrings({
  de: {
    sheetNone: 'Noch kein Storyboard.', sheetInvalid: 'Das Storyboard ist nicht gültig:', sheetUnchecked: 'Das Storyboard lässt sich nicht prüfen, weil das Projekt nicht gültig ist:', sheetEmpty: 'Das Storyboard hat keine Shots.',
    sheetShots: function (n) { return n + ' Shots'; }, sheetNoKeyframe: 'noch kein Keyframe',
    sources: { motion: 'Motion', 'ai-clip': 'AI-Clip', footage: 'Footage', mixed: 'Gemischt', world: 'World' },
    purposes: { image: 'Keyframe', video: 'Clip', lipsync: 'Lip-Sync' }, sheetNoModel: 'kein Modell konfiguriert', sheetOverride: 'Shot-Override', sheetPlanned: 'geplant',
    sheetStill: 'Still', sheetShortOpener: 'Short-Opener', sheetCameraShot: 'Kamera-Shot', sheetHard: 'schwer', sheetStillFailed: 'Still fehlgeschlagen:', sheetRenderStills: 'Stills rendern',
    sheetBlockout: 'Blockout', sheetBlockoutNotRendered: 'Blockout noch nicht gerendert', sheetBlockoutChanged: 'Blockout seit dem Rendern geändert',
    sheetBlockoutControl: function (type) { return 'Steuerungsvideo (' + type + ')'; }, sheetBlockoutPreview: 'Vorschau',
    sheetGuides: 'Guide-Frames', sheetGuideMissing: function (n) { return 'Guide-Frame ' + n + ' noch nicht erzeugt'; },
    worldStates: { 'not-rendered': 'nicht gerendert', changed: 'geändert', draft: 'Entwurf' }, shotWorld: 'World Render', shotWorldNote: 'Regienotiz', sheetWorldPlan: '3D-Welt · Plan',
    stillStatus: { rendered: 'gerendert', current: 'aktuell', failed: 'fehlgeschlagen' },
    sheetStillsDone: function (d) { return d.rendered + ' gerendert, ' + d.current + ' aktuell, ' + d.failed + ' fehlgeschlagen. Aktualisieren, um die Stills zu sehen.'; },
    shotUnknown: 'Dieser Shot ist nicht im Storyboard', shotClose: 'Schließen', shotClip: 'Clip', shotNoClip: 'noch kein Clip abgelegt',
    shotAttempts: 'Versuche', shotNoAttempts: 'keine Versuche in der Queue', shotFiled: 'abgelegt', shotNotJudged: 'nicht bewertet',
    shotVerdicts: { pass: 'bestanden', fail: 'durchgefallen' }, shotNoModel: 'Modell unbekannt', shotNoFile: 'Datei fehlt',
    shotQueueError: 'Die Queue lässt sich nicht lesen:', shotPrompts: 'Prompts', shotNoPrompt: 'kein Prompt',
    shotPromptKinds: { keyframe: 'Keyframe', video: 'Video' },
    shotNotes: 'Notizen', shotNoNotes: 'Noch keine Notiz zu diesem Shot.', shotNoteText: 'Notiz', shotMarks: 'Markierungen',
    shotMarksHint: 'Zum Markieren einen Kreis auf das Bild ziehen.', shotMarksNeedPicture: 'Markierungen brauchen ein Keyframe oder Still.',
    shotMarksFull: function (n) { return 'Höchstens ' + n + ' Markierungen pro Notiz.'; }, shotMarkComment: function (n) { return 'Kommentar zu ' + n; },
    shotMarkRemove: 'Entfernen', shotNoteAdd: 'Zu den Notizen', shotNoteSave: 'Notiz speichern', shotNoteCancel: 'Abbrechen',
    shotNoteEdit: 'Bearbeiten', shotNoteRemove: 'Löschen', shotNoteSent: function (n) { return 'gesendet in Runde ' + n; },
    shotNotesError: 'Die Notizen lassen sich nicht lesen:', shotPromptChange: 'Ändern', shotModels: 'Modelle', shotModelProvider: 'Provider', shotModelModel: 'Modell',
    sheetDrafts: function (n) { return n === 1 ? '1 Notiz' : n + ' Notizen'; },
    sheetSend: function (n) { return 'An den Agenten senden (' + (n === 1 ? '1 Notiz' : n + ' Notizen') + ')'; },
    sheetConfirmSend: function (n) { return (n === 1 ? '1 Notiz' : n + ' Notizen') + ' als Review-Runde an den Agenten senden? Gesendete Notizen lassen sich nicht mehr ändern.'; },
    sheetSentRound: function (n) { return 'Runde ' + n + ' ist gesendet. In Claude Code ausführen:'; },
    sheetSkipped: function (shots) { return 'Notizen zu ' + shots.join(', ') + ' übersprungen: ' + (shots.length === 1 ? 'der Shot ist' : 'die Shots sind') + ' nicht mehr im Storyboard.'; },
    sheetRounds: 'Review-Runden', sheetRoundsError: 'Die Review-Runden lassen sich nicht lesen:', sheetRoundOpen: 'offen', sheetRoundAnswered: 'beantwortet',
    sheetRoundNotes: function (n) { return n === 1 ? '1 Notiz' : n + ' Notizen'; }, sheetMarksOnly: function (n) { return n === 1 ? '1 Markierung' : n + ' Markierungen'; },
    sheetChangeOnly: 'Änderung', replyStates: { fixed: 'behoben', partly: 'teilweise', 'not-fixed': 'nicht behoben', question: 'Rückfrage' }
  },
  en: {
    sheetNone: 'No storyboard yet.', sheetInvalid: 'The storyboard is not valid:', sheetUnchecked: 'The storyboard cannot be checked because the project is not valid:', sheetEmpty: 'The storyboard has no shots.',
    sheetShots: function (n) { return n + ' shots'; }, sheetNoKeyframe: 'no keyframe yet',
    sources: { motion: 'Motion', 'ai-clip': 'AI clip', footage: 'Footage', mixed: 'Mixed', world: 'World' },
    purposes: { image: 'Keyframe', video: 'Clip', lipsync: 'Lip-sync' }, sheetNoModel: 'no model configured', sheetOverride: 'Shot override', sheetPlanned: 'planned',
    sheetStill: 'Still', sheetShortOpener: 'Short opener', sheetCameraShot: 'Camera shot', sheetHard: 'hard', sheetStillFailed: 'Still failed:', sheetRenderStills: 'Render stills',
    sheetBlockout: 'Blockout', sheetBlockoutNotRendered: 'Blockout not rendered yet', sheetBlockoutChanged: 'Blockout changed since its render',
    sheetBlockoutControl: function (type) { return 'Control video (' + type + ')'; }, sheetBlockoutPreview: 'Preview',
    sheetGuides: 'Guide frames', sheetGuideMissing: function (n) { return 'Guide frame ' + n + ' not generated yet'; },
    worldStates: { 'not-rendered': 'not rendered', changed: 'changed', draft: 'draft' }, shotWorld: 'World render', shotWorldNote: 'Direction note', sheetWorldPlan: '3D world · Plan',
    stillStatus: { rendered: 'rendered', current: 'current', failed: 'failed' },
    sheetStillsDone: function (d) { return d.rendered + ' rendered, ' + d.current + ' current, ' + d.failed + ' failed. Refresh to see the stills.'; },
    shotUnknown: 'This shot is not in the storyboard', shotClose: 'Close', shotClip: 'Clip', shotNoClip: 'no clip filed yet',
    shotAttempts: 'Attempts', shotNoAttempts: 'no attempts in the queue', shotFiled: 'filed', shotNotJudged: 'not judged',
    shotVerdicts: { pass: 'pass', fail: 'fail' }, shotNoModel: 'model unknown', shotNoFile: 'file missing',
    shotQueueError: 'The queue cannot be read:', shotPrompts: 'Prompts', shotNoPrompt: 'no prompt',
    shotPromptKinds: { keyframe: 'Keyframe', video: 'Video' },
    shotNotes: 'Notes', shotNoNotes: 'No note on this shot yet.', shotNoteText: 'Note', shotMarks: 'Marks',
    shotMarksHint: 'Drag a circle on the picture to mark a spot.', shotMarksNeedPicture: 'Marks need a keyframe or still.',
    shotMarksFull: function (n) { return 'At most ' + n + ' marks per note.'; }, shotMarkComment: function (n) { return 'Comment on ' + n; },
    shotMarkRemove: 'Remove', shotNoteAdd: 'Add to notes', shotNoteSave: 'Save note', shotNoteCancel: 'Cancel',
    shotNoteEdit: 'Edit', shotNoteRemove: 'Delete', shotNoteSent: function (n) { return 'sent in round ' + n; },
    shotNotesError: 'The notes cannot be read:', shotPromptChange: 'Change', shotModels: 'Models', shotModelProvider: 'Provider', shotModelModel: 'Model',
    sheetDrafts: function (n) { return n === 1 ? '1 note' : n + ' notes'; },
    sheetSend: function (n) { return 'Send to agent (' + (n === 1 ? '1 note' : n + ' notes') + ')'; },
    sheetConfirmSend: function (n) { return 'Send ' + (n === 1 ? '1 note' : n + ' notes') + ' to the agent as a review round? Sent notes cannot change.'; },
    sheetSentRound: function (n) { return 'Round ' + n + ' is sent. Run in Claude Code:'; },
    sheetSkipped: function (shots) { return 'Skipped notes on ' + shots.join(', ') + ': ' + (shots.length === 1 ? 'the shot is' : 'the shots are') + ' no longer in the storyboard.'; },
    sheetRounds: 'Review rounds', sheetRoundsError: 'The review rounds cannot be read:', sheetRoundOpen: 'open', sheetRoundAnswered: 'answered',
    sheetRoundNotes: function (n) { return n === 1 ? '1 note' : n + ' notes'; }, sheetMarksOnly: function (n) { return n === 1 ? '1 mark' : n + ' marks'; },
    sheetChangeOnly: 'change', replyStates: { fixed: 'fixed', partly: 'partly', 'not-fixed': 'not fixed', question: 'question' }
  }
});

/** Seconds as m:ss.s. */
export function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = (seconds - minutes * 60).toFixed(1);
  return minutes + ':' + (rest.length < 4 ? '0' : '') + rest;
}

function sourceLabel(source) { return t('sources')[source] || source; }

/** The source's chip; "World" has a colour of its own (ST-269). */
function sourceChip(source) {
  return el('span', { class: source === 'world' ? 'chip source-world' : 'chip', text: sourceLabel(source) });
}

/**
 * What a world shot's card and modal add to its facts: the set it comes from, and a chip while what is shown is not
 * the final picture ("not rendered", "changed" or "draft"; a current world render has none).
 */
function worldFacts(world) {
  if (!world) return null;
  return el('div', { class: 'sheet-world' }, [
    el('span', { class: 'sheet-set', text: world.setName }),
    world.state === 'current' ? null : el('span', { class: 'chip world-state', 'data-state': world.state, text: t('worldStates')[world.state] })
  ]);
}

/** The groups a card names a model for (ADR 0062): the keyframe's, the clip's, the lip-sync's. */
const PURPOSES = ['image', 'video', 'lipsync'];

/**
 * The card's models (ADR 0062): one line per group, "Clip: <model> · <provider>". Once the group's asset exists,
 * the model that made it (`used`, from the manifest, ST-093); before that the planned one with its "planned" chip, and a
 * shot's own value with its override chip.
 */
function modelLines(models, used) {
  if (!models) return null;
  const lines = PURPOSES.filter(function (purpose) { return models[purpose]; }).map(function (purpose) {
    const made = used && used[purpose];
    const m = made || models[purpose];
    return el('div', { class: 'sheet-model', 'data-purpose': purpose, 'data-state': made ? 'used' : 'planned' }, [
      el('span', { text: t('purposes')[purpose] + ': ' + (m.label || m.model || t('sheetNoModel')) + ' · ' + m.provider }),
      made ? null : el('span', { class: 'chip planned', text: t('sheetPlanned') }),
      !made && m.override ? el('span', { class: 'chip override', text: t('sheetOverride') }) : null
    ]);
  });
  return lines.length ? el('div', { class: 'sheet-models' }, lines) : null;
}

/** The address of a project's contact sheet, and of a shot's modal over it (ST-083). */
export function sheetHash(slug) { return '#/p/' + slug + '/contact-sheet'; }
export function shotHash(slug, shot) { return sheetHash(slug) + '/' + encodeURIComponent(shot); }

/** A picture that opens the shot's modal on a click. */
function frame(href, file, alt) {
  return el('a', { class: 'sheet-frame', href: href }, [el('img', { src: thumb(file), loading: 'lazy', alt: alt })]);
}

const fileOf = function (slug, picture) { return picture && projectFile(slug, picture.path) + '?v=' + encodeURIComponent(picture.modified); };

/** Stop a click inside the blockout panel from opening the shot's modal. */
function keepInSheet(event) { if (event && event.stopPropagation) event.stopPropagation(); }

/**
 * A shot's blockout panel on its card (ST-228): the preview's middle frame with its label and, once current, a click
 * to play it and a toggle to the control video of the blockout's type.
 */
function blockoutPart(slug, blockout) {
  if (!blockout) return null;
  const label = el('span', { class: 'chip blockout', text: t('sheetBlockout') });
  if (blockout.status === 'not-rendered' || blockout.status === 'changed') {
    return el('div', { class: 'sheet-blockout', 'data-blockout': blockout.status, onclick: keepInSheet }, [
      el('div', { class: 'sheet-blockout-head' }, [label]),
      el('p', { class: 'sub', text: t(blockout.status === 'not-rendered' ? 'sheetBlockoutNotRendered' : 'sheetBlockoutChanged') })
    ]);
  }
  const video = el('video', {
    class: 'sheet-blockout-video', src: fileOf(slug, blockout.preview), preload: 'metadata', muted: true, playsinline: true, 'data-view': 'preview'
  });
  video.addEventListener('loadedmetadata', function () { video.currentTime = blockout.middleSeconds; });
  video.addEventListener('click', function (event) {
    keepInSheet(event);
    if (video.play) Promise.resolve(video.play()).catch(function () {});
  });
  let showingControl = false;
  const toggle = el('button', { type: 'button', class: 'sheet-blockout-toggle', 'data-control-type': blockout.controlType });
  const labelToggle = function () {
    toggle.textContent = showingControl ? t('sheetBlockoutPreview') : t('sheetBlockoutControl')(blockout.controlType);
  };
  labelToggle();
  toggle.addEventListener('click', function (event) {
    keepInSheet(event);
    showingControl = !showingControl;
    const file = showingControl ? blockout.control : blockout.preview;
    video.setAttribute('src', fileOf(slug, file));
    video.setAttribute('data-view', showingControl ? 'control' : 'preview');
    labelToggle();
    if (video.play) Promise.resolve(video.play()).catch(function () {});
  });
  return el('div', { class: 'sheet-blockout', 'data-blockout': 'current', onclick: keepInSheet }, [
    el('div', { class: 'sheet-blockout-head' }, [label, toggle]),
    video
  ]);
}

/**
 * A shot's guide frames on its card (ST-238), read only, in storyboard order: each one's image with its seconds after
 * the shot's start.
 */
function guideFramesPart(slug, card, href) {
  if (!card.guideFrames) return null;
  return el('div', { class: 'sheet-guides' }, [
    el('span', { class: 'chip guides', text: t('sheetGuides') }),
    el('div', { class: 'sheet-guide-list' }, card.guideFrames.map(function (guide, index) {
      const image = fileOf(slug, guide.image);
      return el('div', { class: 'sheet-guide' }, [
        image ? frame(href, image, card.id + ' guide frame ' + (index + 1))
          : el('div', { class: 'sheet-frame placeholder' }, [el('span', { text: t('sheetGuideMissing')(index + 1) })]),
        el('span', { class: 'sub', text: guide.afterStartSeconds.toFixed(1) + ' s' })
      ]);
    }))
  ]);
}

/**
 * The picture of a world shot that has a clip (ST-269): its still, the clip playing in its place on a click, as a
 * blockout's preview plays. Without a still yet the player shows the clip itself.
 */
function worldPlayer(slug, card) {
  const still = fileOf(slug, card.still);
  const video = el('video', {
    class: 'sheet-world-video', src: fileOf(slug, card.world.clip), poster: thumb(still), preload: still ? 'none' : 'metadata', muted: true, playsinline: true
  });
  const mark = still ? el('span', { class: 'chip still', text: t('sheetStill') }) : null;
  video.addEventListener('click', function (event) {
    keepInSheet(event);
    if (mark) mark.setAttribute('hidden', '');
    if (video.play) Promise.resolve(video.play()).catch(function () {});
  });
  return el('div', { class: 'sheet-still', onclick: keepInSheet }, [video, mark]);
}

/**
 * One shot's card: the keyframe, else the still (with its "Still" chip), else a placeholder with the source; a world
 * shot with a clip plays it in that place (`worldPlayer`); the
 * guide frames when the shot has any; the blockout once the shot plans one; then the shot's facts and the error of a failed still. A click anywhere on it
 * opens the shot's modal.
 */
export function shotCard(slug, card) {
  const keyframe = fileOf(slug, card.keyframe);
  const still = !keyframe && fileOf(slug, card.still);
  const href = shotHash(slug, card.id);
  return el('figure', { class: 'sheet-card', 'data-shot': card.id, onclick: function () { go(href); } }, [
    card.world && card.world.clip ? worldPlayer(slug, card)
      : keyframe ? frame(href, keyframe, card.id)
      : still ? el('div', { class: 'sheet-still' }, [frame(href, still, card.id), el('span', { class: 'chip still', text: t('sheetStill') })])
        : el('a', { class: 'sheet-frame placeholder', href: href }, [el('b', { text: sourceLabel(card.source) }), el('span', { text: t('sheetNoKeyframe') })]),
    guideFramesPart(slug, card, href),
    blockoutPart(slug, card.blockout),
    el('figcaption', {}, [
      el('div', { class: 'sheet-head' }, [
        el('a', { href: href }, [el('b', { text: card.id })]), sourceChip(card.source),
        card.cameraShot ? el('span', { class: 'chip camera-shot', text: t('sheetCameraShot') + ': ' + card.cameraShot }) : null,
        card.hard ? el('span', { class: 'chip hard-shot', title: card.hard.reason || '', text: t('sheetHard') + (card.hard.reason ? ': ' + card.hard.reason : '') }) : null,
        card.shortOpener ? el('span', { class: 'chip short-opener', text: t('sheetShortOpener') }) : null,
        card.drafts ? el('span', { class: 'chip notes', text: t('sheetDrafts')(card.drafts) }) : null
      ]),
      el('div', { class: 'sub', text: card.section + ' · ' + clock(card.startSeconds) + '–' + clock(card.endSeconds) }),
      worldFacts(card.world),
      modelLines(card.models, card.used),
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

/** What a sent shot note says in its round: its text, else its marks, else that it asks for a change. */
function roundNoteText(note) {
  if (note.text) return note.text;
  if (note.marks && note.marks.length) return note.marks.map(function (mark) { return mark.n + ' ' + mark.text; }).join(' · ');
  return t('sheetChangeOnly');
}

/**
 * The contact sheet's review rounds (ST-085), newest first: number, sent time, notes, open or answered with the reply
 * counts, and each note with its shot and, once answered, its reply – as the review view lists render rounds.
 */
export function shotRoundsPart(sheet) {
  const rounds = (sheet.rounds || []).slice().reverse();
  if (!rounds.length && !sheet.roundsError) return null;
  return el('section', { class: 'card sheet-rounds' }, [
    el('h3', { text: t('sheetRounds') }),
    sheet.roundsError ? el('p', { class: 'error', text: t('sheetRoundsError') + ' ' + sheet.roundsError }) : null
  ].concat(rounds.map(function (round) {
    const counts = {};
    (round.replies ? round.replies.notes : []).forEach(function (reply) { counts[reply.status] = (counts[reply.status] || 0) + 1; });
    const summary = Object.keys(counts).map(function (status) { return counts[status] + ' ' + t('replyStates')[status]; }).join(' · ');
    return el('div', { class: 'sheet-round', 'data-round': String(round.round) }, [
      el('div', { class: 'sheet-round-head' }, [
        el('b', { text: '#' + round.round }), el('span', { class: 'sub', text: local(round.submitted_at) }),
        el('span', { text: t('sheetRoundNotes')(round.notes.length) }),
        el('span', { class: 'pill ' + (round.open ? 'running' : 'done'), text: round.open ? t('sheetRoundOpen') : t('sheetRoundAnswered') }),
        summary ? el('span', { class: 'sub', text: summary }) : null
      ]),
      el('ul', { class: 'sheet-round-notes' }, round.notes.map(function (note) {
        const reply = round.replies && round.replies.notes.filter(function (entry) { return entry.id === note.id; })[0];
        return el('li', { 'data-note': note.id }, [
          el('b', { text: note.shot }), el('span', { text: ' ' + roundNoteText(note) }),
          reply ? el('div', { class: 'sheet-round-reply' }, [el('span', { class: 'pill ' + reply.status, text: t('replyStates')[reply.status] || reply.status }), ' ' + reply.reply]) : null
        ]);
      }))
    ]);
  })));
}

/**
 * "Send to agent (n notes)" (ST-085): enabled with at least one draft shot note. A send asks first, then posts; once
 * sent, the tab shows again with the round and the command to run. A refused send shows its reason, and the button
 * follows the drafts the server still has.
 */
function sendButton(slug, sheet, message) {
  const base = '/api/production/projects/' + encodeURIComponent(slug) + '/contact-sheet';
  const button = el('button', { class: 'primary sheet-send', text: t('sheetSend')(sheet.drafts || 0), disabled: sheet.drafts ? undefined : true });
  const follow = function (drafts) {
    button.textContent = t('sheetSend')(drafts);
    if (drafts) { button.disabled = false; button.removeAttribute('disabled'); } else { button.disabled = true; button.setAttribute('disabled', ''); }
  };
  button.disabled = !sheet.drafts;
  button.addEventListener('click', function () {
    if (sheet.drafts && typeof window !== 'undefined' && window.confirm && !window.confirm(t('sheetConfirmSend')(sheet.drafts))) return;
    message.innerHTML = '';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    return post(base + '/send', {}).then(function (round) {
      return showContactSheet(slug, undefined, round.round, round.skipped);
    }).catch(function (failure) {
      message.appendChild(el('p', { class: 'error sheet-send-error', text: failure.message }));
      return api(base).then(function (now) { follow(now.drafts || 0); }, function () { follow(0); });
    }).finally(function () { button.removeAttribute('aria-busy'); });
  });
  return button;
}

/**
 * The shots of a music video's post-credits scene (ADR 0063), after the song's, under their own heading; they take
 * shot notes like every other card. Nothing for a project without one.
 */
function scenePart(slug, cards) {
  const scene = cards.filter(function (card) { return card.postCredits; });
  if (!scene.length) return [];
  return [
    el('h3', { class: 'section-title sheet-scene', text: t('postCreditsScene') }),
    el('div', { class: 'sheet', 'data-part': 'post-credits' }, scene.map(function (card) { return shotCard(slug, card); }))
  ];
}

/**
 * What the tab shows for a contact sheet: no storyboard, the validation error, or the grid; `sent` names a round just
 * sent, `skipped` the shots whose drafts it left out because they are no longer in the storyboard.
 */
export function sheetBody(slug, sheet, sent, skipped) {
  if (sheet.status === 'none') return [el('p', { class: 'empty', text: t('sheetNone') })];
  if (sheet.status === 'invalid') {
    return [el('div', { class: 'card sheet-invalid' }, [
      el('p', { class: 'error', text: (sheet.scope === 'storyboard' ? t('sheetInvalid') : t('sheetUnchecked')) + ' ' + sheet.error }),
      sheet.details.length ? el('ul', {}, sheet.details.map(function (line) { return el('li', { class: 'error', text: line }); })) : null
    ])];
  }
  if (!sheet.cards.length) return [el('p', { class: 'empty', text: t('sheetEmpty') })];
  const log = el('ul', { class: 'sheet-log', 'aria-live': 'polite' });
  const message = el('div', { class: 'sheet-send-message', 'aria-live': 'polite' });
  if (sent) {
    const command = '/video-next ' + slug;
    message.appendChild(el('div', { class: 'next' }, [el('span', { text: t('sheetSentRound')(sent) }), el('code', { text: command }), copyButton(command, { copy: t('copy'), copied: t('copied') })]));
    if (skipped && skipped.length) message.appendChild(el('p', { class: 'sub sheet-send-skipped', text: t('sheetSkipped')(skipped) }));
  }
  return [
    el('div', { class: 'sheet-bar' }, [
      el('p', { class: 'sub', text: t('sheetShots')(sheet.cards.length) + ' · ' + clock(sheet.durationSeconds) }),
      sendButton(slug, sheet, message),
      el('button', { class: 'sheet-stills', text: t('sheetRenderStills'), onclick: pending(function () { return renderStills(slug, log); }) })
    ]),
    message,
    log,
    shotRoundsPart(sheet),
    sheet.worldPlan ? el('p', { class: 'sheet-plan' }, [planViewerLink('project', slug, 'shots.html', t('sheetWorldPlan'))]) : null,
    el('div', { class: 'sheet' }, sheet.cards.filter(function (card) { return !card.postCredits; }).map(function (card) { return shotCard(slug, card); }))
  ].concat(scenePart(slug, sheet.cards)).filter(Boolean);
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

/**
 * The clip part of the modal: a player with the filed clip, paused at its first frame until the user presses play
 * (ST-094), and the strip of attempts; a click plays that attempt.
 */
function clipPart(slug, clip) {
  const filed = fileOf(slug, clip.filed);
  const player = filed ? el('video', { class: 'shot-player', src: filed, controls: true, preload: 'metadata', muted: true, playsinline: true }) : null;
  const holder = el('div', { class: 'shot-player-box' }, [player || el('p', { class: 'empty', text: t('shotNoClip') })]);
  const play = function (attempt, button) {
    let video = holder.querySelector ? holder.querySelector('video') : null;
    if (!video) {
      holder.innerHTML = '';
      video = holder.appendChild(el('video', { class: 'shot-player', controls: true, preload: 'metadata', muted: true, playsinline: true }));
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

/**
 * A world shot's part of the modal (ST-269): the clips that are there, 16:9 before 9:16, paused at their first frame
 * until the user presses play, and the note of its world direction.
 */
function worldPart(slug, world) {
  const clips = world.clips.map(function (clip) {
    return el('figure', { class: 'shot-world-clip', 'data-orientation': clip.orientation }, [
      el('figcaption', { class: 'sub shot-world-orientation', text: clip.orientation.replace('x', ':') }),
      el('video', { class: 'shot-player', src: fileOf(slug, clip), controls: true, preload: 'metadata', muted: true, playsinline: true })
    ]);
  });
  return el('section', { class: 'shot-world' }, [
    el('h4', { text: t('shotWorld') }),
    clips.length ? el('div', { class: 'shot-world-clips' }, clips) : el('p', { class: 'empty', text: t('shotNoClip') }),
    world.note ? el('h4', { text: t('shotWorldNote') }) : null,
    world.note ? el('p', { class: 'shot-world-note', text: world.note }) : null
  ]);
}

/**
 * The prompts part: the keyframe and the video prompt as the storyboard has them, each with a copy button, or "no
 * prompt"; below each, a field to change it (ST-084). A change goes into a note, never into the storyboard.
 */
function promptsPart(prompts, fields) {
  return el('section', { class: 'shot-prompts' }, [el('h4', { text: t('shotPrompts') })].concat(['keyframe', 'video'].map(function (kind) {
    const text = prompts[kind];
    return el('div', { class: 'shot-prompt', 'data-prompt': kind }, [
      el('div', { class: 'shot-prompt-head' }, [el('b', { text: t('shotPromptKinds')[kind] }), text ? copyButton(text, { copy: t('copy'), copied: t('copied') }) : null]),
      text ? el('pre', { text: text }) : el('p', { class: 'empty', text: t('shotNoPrompt') }),
      el('label', { class: 'shot-prompt-change' }, [el('span', { class: 'sub', text: t('shotPromptChange') }), fields[kind]])
    ]);
  })));
}

/** The most marks a note takes, as the server checks it. */
export const MAX_MARKS = 9;
/** A drag shorter than this fraction of the picture's width is a click, not a circle. */
const MIN_RADIUS = 0.01;

const clamp = function (value) { return Math.min(1, Math.max(0, value)); };
const round4 = function (value) { return Math.round(value * 10000) / 10000; };

/**
 * The circle a drag draws on a picture at `rect` (client pixels): its centre where the drag started, as fractions of
 * the width and height, and its radius, the drag's length, as a fraction of the width. Null for a click.
 */
export function markFromDrag(rect, from, to) {
  const r = Math.hypot(to.x - from.x, to.y - from.y) / rect.width;
  if (!(r >= MIN_RADIUS)) return null;
  return { x: round4(clamp((from.x - rect.left) / rect.width)), y: round4(clamp((from.y - rect.top) / rect.height)), r: round4(Math.min(1, r)) };
}

/** A mark's circle over the picture, its number inside. */
function circle(mark, n, preview) {
  return el('div', {
    class: 'shot-mark-circle' + (preview ? ' preview' : ''),
    style: 'left:' + (mark.x * 100) + '%;top:' + (mark.y * 100) + '%;width:' + (mark.r * 200) + '%'
  }, [n ? el('span', { text: String(n) }) : null]);
}

/** How a model pick reads in a diff: "fal · kling/v4". */
const pickLabel = function (pick) { return pick ? pick.provider + ' · ' + (pick.label || (pick.model ? pick.model + (pick.preset ? ' · ' + pick.preset : '') : t('sheetNoModel'))) : '–'; };

/** A note's change as a draft diff against the storyboard and the shot's models: what it was, what the note asks for. */
function diffLines(change, prompts, models) {
  if (!change) return [];
  const lines = [];
  ['keyframe', 'video'].forEach(function (kind) {
    if (!change.prompts || change.prompts[kind] === undefined) return;
    lines.push(el('div', { class: 'shot-note-diff', 'data-change': 'prompts.' + kind }, [
      el('b', { text: t('shotPromptKinds')[kind] + ' ' + t('shotPrompts').toLowerCase() + ': ' }),
      el('del', { text: prompts[kind] || t('shotNoPrompt') }), ' → ', el('ins', { text: change.prompts[kind] })
    ]));
  });
  PURPOSES.forEach(function (purpose) {
    if (!change.model_choice || !change.model_choice[purpose]) return;
    lines.push(el('div', { class: 'shot-note-diff', 'data-change': 'model_choice.' + purpose }, [
      el('b', { text: t('purposes')[purpose] + ': ' }),
      el('del', { text: pickLabel(models && models[purpose]) }), ' → ', el('ins', { text: pickLabel(change.model_choice[purpose]) })
    ]));
  });
  return lines;
}

/**
 * The notes of a shot's modal (ST-084): marks drawn on the picture, numbered in the order drawn, each with its comment;
 * the note's text; the edited prompts and models; "Add to notes"; and the shot's notes with their marks and draft diff.
 * A refused note shows its reason and keeps everything the user entered.
 */
function shotNotes(slug, detail) {
  const card = detail.card;
  const prompts = detail.prompts;
  const catalog = detail.catalog || {};
  const state = { marks: [], editing: null, notes: detail.notes || [] };
  const url = '/api/production/projects/' + encodeURIComponent(slug) + '/contact-sheet/' + encodeURIComponent(card.id) + '/notes';
  const box = el('div', { class: 'shot-notes-panel' });
  const edited = function () { box.setAttribute('data-edited', ''); };

  // the picture to draw on
  const picture = fileOf(slug, card.keyframe) || fileOf(slug, card.still);
  const canvas = picture ? el('div', { class: 'shot-canvas' }, [el('img', { src: picture, alt: card.id, draggable: 'false' })]) : null;
  let circles = [];
  let drag = null;
  const markList = el('div', { class: 'shot-marks' });
  const hint = el('p', { class: 'sub shot-marks-hint', text: picture ? t('shotMarksHint') : t('shotMarksNeedPicture') });
  function drawMarks() {
    circles.forEach(function (node) { node.remove(); });
    circles = canvas ? state.marks.map(function (mark, index) { return canvas.appendChild(circle(mark, index + 1)); }) : [];
    markList.innerHTML = '';
    state.marks.forEach(function (mark, index) {
      const n = index + 1;
      const input = el('input', { class: 'text shot-mark-text', type: 'text', 'aria-label': t('shotMarkComment')(n), oninput: function () { mark.text = input.value; edited(); } });
      input.value = mark.text;
      markList.appendChild(el('div', { class: 'shot-mark', 'data-mark': String(n) }, [
        el('b', { class: 'shot-mark-n', text: String(n) }), input,
        el('button', { class: 'small shot-mark-remove', type: 'button', text: t('shotMarkRemove'), onclick: function () { state.marks.splice(index, 1); edited(); drawMarks(); } })
      ]));
    });
    hint.textContent = state.marks.length >= MAX_MARKS ? t('shotMarksFull')(MAX_MARKS) : picture ? t('shotMarksHint') : t('shotMarksNeedPicture');
  }
  if (canvas) {
    const point = function (event) { return { x: event.clientX, y: event.clientY }; };
    canvas.addEventListener('pointerdown', function (event) {
      if (event.button || state.marks.length >= MAX_MARKS) return;
      if (event.preventDefault) event.preventDefault();
      if (canvas.setPointerCapture && event.pointerId !== undefined) canvas.setPointerCapture(event.pointerId);
      drag = { from: point(event), rect: canvas.getBoundingClientRect(), preview: null };
    });
    canvas.addEventListener('pointermove', function (event) {
      if (!drag) return;
      const mark = markFromDrag(drag.rect, drag.from, point(event));
      if (drag.preview) drag.preview.remove();
      drag.preview = mark ? canvas.appendChild(circle(mark, 0, true)) : null;
    });
    const end = function (event, keep) {
      if (!drag) return;
      const done = drag;
      drag = null;
      if (done.preview) done.preview.remove();
      const mark = keep ? markFromDrag(done.rect, done.from, point(event)) : null;
      if (!mark) return;
      state.marks.push({ x: mark.x, y: mark.y, r: mark.r, text: '' });
      edited();
      drawMarks();
    };
    canvas.addEventListener('pointerup', function (event) { end(event, true); });
    canvas.addEventListener('pointercancel', function (event) { end(event, false); });
  }

  // the prompts and models to change
  const promptFields = {};
  ['keyframe', 'video'].forEach(function (kind) {
    promptFields[kind] = el('textarea', { class: 'text shot-prompt-edit', rows: '3', 'aria-label': t('shotPromptKinds')[kind] + ' ' + t('shotPrompts'), oninput: edited });
    promptFields[kind].value = prompts[kind] || '';
  });
  const models = card.models || {};
  const modelRows = PURPOSES.filter(function (purpose) { return models[purpose]; }).map(function (purpose) {
    const providers = catalog.models ? groupProviders(catalog, purpose) : [];
    if (providers.indexOf(models[purpose].provider) < 0) providers.unshift(models[purpose].provider);
    const provider = el('select', { class: 'text shot-model-provider' }, providers.map(function (p) { return el('option', { value: p, text: p }); }));
    const model = el('select', { class: 'text shot-model-model', onchange: edited });
    const fill = function (selected) {
      model.innerHTML = '';
      const entries = catalog.models ? groupModels(catalog, purpose, provider.value) : [];
      const offers = [];
      entries.forEach(function (entry) {
        modelOptions([entry], undefined, catalog).forEach(function (offer) {
          offers.push(offer);
          model.appendChild(el('option', { value: offer.value, text: presetLabel(entry, pickOf('', offer.value).preset) + ' (' + entry.id + ')' }));
        });
      });
      // A new provider starts on its default for the group (ADR 0062).
      model.value = selected !== undefined ? selected : offers[0] ? offers[0].value : '';
    };
    provider.addEventListener('change', function () { fill(); edited(); });
    const valueFor = function (pick) { return pick.model && catalog.models ? valueOf(catalog, pick) : pick.model || ''; };
    const reset = function (pick) { provider.value = (pick || models[purpose]).provider; fill(valueFor(pick || models[purpose])); };
    reset();
    return {
      purpose: purpose, provider: provider, model: model, reset: reset, valueFor: valueFor,
      node: el('div', { class: 'form-row shot-model-choice', 'data-purpose': purpose }, [
        el('b', { text: t('purposes')[purpose] }),
        el('label', {}, [el('span', { class: 'sub', text: t('shotModelProvider') }), provider]),
        el('label', {}, [el('span', { class: 'sub', text: t('shotModelModel') }), model])
      ])
    };
  });

  const text = el('textarea', { class: 'text shot-note-text', rows: '3', 'aria-label': t('shotNoteText'), oninput: edited });
  const error = el('p', { class: 'error shot-note-error', 'aria-live': 'polite' });
  const cancel = el('button', { class: 'small shot-note-cancel', type: 'button', text: t('shotNoteCancel'), hidden: true, onclick: function () { reset(); } });
  const add = el('button', { class: 'shot-note-add', type: 'button', text: t('shotNoteAdd'), onclick: pending(save) });

  /** The change the edits ask for: each prompt (trimmed) and model that differs from the shot's. */
  function change() {
    const result = {};
    ['keyframe', 'video'].forEach(function (kind) {
      const value = promptFields[kind].value.trim();
      if (value === (prompts[kind] || '').trim()) return;
      (result.prompts = result.prompts || {})[kind] = value;
    });
    modelRows.forEach(function (row) {
      const now = models[row.purpose];
      if (row.provider.value === now.provider && row.model.value === row.valueFor(now)) return;
      (result.model_choice = result.model_choice || {})[row.purpose] = pickOf(row.provider.value, row.model.value);
    });
    return result;
  }
  function reset() {
    state.marks = [];
    state.editing = null;
    text.value = '';
    ['keyframe', 'video'].forEach(function (kind) { promptFields[kind].value = prompts[kind] || ''; });
    modelRows.forEach(function (row) { row.reset(); });
    error.textContent = '';
    add.textContent = t('shotNoteAdd');
    cancel.setAttribute('hidden', '');
    box.removeAttribute('data-edited');
    drawMarks();
  }
  function save() {
    error.textContent = '';
    const payload = {
      action: state.editing ? 'update' : 'add', text: text.value,
      marks: state.marks.map(function (mark) { return { x: mark.x, y: mark.y, r: mark.r, text: mark.text }; }),
      change: change()
    };
    if (state.editing) payload.id = state.editing;
    return post(url, payload).then(function (notes) { state.notes = notes; reset(); drawNotes(); })
      .catch(function (failure) { error.textContent = failure.message; });
  }
  function edit(note) {
    reset();
    state.editing = note.id;
    state.marks = (note.marks || []).map(function (mark) { return { x: mark.x, y: mark.y, r: mark.r, text: mark.text }; });
    text.value = note.text || '';
    const asked = note.change || {};
    ['keyframe', 'video'].forEach(function (kind) { if (asked.prompts && asked.prompts[kind] !== undefined) promptFields[kind].value = asked.prompts[kind]; });
    modelRows.forEach(function (row) { if (asked.model_choice && asked.model_choice[row.purpose]) row.reset(asked.model_choice[row.purpose]); });
    add.textContent = t('shotNoteSave');
    cancel.removeAttribute('hidden');
    edited();
    drawMarks();
  }
  function remove(note) {
    return post(url, { action: 'delete', id: note.id }).then(function (notes) {
      state.notes = notes;
      if (state.editing === note.id) reset();
      drawNotes();
    }).catch(function (failure) { error.textContent = failure.message; });
  }

  // the shot's notes
  const list = el('section', { class: 'shot-notes' });
  function drawNotes() {
    list.innerHTML = '';
    list.appendChild(el('h4', { text: t('shotNotes') + ' (' + state.notes.length + ')' }));
    if (detail.notesError) list.appendChild(el('p', { class: 'error', text: t('shotNotesError') + ' ' + detail.notesError }));
    if (!state.notes.length) list.appendChild(el('p', { class: 'empty', text: t('shotNoNotes') }));
    state.notes.forEach(function (note) {
      const sent = note.round !== undefined;
      list.appendChild(el('div', { class: 'shot-note' + (sent ? ' sent' : ''), 'data-note': note.id }, [
        note.text ? el('p', { text: note.text }) : null,
        note.marks && note.marks.length ? el('ol', { class: 'shot-note-marks' }, note.marks.map(function (mark) {
          return el('li', {}, [el('b', { text: String(mark.n) }), el('span', { text: ' ' + mark.text })]);
        })) : null
      ].concat(diffLines(note.change, prompts, models), [
        el('div', { class: 'shot-note-actions' }, sent ? [el('span', { class: 'chip', text: t('shotNoteSent')(note.round) })] : [
          el('button', { class: 'small shot-note-edit', type: 'button', text: t('shotNoteEdit'), onclick: function () { edit(note); } }),
          el('button', { class: 'small shot-note-remove', type: 'button', text: t('shotNoteRemove'), onclick: pending(function () { return remove(note); }) })
        ])
      ])));
    });
  }
  drawMarks();
  drawNotes();

  box.appendChild(el('h4', { text: t('shotMarks') }));
  box.appendChild(hint);
  box.appendChild(markList);
  if (modelRows.length) {
    box.appendChild(el('h4', { text: t('shotModels') }));
    modelRows.forEach(function (row) { box.appendChild(row.node); });
  }
  box.appendChild(el('label', { class: 'shot-note-field' }, [el('span', { class: 'sub', text: t('shotNoteText') }), text]));
  box.appendChild(el('div', { class: 'shot-note-buttons' }, [add, cancel]));
  box.appendChild(error);
  return { canvas: canvas, prompts: promptsPart(prompts, promptFields), panel: box, list: list };
}

/**
 * A shot's modal (ST-083) over the grid; closing it goes back to the contact sheet's address. A motion shot (ST-094)
 * and a world shot have no prompts, so their modals have no prompt section.
 */
export function shotModal(slug, detail) {
  const card = detail.card;
  const close = function () { go(sheetHash(slug)); };
  const notes = shotNotes(slug, detail);
  const overlay = el('div', {
    class: 'shot-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': card.id, tabindex: '-1', 'data-shot': card.id,
    onclick: function (event) { if (event.target === overlay) close(); },
    onkeydown: function (event) { if (event.key === 'Escape') close(); }
  }, [
    el('div', { class: 'shot-modal-box' }, [
      el('div', { class: 'shot-modal-head' }, [
        el('h3', { text: card.id }), sourceChip(card.source),
        card.cameraShot ? el('span', { class: 'chip camera-shot', text: t('sheetCameraShot') + ': ' + card.cameraShot }) : null,
        card.hard ? el('span', { class: 'chip hard-shot', title: card.hard.reason || '', text: t('sheetHard') + (card.hard.reason ? ': ' + card.hard.reason : '') }) : null,
        el('button', { class: 'small shot-close', text: t('shotClose'), onclick: close })
      ]),
      notes.canvas ? el('div', { class: 'shot-picture' }, [notes.canvas])
        : el('div', { class: 'shot-picture placeholder' }, [el('b', { text: sourceLabel(card.source) }), el('span', { text: t('sheetNoKeyframe') })]),
      card.keyframe || !card.still ? null : el('span', { class: 'chip still', text: t('sheetStill') }),
      el('div', { class: 'shot-facts' }, [
        el('div', { class: 'sub', text: card.section + ' · ' + clock(card.startSeconds) + '–' + clock(card.endSeconds) }),
        worldFacts(card.world),
        modelLines(card.models, card.used),
        el('p', { text: card.description }),
        card.text ? el('p', { class: 'sheet-text', text: '“' + card.text + '”' }) : null
      ]),
      notes.panel,
      notes.list,
      detail.clip ? clipPart(slug, detail.clip) : null,
      detail.world ? worldPart(slug, detail.world) : null,
      card.source === 'motion' || card.source === 'world' ? null : notes.prompts
    ])
  ]);
  return overlay;
}

/**
 * The tab on screen: its slug, its header (gone once another view clears #main), the place for "This shot is not in
 * the storyboard", the grid's container, the open modal, and the drafts the grid shows. A shot's modal opens and closes
 * over it (`openShot`) without drawing the tab again, so the grid keeps its scroll and its pictures.
 */
let shown = null;

/** What the grid shows of the shot notes: the drafts per shot and in all; it changes when the modal adds a note. */
function draftsOf(sheet) {
  return (sheet.drafts || 0) + ':' + (sheet.cards || []).map(function (card) { return card.id + '=' + (card.drafts || 0); }).join(',');
}

/** Whether #main shows the contact sheet of `slug`, so a shot's address only opens or closes its modal over it. */
export function sheetShown(slug) {
  const main = document.getElementById('main');
  return !!shown && shown.slug === slug && Array.prototype.indexOf.call(main.children, shown.header) !== -1;
}

/** Puts a shot's detail over the grid: its modal, or "This shot is not in the storyboard". */
function showDetail(main, slug, detail) {
  if (detail.status === 'unknown') shown.slot.appendChild(el('p', { class: 'error shot-unknown', text: t('shotUnknown') + ': ' + detail.shot }));
  if (detail.status !== 'ok') return;
  shown.modal = main.appendChild(shotModal(slug, detail));
  if (shown.modal.focus) shown.modal.focus();
}

/**
 * Opens a shot's modal over the grid on screen, or with no shot closes it. Closing reads the sheet again and draws the
 * grid anew only when its drafts changed, so a note added in the modal shows on its card and on "Send to agent".
 */
export function openShot(slug, shot) {
  const main = document.getElementById('main');
  const base = '/api/production/projects/' + encodeURIComponent(slug) + '/contact-sheet';
  const now = shown;
  const opening = ++now.opening;
  if (now.modal) { main.removeChild(now.modal); now.modal = null; }
  now.slot.innerHTML = '';
  if (!shot) {
    return api(base).then(function (sheet) {
      if (shown !== now || now.opening !== opening || draftsOf(sheet) === now.drafts) return;
      now.drafts = draftsOf(sheet);
      now.body.innerHTML = '';
      sheetBody(slug, sheet, now.sent, now.skipped).forEach(function (node) { now.body.appendChild(node); });
    }).catch(showError);
  }
  return api(base + '/' + encodeURIComponent(shot)).then(function (detail) {
    if (shown === now && now.opening === opening && sheetShown(slug)) showDetail(main, slug, detail);
  }).catch(showError);
}

/**
 * The contact sheet tab of a project: `#/p/<slug>/contact-sheet`, and with a shot, `#/p/<slug>/contact-sheet/<shot>`:
 * the grid with that shot's modal over it, or the grid with "This shot is not in the storyboard". `sent`: the round the
 * user just sent from the tab, whose command the tab then shows; `skipped`: the shots whose drafts that send left out.
 */
export function showContactSheet(slug, shot, sent, skipped) {
  setLang(null);
  const base = '/api/production/projects/' + encodeURIComponent(slug);
  const reads = [api(base), api(base + '/contact-sheet')];
  if (shot) reads.push(api(base + '/contact-sheet/' + encodeURIComponent(shot)));
  return Promise.all(reads).then(function (all) {
    const p = all[0];
    const detail = all[2];
    const main = document.getElementById('main');
    main.innerHTML = '';
    const header = main.appendChild(el('header', { class: 'project' }, [el('h2', { text: (p.artist ? p.artist + ' – ' : '') + p.title })]));
    main.appendChild(viewTabs(slug, 'contact-sheet', p.hasRelease));
    const slot = main.appendChild(el('div', { class: 'sheet-shot-message' }));
    const body = main.appendChild(el('div', { class: 'sheet-view' }));
    sheetBody(slug, all[1], sent, skipped).forEach(function (node) { body.appendChild(node); });
    shown = { slug: slug, header: header, slot: slot, body: body, modal: null, opening: 0, drafts: draftsOf(all[1]), sent: sent, skipped: skipped };
    if (detail) showDetail(main, slug, detail);
  }).catch(showError);
}
