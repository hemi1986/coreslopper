// The model catalog in the board (ADR 0062): what the wizard and the shot modal offer per group and operation, and
// which model an operation runs on for a choice. `catalog` is the server's `boardCatalog`: { models, groups, primary,
// local }. The order of resolution is the one of resolveOperation in packages/core/src/models.ts; the server checks
// every choice again when it writes it.
import { addStrings, el, t } from './lib.js';

addStrings({
  de: {
    groupNames: { image: 'Bilder', video: 'Video', lipsync: 'Lip-Sync', audio: 'Audio' },
    operationNames: {
      text_to_image: 'Text zu Bild', image_edit: 'Bild-Edit', character_sheet: 'Character-Sheet', background_removal: 'Freistellen',
      text_to_video: 'Text zu Video', image_to_video: 'Bild zu Video', first_last_frame: 'Erstes/letztes Bild zu Video',
      reference_to_video: 'Referenzen zu Video', video_upscale: 'Video-Upscale', video_ripple: 'Ripple-Edit (Clip aus einem bearbeiteten Frame)', lipsync: 'Lip-Sync',
      voice: 'Sprache (Stimme klonen)', voice_design: 'Sprache (Stimme entwerfen)', sfx: 'Sound', music: 'Musik'
    },
    perOperation: 'Pro Operation', automatic: function (label) { return 'automatisch: ' + label; },
    noOperation: 'kein Modell', viaDefault: 'Standard des Anbieters', viaLocal: 'lokal, weil der Anbieter es nicht kann',
    perUnit: { image: '/Bild', second: '/s', request: '/Clip' }, free: { local: 'lokal – kostenlos', rented: 'Miet-GPU – pro Clip kostenlos', mock: 'Mock – kostenlos' }, noPrice: 'ohne Preis',
    rent: function (usd, seconds) { return 'Miete ≈ $' + usd + ' pro ' + seconds + '-s-Clip'; }
  },
  en: {
    groupNames: { image: 'Images', video: 'Video', lipsync: 'Lip-sync', audio: 'Audio' },
    operationNames: {
      text_to_image: 'Text to image', image_edit: 'Image edit', character_sheet: 'Character sheet', background_removal: 'Background removal',
      text_to_video: 'Text to video', image_to_video: 'Image to video', first_last_frame: 'First/last frame to video',
      reference_to_video: 'References to video', video_upscale: 'Video upscale', video_ripple: 'Ripple edit (clip from an edited frame)', lipsync: 'Lip-sync',
      voice: 'Speech (voice clone)', voice_design: 'Speech (voice design)', sfx: 'Sound', music: 'Music'
    },
    perOperation: 'Per operation', automatic: function (label) { return 'automatic: ' + label; },
    noOperation: 'no model', viaDefault: 'provider default', viaLocal: 'local, the provider cannot do it',
    perUnit: { image: '/image', second: '/s', request: '/clip' }, free: { local: 'local – free', rented: 'rented GPU – free per clip', mock: 'mock – free' }, noPrice: 'no price',
    rent: function (usd, seconds) { return 'rent ≈ $' + usd + ' per ' + seconds + ' s clip'; }
  }
});

export const GROUPS = ['image', 'video', 'lipsync', 'audio'];

/** The models of a provider that do an operation of the group, the group default first. */
export function groupModels(catalog, group, provider) {
  const ops = catalog.groups[group];
  const own = catalog.models.filter(function (m) { return m.provider === provider && ops.some(function (op) { return m.operations[op]; }); });
  const preset = groupDefault(catalog, group, provider);
  return preset ? [preset].concat(own.filter(function (m) { return m !== preset; })) : own;
}

/** Providers that have a model of the group. */
export function groupProviders(catalog, group) {
  const seen = [];
  groupModelsAll(catalog, group).forEach(function (m) { if (seen.indexOf(m.provider) < 0) seen.push(m.provider); });
  return seen;
}
function groupModelsAll(catalog, group) {
  const ops = catalog.groups[group];
  return catalog.models.filter(function (m) { return ops.some(function (op) { return m.operations[op]; }); });
}

