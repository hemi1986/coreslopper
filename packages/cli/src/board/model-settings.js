// The models of a production that exists, and the workspace's default models for new ones (ADR 0078).
//   #/p/<slug>/models   #/s/<slug>/models   #/models
// Saving asks the server first what the change means (`preview`). Only when a project has assets on another model does
// the page ask whether to generate them again; without any, the models just change.
import { addStrings, api, el, pending, post, setLang, showError, t, usd } from './lib.js';
import { modelsForm } from './models-form.js';

addStrings({
  de: {
    msSettingsTitle: 'Modelle', msDefaultsTitle: 'Standard-Modelle', msSave: 'Speichern', msSaved: 'Gespeichert.', msBackTo: 'Zurück',
    msDefaultsHelp: 'Damit startet jede neue Produktion. Bestehende Produktionen behalten ihre Modelle; du änderst sie auf ihrer eigenen Seite.',
    msProjectHelp: 'Gilt für die ganze Produktion. Ein Shot mit eigenem Modell im Storyboard behält es.',
    msSeriesHelp: 'Gilt für den Canon und jede neue Episode. Bestehende Episoden haben eigene Modelle: Hake an, welche mit umgestellt werden. Figuren, Sets und Stimmen werden nicht neu erzeugt.',
    msExistingEpisodes: 'Bestehende Episoden mit umstellen',
    msQuestion: function (p) { return p.title + ': ' + p.shots.length + ' Shot(s) haben schon Assets, die sich ändern würden. Neu generieren?'; },
    msParts: function (p) { return [p.images && p.images + ' Bild(er)', p.clips && p.clips + ' Clip(s)', p.lipsyncs && p.lipsyncs + ' Lip-Sync-Clip(s)'].filter(Boolean).join(', '); },
    msDependents: function (n) { return n + ' davon, weil sie auf einem neu erzeugten Bild oder Clip aufbauen'; },
    msCost: function (p) { return 'geschätzt ' + usd(p.estimateUsd) + ' für je einen Versuch, frei im Budget: ' + usd(p.remainingUsd); },
    msUnpriced: function (n) { return n + ' ohne bekannten Preis'; },
    msKeep: 'Nein, nur umstellen. Vorhandene Assets bleiben.', msAgain: 'Ja, neu generieren. Die alten Versuche bleiben erhalten; ab der Stage Assets läuft alles noch einmal.',
    msApply: 'Übernehmen', msCancel: 'Abbrechen', msChoose: 'Bitte für jede Produktion wählen.',
    msQueued: 'In die Queue gestellt. Mit diesem Befehl in Claude Code generieren:'
  },
  en: {
    msSettingsTitle: 'Models', msDefaultsTitle: 'Default models', msSave: 'Save', msSaved: 'Saved.', msBackTo: 'Back',
    msDefaultsHelp: 'Every new production starts with these. Existing productions keep their models; change those on their own page.',
    msProjectHelp: 'For the whole production. A shot with its own model in the storyboard keeps it.',
    msSeriesHelp: 'For the canon and every new episode. Existing episodes have their own models: tick the ones to change too. Characters, sets, and voices are not generated again.',
    msExistingEpisodes: 'Change existing episodes too',
    msQuestion: function (p) { return p.title + ': ' + p.shots.length + ' shot(s) already have assets this would change. Generate them again?'; },
    msParts: function (p) { return [p.images && p.images + ' image(s)', p.clips && p.clips + ' clip(s)', p.lipsyncs && p.lipsyncs + ' lip-sync clip(s)'].filter(Boolean).join(', '); },
    msDependents: function (n) { return n + ' of them because they start from an image or clip that is made again'; },
    msCost: function (p) { return 'about ' + usd(p.estimateUsd) + ' for one attempt each, left in the budget: ' + usd(p.remainingUsd); },
    msUnpriced: function (n) { return n + ' without a known price'; },
    msKeep: 'No, only change the models. Existing assets stay.', msAgain: 'Yes, generate again. The old attempts are kept; everything from the assets stage on runs once more.',
    msApply: 'Apply', msCancel: 'Cancel', msChoose: 'Choose for every production.',
    msQueued: 'Back in the queue. Generate with this command in Claude Code:'
  }
});

/** The question for one project whose assets the change would make again. `value()` is undefined until answered. */
function question(plan) {
  const radio = function (value) { return el('input', { type: 'radio', name: 'again-' + plan.slug, value: value }); };
  const keep = radio('keep'), again = radio('again');
  if (plan.regenerateBlocked) again.disabled = true;
  const facts = [t('msParts')(plan), plan.dependents && t('msDependents')(plan.dependents), t('msCost')(plan), plan.unpriced && t('msUnpriced')(plan.unpriced)].filter(Boolean).join(' · ');
  return {
    slug: plan.slug,
    value: function () { return again.checked ? true : keep.checked ? false : undefined; },
    node: el('fieldset', { 'data-project': plan.slug }, [
      el('legend', { text: t('msQuestion')(plan) }),
      el('p', { class: 'meta', text: facts }),
      el('label', {}, [keep, el('span', { text: t('msKeep') })]),
      el('label', {}, [again, el('span', { text: t('msAgain') })]),
      plan.regenerateBlocked ? el('p', { class: 'meta error', text: plan.regenerateBlocked }) : null
    ])
  };
}

