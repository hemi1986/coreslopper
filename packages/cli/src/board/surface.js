// The surface renderer (ADR 0069, ST-162): draws a board question's A2UI 1.0 surface – one createSurface, then its
// updateComponents and updateDataModel – from the surface catalog (packages/core/src/surface/surface-catalog.json).
// It builds DOM nodes, never HTML: the surface's texts are the agent's and are shown as written. Inputs are bound to
// the surface's data in the page; a Button is disabled while a `required` check of its surface fails and names the
// input; a click on a Button with an event action hands it to `options.onAction`. Media are the project's files on the board's file routes and players; a click on an image opens it large.
// The server checked the surface with validateSurface before the page gets it.
import { addStrings, el, t } from './lib.js';

addStrings({
  de: { surfaceMissing: function (names) { return 'Fehlt: ' + names.join(', '); }, surfaceShot: 'Shot', surfaceClose: 'Schließen' },
  en: { surfaceMissing: function (names) { return 'Missing: ' + names.join(', '); }, surfaceShot: 'Shot', surfaceClose: 'Close' },
});

function isObject(value) { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function isBinding(value) { return isObject(value) && typeof value['@path'] === 'string'; }
function isCall(value) { return isObject(value) && typeof value['@call'] === 'string'; }

/** The keys of a JSON pointer ("/a/b" → ["a", "b"]; "" and "/" are the whole data). */
function keys(pointer) {
  if (!pointer || pointer === '/') return [];
  return pointer.replace(/^\//, '').split('/').map(function (part) { return part.replace(/~1/g, '/').replace(/~0/g, '~'); });
}

/** The value at a JSON pointer in `data`; undefined when there is none. */
export function valueAt(data, pointer) {
  return keys(pointer).reduce(function (value, key) {
    return value !== null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
  }, data);
}

/** Keys a write never goes through: they reach an object's prototype instead of the data. */
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];

/**
 * `data` with `value` at the pointer, creating objects on the way; null removes the key. Returns the new root. A
 * pointer through `__proto__`, `constructor` or `prototype` writes nothing, and only the data's own properties are
 * walked, so an agent's surface never reaches a prototype of the page.
 */
export function setValueAt(data, pointer, value) {
  const path = keys(pointer);
  if (path.length === 0) return isObject(value) ? value : {};
  const root = isObject(data) ? data : {};
  if (path.some(function (key) { return UNSAFE_KEYS.indexOf(key) >= 0; })) return root;
  let node = root;
  path.slice(0, -1).forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(node, key) || node[key] === null || typeof node[key] !== 'object') node[key] = {};
    node = node[key];
  });
  const last = path[path.length - 1];
  if (value === null) delete node[last];
  else node[last] = value;
  return root;
}

/** The surface's components by id and its data, after every message in order; a later component replaces one with its id. */
export function surfaceModel(messages) {
  // No prototype: a component id such as "constructor" or "__proto__" is only an id.
  const components = Object.create(null);
  let data = {};
  (Array.isArray(messages) ? messages : []).forEach(function (message) {
    if (!isObject(message)) return;
    const body = message.createSurface || message.updateComponents || message.updateDataModel;
    if (!isObject(body)) return;
    if (Array.isArray(body.components)) body.components.forEach(function (component) { if (isObject(component) && typeof component.id === 'string') components[component.id] = component; });
    if (message.createSurface && isObject(body.dataModel)) data = JSON.parse(JSON.stringify(body.dataModel));
    if (message.updateDataModel) data = setValueAt(data, body.path, body.value === undefined ? null : JSON.parse(JSON.stringify(body.value)));
  });
  return { components: components, data: data };
}

/** Whether a value counts as given for `required`: not null, undefined, an empty string or an empty list. */
function given(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string' || Array.isArray(value)) return value.length > 0;
  return true;
}

/** A dynamic value: a literal, a data binding, or the function `required` (true when its value is given). */
export function resolve(value, data) {
  if (isBinding(value)) return valueAt(data, value['@path']);
  if (isCall(value)) return value['@call'] === 'required' ? given(resolve(value.args && value.args.value, data)) : undefined;
  return value;
}

/** The ids of the components root reaches, in drawing order. */
function reachable(components) {
  const order = [], seen = Object.create(null);
  const visit = function (id) {
    if (seen[id] || !components[id]) return;
    seen[id] = true;
    order.push(id);
    const component = components[id];
    if (typeof component.child === 'string') visit(component.child);
    if (Array.isArray(component.children)) component.children.forEach(visit);
  };
  visit('root');
  return order;
}