export function defaultAt(catalog, provider, op) {
  return catalog.models.filter(function (m) { return m.provider === provider && m.operations[op] && m.operations[op].default; })[0];
}
export function groupDefault(catalog, group, provider) {
  const primary = defaultAt(catalog, provider, catalog.primary[group]);
  if (primary) return primary;
  const ops = catalog.groups[group];
  for (let i = 0; i < ops.length; i++) { const m = defaultAt(catalog, provider, ops[i]); if (m) return m; }
  return undefined;
}
/** The preset a pick of a model without one runs on. */
export function defaultPreset(model) {
  return Object.keys(model.presets || {}).filter(function (name) { return model.presets[name].default; })[0];
}
/** The preset an earlier id of a model stands for (`aliases`), if `id` is one. */
export function aliasPreset(catalog, provider, id) {
  const model = catalog.models.filter(function (m) { return m.provider === provider && m.aliases && m.aliases[id] !== undefined; })[0];
  return model ? model.aliases[id] : undefined;
}
/**
 * What a model select offers for a list of models: one option per model, and for a model with presets one per
 * preset, its default first. The value is the id, with a tab and the preset for a preset; `pickOf` reads it back.
 */
export function modelOptions(models, op, catalog) {
  const out = [];
  models.forEach(function (m) {
    const names = Object.keys(m.presets || {});
    if (!names.length) { out.push({ value: m.id, text: modelLabel(m, op, catalog) }); return; }
    const first = defaultPreset(m);
    (first ? [first] : []).concat(names.filter(function (name) { return name !== first; })).forEach(function (name) {
      out.push({ value: m.id + '\t' + name, text: modelLabel(m, op, catalog, name) });
    });
  });
  return out;
}
/** The pick a model select's value stands for. */
export function pickOf(provider, value) {
  const parts = value.split('\t');
  return parts[1] ? { provider: provider, model: parts[0], preset: parts[1] } : { provider: provider, model: parts[0] };
}
/** The value a pick has in a model select. */
export function valueOf(catalog, pick) {
  const model = findModel(catalog, pick.provider, pick.model);
  const preset = pick.preset || aliasPreset(catalog, pick.provider, pick.model) || (model && defaultPreset(model));
  return model && preset ? model.id + '\t' + preset : model ? model.id : pick.model;
}
/**
 * A pick's model: by id, by an earlier id of it (`aliases`), else by a slug one of its operations sends (picks
 * written before ADR 0062).
 */
export function findModel(catalog, provider, id, op) {
  const own = catalog.models.filter(function (m) { return m.provider === provider; });
  const byId = own.filter(function (m) { return m.id === id; })[0];
  if (byId) return byId;
  const byAlias = own.filter(function (m) { return m.aliases && m.aliases[id] !== undefined; })[0];
  if (byAlias) return byAlias;
  const bySlug = own.filter(function (m) { return Object.keys(m.operations).some(function (k) { return m.operations[k].model === id; }); });
  return (op ? bySlug.filter(function (m) { return m.operations[op] && m.operations[op].model === id; })[0] : undefined) || bySlug[0];
}
export function groupOf(catalog, op) {
  return GROUPS.filter(function (g) { return catalog.groups[g].indexOf(op) >= 0; })[0];
}

/**
 * The model an operation runs on: the operation's own pick, the group's pick when its model does it, that
 * provider's default, the local default. `choices` are model choices from the most to the least specific (a shot's,
 * then the project's); `providers` maps a group to its provider when no choice names one.
 */
export function resolve(catalog, op, choices, providers) {
  const group = groupOf(catalog, op);
  let fallback;
  for (let i = 0; i < choices.length; i++) {
    const choice = choices[i] || {};
    const picks = [op !== 'lipsync' ? choice[op] : undefined, choice[group]];
    for (let j = 0; j < picks.length; j++) {
      const pick = picks[j];
      if (!pick) continue;
      const model = findModel(catalog, pick.provider, pick.model, op);
      if (model && model.operations[op]) {
        return { provider: pick.provider, model: model, via: 'pick', preset: pick.preset || aliasPreset(catalog, pick.provider, pick.model) || defaultPreset(model) };
      }
      if (j === 1 && !fallback) fallback = pick.provider;
    }
  }
  const provider = fallback || providers[group];
  const preset = defaultAt(catalog, provider, op);
  if (preset) return { provider: provider, model: preset, via: 'default', preset: defaultPreset(preset) };
  const local = defaultAt(catalog, catalog.local, op);
  if (local) return { provider: catalog.local, model: local, via: 'local', preset: defaultPreset(local) };
  return undefined;
}

