// The "Models" fields every production shares: the wizards (wizard.js) and the settings of a production that exists
// (model-settings.js). Each group is a provider and a catalog model, each operation changeable on its own (ADR 0062).
import { addStrings, el, t } from './lib.js';
import { GROUPS, findModel, groupModels, modelOptions, operationRows, pickOf, valueOf } from './models.js';

addStrings({
  de: {
    models: 'Modelle', modelProvider: 'Anbieter', modelModel: 'Modell', noModel: '(kein Modell in config/models.yaml)',
    basicGroup: { video: 'Basic-Video', lipsync: 'Basic-Lip-Sync' }, hardGroup: { video: 'Hard-Video', lipsync: 'Hard-Lip-Sync' },
    hardSame: '– wie Basic –', hardHelp: 'Shots, die das Storyboard als schwer markiert (schnelle Bewegung, viele Personen, kleine Gesichter), laufen auf dem Hard-Modell; ohne Hard-Modell auf dem Basic-Modell.',
    modelsHelp: 'Pro Gruppe ein Anbieter und ein Modell. Was das Modell nicht kann, übernimmt der Standard des Anbieters (sonst lokal); unter „Pro Operation“ siehst und änderst du jede einzelne.',
    providerVast: 'vast – MiniMax H3 auf vast.ai',
    noKey: '(kein Zugang in .env)'
  },
  en: {
    models: 'Models', modelProvider: 'Provider', modelModel: 'Model', noModel: '(no model in config/models.yaml)',
    basicGroup: { video: 'Basic video', lipsync: 'Basic lip-sync' }, hardGroup: { video: 'Hard video', lipsync: 'Hard lip-sync' },
    hardSame: '– same as basic –', hardHelp: 'Shots the storyboard marks hard (fast motion, many people, small faces) run on the hard model; without one they run on the basic model.',
    modelsHelp: 'One provider and one model per group. What the model cannot do runs on the provider’s default (else locally); “Per operation” shows and changes each one.',
    providerVast: 'vast – MiniMax H3 on vast.ai',
    noKey: '(no access in .env)'
  }
});

export function field(label, input, hint) { return el('label', { class: 'form-field' }, [el('span', { text: label }), input, hint ? el('span', { class: 'sub', text: hint }) : null]); }
export function select(values, labels, selected) {
  return el('select', { class: 'text' }, values.map(function (v, i) { return el('option', { value: v, selected: v === selected ? true : undefined, text: labels[i] }); }));
}
/**
 * The providers of a model group, from the provider table the server sends with the catalog (`opts.models.providers`,
 * mock first; `opts` are the wizard options). Clips also run on `vast`, MiniMax H3 on a rented vast.ai GPU (ADR 0059), never preselected.
 */
export function providersFor(opts, group) {
  return opts.models.providers.filter(function (p) { return p.groups.indexOf(group) >= 0; }).map(function (p) { return p.name; });
}
/** The first cloud provider the workspace has a key for, else the mock: the wizard's preselected provider. */
export function bestProvider(opts) {
  const ready = opts.models.providers.filter(function (p) { return p.hosting === 'cloud' && opts.providers[p.name]; })[0];
  return ready ? ready.name : 'mock';
}
/** The preselected provider for clips: the local one when the workspace has it set up, else the best cloud one. */
export function videoDefaultProvider(opts) {
  const local = opts.models.local;
  return opts.providers[local] ? local : bestProvider(opts);
}
const PROVIDER_LABELS = { vast: 'providerVast' };
function providerSelect(options, kinds, selected) {
  return select(kinds, kinds.map(function (k) { return (PROVIDER_LABELS[k] ? t(PROVIDER_LABELS[k]) : k) + (options.providers[k] === false ? ' ' + t('noKey') : ''); }), selected);
}
/**
 * The "Models" field group (ADR 0062): Images, Video, Lip-sync, Audio – each a provider and a catalog model, and under
 * "Per operation" what every operation of the group runs on, each changeable. `value()` is the `modelChoice` the
 * routes take: the four group picks plus the operations the user set. `options` are the wizard options; `initial` is the
 * model choice to start from (a production's, a series', the workspace's defaults), else the best providers' defaults.
 */