function render(scope, data, options) {
  const main = document.getElementById('main');
  main.innerHTML = '';
  const workspace = scope === 'workspace';
  const back = workspace ? '#/' : (scope === 'series' ? '#/s/' : '#/p/') + data.slug;
  const url = workspace ? '/api/models/defaults' : '/api/production/' + (scope === 'series' ? 'series/' : 'projects/') + encodeURIComponent(data.slug) + '/models';
  const form = modelsForm(options, data.modelChoice);
  const episodes = (data.episodes || []).map(function (e) {
    return { slug: e.slug, box: el('input', { type: 'checkbox', 'data-episode': e.slug }), label: e.episode + ' · ' + e.title };
  });
  const result = el('div', { 'aria-live': 'polite' });
  const show = function (nodes) { result.innerHTML = ''; nodes.forEach(function (node) { result.appendChild(node); }); };
  const fail = function (error) { show([el('p', { class: 'error', text: error.message })]); };

  const done = function (answer) {
    // The form holds what is saved now, so a live update may draw the view again.
    main.querySelectorAll('[data-edited]').forEach(function (node) { node.removeAttribute('data-edited'); });
    show([el('p', { text: t('msSaved') })].concat(answer.regenerating && answer.regenerating.length ? [
      el('p', { class: 'meta', text: t('msQueued') })
    ].concat(answer.regenerating.map(function (slug) { return el('div', { class: 'next' }, [el('code', { text: '/video-next ' + slug })]); })) : []));
  };
  const save = function () {
    const modelChoice = form.value();
    if (workspace) return post(url, { modelChoice: modelChoice }).then(done).catch(fail);
    const chosen = episodes.filter(function (e) { return e.box.checked; }).map(function (e) { return e.slug; });
    const send = function (answers) {
      const body = { modelChoice: modelChoice };
      if (scope === 'series') body.episodes = chosen.map(function (slug) { return Object.assign({ slug: slug }, answers[slug] === undefined ? {} : { regenerate: answers[slug] }); });
      else if (answers[data.slug] !== undefined) body.regenerate = answers[data.slug];
      return post(url, body).then(done).catch(fail);
    };
    return post(url, { modelChoice: modelChoice, preview: true }).then(function (preview) {
      const plans = preview.plans.filter(function (p) { return scope !== 'series' || chosen.indexOf(p.slug) >= 0; });
      const blocked = plans.filter(function (p) { return p.blocked; })[0];
      if (blocked) { fail(new Error(blocked.blocked)); return undefined; }
      const questions = plans.filter(function (p) { return p.shots.length; }).map(question);
      if (!questions.length) return send({});
      const missing = el('p', { class: 'error' });
      const apply = el('button', { class: 'primary', type: 'button', text: t('msApply'), onclick: pending(function () {
        const answers = {};
        questions.forEach(function (q) { answers[q.slug] = q.value(); });
        if (questions.some(function (q) { return q.value() === undefined; })) { missing.textContent = t('msChoose'); return undefined; }
        return send(answers);
      }) });
      show([el('div', { class: 'model-question' }, questions.map(function (q) { return q.node; }).concat([
        missing, el('div', { class: 'form-row' }, [apply, el('button', { class: 'small', type: 'button', text: t('msCancel'), onclick: function () { show([]); } })])
      ]))]);
      return undefined;
    }).catch(fail);
  };

  main.appendChild(el('header', { class: 'project' }, [
    el('h2', { text: workspace ? t('msDefaultsTitle') : data.title }), workspace ? null : el('span', { class: 'chip', text: t('msSettingsTitle') }),
    el('a', { class: 'back-link', href: back, text: '← ' + t('msBackTo') })
  ]));
  main.appendChild(el('p', { class: 'meta', text: t(workspace ? 'msDefaultsHelp' : scope === 'series' ? 'msSeriesHelp' : 'msProjectHelp') }));
  // A changed field makes an open question outdated: it was asked for other models.
  const fields = el('div', { onchange: function () { show([]); } }, [
    form.node,
    episodes.length ? el('div', { class: 'model-episodes' }, [el('h4', { class: 'section-title', text: t('msExistingEpisodes') })].concat(episodes.map(function (e) { return el('label', {}, [e.box, el('span', { text: e.label })]); }))) : null
  ]);
  const node = el('form', { class: 'card form model-settings' }, [fields, el('button', { class: 'primary', type: 'submit', text: t('msSave') }), result]);
  node.onsubmit = pending(save);
  main.appendChild(node);
}

/** Show the model settings: `project` or `series` with a slug, or `workspace` for the default models. */
export function showModelSettings(scope, slug) {
  setLang(null);
  return api('/api/new/options').then(function (options) {
    if (scope === 'workspace') return render(scope, { modelChoice: options.defaultModels }, options);
    return api('/api/production/' + (scope === 'series' ? 'series/' : 'projects/') + encodeURIComponent(slug) + '/models').then(function (data) { render(scope, data, options); });
  }).catch(showError);
}