/**
 * "Label – price" of a model for an operation (its primary operation when none is given). A provider the table of the
 * catalog (`catalog.providers`) marks as free per generation shows what it is, by its kind, instead of a price; a vast
 * model shows its rent per clip from the bench: the rental carries it, not the project budget (ADR 0059).
 */
export function modelLabel(model, op, catalog, preset) {
  const base = priceLabel(model, op, catalog, preset);
  const hint = preset && model.presets[preset].hint ? model.presets[preset].hint : model.hint;
  return hint ? base + ' · ' + hint : base;
}
/** A model's name, with its preset's: "MiniMax H3 Max · quality". */
export function presetLabel(model, preset) {
  return preset && model.presets && model.presets[preset] ? model.label + ' · ' + model.presets[preset].label : model.label;
}
function priceLabel(model, op, catalog, preset) {
  const entry = model.operations[op] || model.operations[Object.keys(model.operations)[0]];
  const facts = catalog.providers.filter(function (p) { return p.name === model.provider; })[0];
  const label = presetLabel(model, preset);
  if (facts && facts.hosting === 'rented' && entry && entry.rent) return label + ' – ' + t('rent')(entry.rent.usd.toFixed(2), entry.rent.clipSeconds);
  if (facts && facts.freePerGeneration) return label + ' – ' + t('free')[facts.hosting];
  if (!entry || !entry.pricing) return label + ' – ' + t('noPrice');
  return label + ' – $' + entry.pricing.usd + t('perUnit')[entry.pricing.unit];
}

/** A resolution as text: "provider · label (why)". */
export function resolutionLabel(resolution) {
  if (!resolution) return t('noOperation');
  const why = resolution.via === 'default' ? ' (' + t('viaDefault') + ')' : resolution.via === 'local' ? ' (' + t('viaLocal') + ')' : '';
  return resolution.provider + ' · ' + presetLabel(resolution.model, resolution.preset) + why;
}

/**
 * The per-operation rows of a group: each operation with a select whose first option is "automatic: <what it
 * resolves to>" and then every model of any provider that does it. `current()` gives the group's pick; `base()`
 * the choices under it (the project's, for a shot). `value()` gives the operation picks the user set.
 */
export function operationRows(catalog, group, current, base, providers, initial) {
  const rows = catalog.groups[group].map(function (op) {
    const select = el('select', { class: 'text', 'data-operation': op });
    const others = catalog.models.filter(function (m) { return m.operations[op]; });
    const refresh = function () {
      const keep = select.value;
      select.innerHTML = '';
      const choice = {};
      const pick = current();
      if (pick) choice[group] = pick;
      select.appendChild(el('option', { value: '', text: t('automatic')(resolutionLabel(resolve(catalog, op, [choice].concat(base()), providers()))) }));
      others.forEach(function (m) {
        modelOptions([m], op, catalog).forEach(function (o) { select.appendChild(el('option', { value: m.provider + '\n' + o.value, text: m.provider + ' · ' + o.text })); });
      });
      select.value = keep;
    };
    refresh();
    if (initial && initial[op]) select.value = initial[op].provider + '\n' + valueOf(catalog, initial[op]);
    return { op: op, select: select, refresh: refresh, node: el('label', { class: 'form-field' }, [el('span', { text: t('operationNames')[op] }), select]) };
  });
  return {
    node: el('details', { class: 'model-operations', 'data-group': group }, [el('summary', { text: t('perOperation') })].concat(rows.map(function (r) { return r.node; }))),
    refresh: function () { rows.forEach(function (r) { r.refresh(); }); },
    value: function () {
      const picks = {};
      rows.forEach(function (r) {
        if (!r.select.value) return;
        const parts = r.select.value.split('\n');
        picks[r.op] = pickOf(parts[0], parts[1]);
      });
      return picks;
    }
  };
}