export function modelsForm(options, initial) {
  const catalog = options.models;
  const start = initial || {};
  // The lip-sync group is one operation, so its pick is the group's: its row starts on "automatic".
  const startOperations = Object.assign({}, start, { lipsync: undefined });
  const imageDefault = bestProvider(options), videoDefault = videoDefaultProvider(options);
  const defaults = { image: imageDefault, video: videoDefault, lipsync: options.lipsyncDefaults[videoDefault] || videoDefault, audio: options.providers[options.models.local] === false ? 'mock' : options.models.local };
  const allowed = { image: providersFor(options, 'image'), video: providersFor(options, 'video'), lipsync: providersFor(options, 'lipsync'), audio: providersFor(options, 'audio') };
  // Filled below; the operation rows read every group's provider through providersNow.
  let groups = [];
  groups = GROUPS.map(function (group) {
    // Only providers the catalog has a model of this group at.
    const offered = allowed[group].filter(function (k) { return groupModels(catalog, group, k).length; });
    const wanted = start[group] && offered.indexOf(start[group].provider) >= 0 ? start[group].provider : defaults[group];
    const provider = providerSelect(options, offered, offered.indexOf(wanted) >= 0 ? wanted : offered[0]);
    const model = el('select', { class: 'text', 'data-group': group });
    const entry = { group: group, provider: provider, model: model };
    entry.pick = function () { return model.value ? pickOf(provider.value, model.value) : undefined; };
    entry.operations = operationRows(catalog, group, entry.pick, function () { return []; }, providersNow, startOperations);
    const fill = function () {
      const models = groupModels(catalog, group, provider.value);
      model.innerHTML = '';
      if (!models.length) model.appendChild(el('option', { value: '', text: t('noModel') }));
      const offers = modelOptions(models, catalog.primary[group], catalog);
      offers.forEach(function (o) { model.appendChild(el('option', { value: o.value, text: o.text })); });
      // The provider's default for the group is preselected, on its default preset.
      if (offers[0]) model.value = offers[0].value;
      model.disabled = !models.length;
    };
    provider.onchange = function () { fill(); entry.operations.refresh(); };
    model.onchange = function () { entry.operations.refresh(); };
    fill();
    choose(model, provider, start[group]);
    entry.node = el('div', { class: 'model-group' }, [
      el('div', { class: 'form-row' }, [field(((t('basicGroup') || {})[group] || t('groupNames')[group]) + ' – ' + t('modelProvider'), provider), field(t('modelModel'), model)]),
      entry.operations.node
    ]);
    if (group === 'video' || group === 'lipsync') entry.hard = hardPicker(group, offered, entry);
    return entry;
  });
  /** The optional hard pick of a group: a provider and a model, or "same as basic" (no pick). */
  function hardPicker(group, offered, basic) {
    const own = start[group + '_hard'];
    const provider = providerSelect(options, offered, own && offered.indexOf(own.provider) >= 0 ? own.provider : basic.provider.value);
    const model = el('select', { class: 'text', 'data-group': group + '_hard' });
    const fill = function () {
      model.innerHTML = '';
      model.appendChild(el('option', { value: '', text: t('hardSame') }));
      modelOptions(groupModels(catalog, group, provider.value), catalog.primary[group], catalog).forEach(function (o) { model.appendChild(el('option', { value: o.value, text: o.text })); });
      model.value = '';
    };
    provider.onchange = fill;
    fill();
    choose(model, provider, start[group + '_hard']);
    return {
      node: el('div', { class: 'form-row hard-pick' }, [field(t('hardGroup')[group] + ' – ' + t('modelProvider'), provider), field(t('modelModel'), model)]),
      pick: function () { return model.value ? pickOf(provider.value, model.value) : undefined; }
    };
  }
  /** Select a pick's model when the provider still offers it. */
  function choose(model, provider, pick) {
    if (!pick || provider.value !== pick.provider) return;
    const value = valueOf(catalog, pick);
    const known = findModel(catalog, pick.provider, pick.model);
    if (known && modelOptions([known], undefined, catalog).some(function (o) { return o.value === value; })) model.value = value;
  }
  function providersNow() {
    const out = {};
    groups.forEach(function (g) { out[g.group] = g.provider.value; });
    return out;
  }
  groups.forEach(function (g) { g.operations.refresh(); });
  return {
    node: el('div', {}, [el('h4', { class: 'section-title', text: t('models') }), el('p', { class: 'meta', text: t('modelsHelp') })].concat(groups.map(function (g) {
      return g.hard ? el('div', {}, [g.node, g.hard.node, el('p', { class: 'meta', text: t('hardHelp') })]) : g.node;
    }))),
    value: function () {
      const choice = {};
      groups.forEach(function (g) {
        const pick = g.pick();
        if (pick) choice[g.group] = pick;
        const hard = g.hard && g.hard.pick();
        if (hard) choice[g.group + '_hard'] = hard;
        Object.assign(choice, g.operations.value());
      });
      // A pick the user did not touch stays as it is written: with its own settings, which the form does not show.
      Object.keys(choice).forEach(function (key) {
        const before = start[key];
        if (before && before.provider === choice[key].provider && valueOf(catalog, before) === valueOf(catalog, choice[key])) choice[key] = before;
      });
      return choice;
    }
  };
}