/** What a check's condition says about the data: a boolean, or a result object's `valid`. */
function passes(condition, data) {
  const result = resolve(condition, data);
  if (isObject(result) && 'valid' in result) return result.valid === true;
  return result === undefined && isCall(condition) ? true : Boolean(result);
}

/** The text an input is named by: its label, else the data it is bound to. */
function inputName(component, data) {
  const label = component && component.label !== undefined ? resolve(component.label, data) : undefined;
  if (typeof label === 'string' && label) return label;
  return isBinding(component && component.value) ? component.value['@path'].replace(/^\//, '') : component ? component.id : '';
}

/**
 * The checks of the surface that fail on its data, each with the name of its input: the check's own message, else the
 * label of the input that carries it, else that of the input bound to the value the check reads.
 */
export function failingChecks(model) {
  const failing = [];
  const ids = reachable(model.components);
  ids.forEach(function (id) {
    const component = model.components[id];
    (Array.isArray(component['@checks']) ? component['@checks'] : []).forEach(function (check) {
      if (!isObject(check) || passes(check.condition, model.data)) return;
      let name = typeof check.message === 'string' && check.message ? check.message : '';
      if (!name && component.component !== 'Button') name = inputName(component, model.data);
      if (!name) {
        const read = isCall(check.condition) && check.condition.args ? check.condition.args.value : check.condition;
        const bound = isBinding(read) ? ids.map(function (other) { return model.components[other]; }).filter(function (other) {
          return isBinding(other.value) && other.value['@path'] === read['@path'];
        })[0] : undefined;
        name = bound ? inputName(bound, model.data) : isBinding(read) ? read['@path'].replace(/^\//, '') : id;
      }
      failing.push({ id: id, name: name });
    });
  });
  return failing;
}

const IMAGE = /\.(png|jpe?g|webp|gif|svg)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;
const AUDIO = /\.(wav|mp3|m4a|aac|ogg|oga|flac|opus)$/i;

/** Show an image large over the page; a click or Escape closes it. */
export function openLarge(src, alt) {
  const close = function () { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = function (event) { if (event.key === 'Escape') close(); };
  const overlay = el('div', { class: 'surface-large', role: 'dialog', 'aria-modal': 'true', 'aria-label': alt || src, onclick: close }, [
    el('img', { src: src, alt: alt || '' }),
    el('button', { class: 'small', type: 'button', text: t('surfaceClose'), onclick: close }),
  ]);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  return overlay;
}

/** A file of the project in the board's player: an image that opens large, a video or an audio player. */
function mediaNode(url, label, options) {
  if (IMAGE.test(url)) return el('img', { class: 'surface-image', src: options.file(url), alt: label || '', loading: 'lazy', onclick: function () { options.openLarge(options.file(url), label); } });
  if (VIDEO.test(url)) return el('video', { src: options.file(url), controls: true, preload: 'metadata' });
  if (AUDIO.test(url)) return el('audio', { src: options.file(url), controls: true, preload: 'metadata' });
  return el('a', { href: options.file(url), target: '_blank', rel: 'noopener', text: label || url });
}

/**
 * Draw a surface document. `options.file(path)` is the board's address of a project file, `options.shot(id)` the
 * address of a shot on the contact sheet (or null), `options.name` keeps the radio groups of two surfaces apart, and
 * `options.openLarge(src, alt)` shows an image large (default: openLarge). `options.onAction({ name, data, label }, click)`
 * gets a click on a Button that sends an event to the agent: its name, a copy of the surface's data and its label.
 * `options.keep` (an object, one per question) carries what the user typed and chose into the next drawing of the same
 * surface: a drawing starts from the data the last one ended with (G12, ST-166).
 */
export function renderSurface(messages, options) {
  const opts = Object.assign({ shot: function () { return null; }, name: 'surface', openLarge: openLarge }, options);
  const model = surfaceModel(messages);
  if (opts.keep) {
    if (opts.keep.read) model.data = opts.keep.read();
    opts.keep.read = function () { return model.data; };
  }
  const updates = [];
  const changed = function () { updates.forEach(function (update) { update(); }); };
  const set = function (binding, value) {
    if (!isBinding(binding)) return;
    model.data = setValueAt(model.data, binding['@path'], value);
    changed();
  };
  const text = function (value) {
    const node = document.createTextNode('');
    const draw = function () { const shown = resolve(value, model.data); node.data = shown === undefined || shown === null ? '' : String(shown); };
    draw();
    if (isBinding(value)) updates.push(draw);
    return node;
  };
  const drawn = Object.create(null);
  const weighted = function (attrs, component) {
    if (typeof component.weight === 'number') attrs.style = 'flex-grow:' + component.weight;
    return attrs;
  };

  function draw(id) {
    const component = model.components[id];
    if (!component || drawn[id]) return null;
    drawn[id] = true;
    const kind = component.component;
    const children = function () { return (Array.isArray(component.children) ? component.children : []).map(draw); };
    switch (kind) {
      case 'Text':
        return el('span', weighted({ class: 'surface-text ' + (component.variant === 'caption' ? 'caption' : 'body') }, component), [text(component.text)]);
      case 'Row':
      case 'Column':
        return el('div', weighted({ class: 'surface-' + kind.toLowerCase() + ' justify-' + (component.justify || 'start') + ' align-' + (component.align || 'stretch') }, component), children());
      case 'Card':
        return el('div', weighted({ class: 'surface-card' }, component), [draw(component.child)]);
      case 'Divider':
        return el(component.axis === 'vertical' ? 'span' : 'hr', weighted({ class: 'surface-divider ' + (component.axis === 'vertical' ? 'vertical' : 'horizontal') }, component));
      case 'Image': {
        const url = resolve(component.url, model.data), alt = resolve(component.description, model.data);
        const image = mediaNode(String(url), typeof alt === 'string' ? alt : '', opts);
        image.className = 'surface-image ' + (component.variant || 'mediumFeature') + ' fit-' + (component.fit || 'fill');
        return el('figure', weighted({ class: 'surface-media' }, component), [image]);
      }
      case 'Video': {
        const poster = resolve(component.posterUrl, model.data);
        return el('figure', weighted({ class: 'surface-media' }, component), [el('video', { src: opts.file(String(resolve(component.url, model.data))), poster: poster ? opts.file(String(poster)) : null, controls: true, preload: 'metadata' })]);
      }
      case 'AudioPlayer': {
        const description = resolve(component.description, model.data);
        return el('figure', weighted({ class: 'surface-media' }, component), [
          description ? el('figcaption', { text: String(description) }) : null,
          el('audio', { src: opts.file(String(resolve(component.url, model.data))), controls: true, preload: 'metadata' }),
        ]);
      }
      case 'TextField': return textField(component);
      case 'CheckBox': {
        const input = el('input', { type: 'checkbox', checked: resolve(component.value, model.data) === true, onchange: function () { set(component.value, input.checked); } });
        return el('label', weighted({ class: 'surface-field check' }, component), [input, ' ', text(component.label)]);
      }
      case 'Slider': {
        const min = typeof component.min === 'number' ? component.min : 0, max = component.max;
        const current = resolve(component.value, model.data);
        const input = el('input', { type: 'range', min: min, max: max, step: component.steps ? (max - min) / component.steps : 'any', value: typeof current === 'number' ? current : min, oninput: function () { set(component.value, Number(input.value)); } });
        return el('label', weighted({ class: 'surface-field' }, component), [component.label !== undefined ? el('span', {}, [text(component.label)]) : null, input]);
      }
      case 'ChoicePicker': return choicePicker(component);
      case 'CandidatePicker': return candidatePicker(component);
      case 'ShotRef': {
        const href = opts.shot(component.shot);
        const label = t('surfaceShot') + ' ' + component.shot;
        return href ? el('a', weighted({ class: 'surface-shot', href: href, text: label }, component)) : el('span', weighted({ class: 'surface-shot', text: label }, component));
      }
      case 'Button': return button(component);
      default: return null;
    }
  }

  function textField(component) {
    const variant = component.variant || 'shortText';
    const current = resolve(component.value, model.data);
    const value = current === undefined || current === null ? '' : String(current);
    const input = variant === 'longText'
      ? el('textarea', { rows: 3, text: value })
      : el('input', { type: variant === 'number' ? 'number' : variant === 'obscured' ? 'password' : 'text', value: value });
    const placeholder = resolve(component.placeholder, model.data);
    if (typeof placeholder === 'string') input.setAttribute('placeholder', placeholder);
    input.addEventListener('input', function () {
      set(component.value, variant === 'number' ? (input.value === '' || isNaN(Number(input.value)) ? '' : Number(input.value)) : input.value);
    });
    return el('label', weighted({ class: 'surface-field' }, component), [el('span', {}, [text(component.label)]), input]);
  }

  function choicePicker(component) {
    const multiple = component.variant === 'multipleSelection';
    const group = opts.name + '-' + component.id;
    const chosen = function () { const value = resolve(component.value, model.data); return Array.isArray(value) ? value.slice() : []; };
    const options = (component.options || []).map(function (option) {
      const input = el('input', { type: multiple ? 'checkbox' : 'radio', name: group, value: option.value, checked: chosen().indexOf(option.value) >= 0 });
      input.addEventListener('change', function () {
        let next = chosen();
        if (!multiple) next = input.checked ? [option.value] : [];
        else if (input.checked && next.indexOf(option.value) < 0) next.push(option.value);
        else if (!input.checked) next = next.filter(function (value) { return value !== option.value; });
        set(component.value, next);
      });
      return el('label', { class: 'surface-option' }, [input, ' ', text(option.label)]);
    });
    const filter = component.filterable ? el('input', { type: 'search', class: 'surface-filter', oninput: function () {
      const wanted = filter.value.toLowerCase();
      options.forEach(function (option) { option.hidden = option.textContent.toLowerCase().indexOf(wanted) < 0; });
    } }) : null;
    return el('fieldset', weighted({ class: 'surface-choices ' + (component.displayStyle === 'chips' ? 'chips' : 'checkbox') }, component), [
      component.label !== undefined ? el('legend', {}, [text(component.label)]) : null, filter,
    ].concat(options));
  }

  function candidatePicker(component) {
    const multiple = component.multiple === true;
    const group = opts.name + '-' + component.id;
    const chosen = function () {
      const value = resolve(component.value, model.data);
      return Array.isArray(value) ? value.slice() : typeof value === 'string' && value ? [value] : [];
    };
    return el('fieldset', weighted({ class: 'surface-candidates' }, component), (component.candidates || []).map(function (candidate) {
      const input = el('input', { type: multiple ? 'checkbox' : 'radio', name: group, value: candidate.id, checked: chosen().indexOf(candidate.id) >= 0 });
      input.addEventListener('change', function () {
        if (!multiple) { if (input.checked) set(component.value, candidate.id); return; }
        let next = chosen().filter(function (id) { return id !== candidate.id; });
        if (input.checked) next = next.concat([candidate.id]);
        set(component.value, next);
      });
      return el('div', { class: 'surface-candidate' }, [
        mediaNode(candidate.file, candidate.label, opts),
        el('label', {}, [input, ' ' + candidate.label]),
        candidate.caption ? el('span', { class: 'sub', text: candidate.caption }) : null,
      ]);
    }));
  }

  function button(component) {
    const node = el('button', { type: 'button', class: component.variant === 'primary' ? 'primary' : component.variant === 'borderless' ? 'borderless' : '' }, [draw(component.child)]);
    const event = isObject(component.action) && isObject(component.action.event) ? component.action.event : null;
    // A click sends the action to the agent with the data as it stands, and the Button's label as the user read it.
    if (event && typeof event.name === 'string' && opts.onAction) {
      node.addEventListener('click', function (click) {
        if (node.disabled) return;
        const sent = opts.onAction({ name: event.name, data: JSON.parse(JSON.stringify(model.data)), label: node.textContent }, click);
        // Whoever sent it enables the Button again when the answer comes back; the checks decide whether it may be.
        if (sent && typeof sent.then === 'function') sent.then(update, update);
        return sent;
      });
    }
    const missing = el('span', { class: 'surface-missing', role: 'status' });
    const update = function () {
      const names = failingChecks(model).map(function (check) { return check.name; }).filter(function (name, index, all) { return all.indexOf(name) === index; });
      node.disabled = names.length > 0;
      if (names.length) node.setAttribute('aria-disabled', 'true'); else node.removeAttribute('aria-disabled');
      missing.textContent = names.length ? t('surfaceMissing')(names) : '';
    };
    updates.push(update);
    update();
    return el('span', weighted({ class: 'surface-action' }, component), [node, missing]);
  }

  return el('div', { class: 'surface' }, [draw('root')]);
}
