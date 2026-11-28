// The vast GPU in the board (ST-077, G9 amended, G11): the chip at the right of the top bar, its panel with the one
// action, and the notice on the production page of a vast project. The status is loaded on the first load and on
// Refresh only; nothing here polls. Rent GPU streams its own progress as the answer to the click, and the chip
// changes on the next Refresh.
import { addStrings, el, pending, post, t } from './lib.js';

addStrings({
  de: {
    gpuLabel: 'GPU', gpuPrice: 'Preis', gpuRunning: 'Laufzeit', gpuCost: 'Kosten bisher', gpuIdleLeft: 'Leerlauf übrig',
    gpuRent: 'GPU mieten', gpuShutDown: 'Herunterfahren', gpuNotReady: 'Keine vast-GPU ist bereit',
    gpuWaiting: function (n) { return (n === 1 ? '1 vast-Element wartet' : n + ' vast-Elemente warten') + '. Trotzdem herunterfahren?'; },
    gpuUnknown: 'vast.ai war nicht erreichbar', gpuIsShutDown: 'Die GPU ist heruntergefahren. Aktualisieren, um den Chip zu erneuern.',
    gpuNone: 'Es war keine vast-GPU aktiv.', gpuRefreshHint: 'Aktualisieren, um den Chip zu erneuern.',
    gpuBootOverdue: 'Nach 20 Minuten nicht bereit, und kein gpu up wartet darauf: herunterfahren.'
  },
  en: {
    gpuLabel: 'GPU', gpuPrice: 'Price', gpuRunning: 'Running', gpuCost: 'Cost so far', gpuIdleLeft: 'Idle time left',
    gpuRent: 'Rent GPU', gpuShutDown: 'Shut down', gpuNotReady: 'No vast GPU is ready',
    gpuWaiting: function (n) { return (n === 1 ? '1 vast item is' : n + ' vast items are') + ' waiting. Shut down anyway?'; },
    gpuUnknown: 'vast.ai could not be asked', gpuIsShutDown: 'The GPU is shut down. Refresh to update the chip.',
    gpuNone: 'No vast GPU was active.', gpuRefreshHint: 'Refresh to update the chip.',
    gpuBootOverdue: 'Not ready after 20 minutes, and no gpu up is waiting for it: shut it down.'
  },
});

let current = null;

/** Load the status (on the first load and on Refresh); a failed request shows as an unknown state. */
export function loadGpu() {
  return fetch('/api/gpu').then(function (res) {
    return res.json().then(function (body) { if (!res.ok) throw new Error(body.error || res.statusText); return body; });
  }).then(function (status) { current = status; return status; }, function (error) {
    current = { shown: true, state: 'off', chip: 'vast GPU: unknown', error: error.message, waiting: 0 };
    return current;
  });
}

/** The status the last load or Refresh read. */
export function gpuStatus() { return current; }

function usd(value) { return '$' + value.toFixed(2); }

function row(label, value) {
  return value === undefined || value === null ? null : el('div', { class: 'gpu-row' }, [el('span', { class: 'sub', text: label }), el('span', { text: value })]);
}

/** Rent GPU: post, then show each streamed step in `log` until the stream ends. */
export function rentGpu(log) {
  log.innerHTML = '';
  const say = function (text, error) { log.appendChild(el('li', error ? { class: 'error', text: text } : { text: text })); };
  return fetch('/api/gpu/up', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(function (res) {
    if (!res.ok || !res.body) {
      return res.json().catch(function () { return {}; }).then(function (body) { say(body.error || res.statusText, true); });
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const take = function (line) {
      if (!line.trim()) return;
      let message;
      try { message = JSON.parse(line); } catch (error) { return; }
      if (message.error) say(message.error, true);
      else say(message.text || message.step);
      if (message.step === 'ready') say(t('gpuRefreshHint'));
    };
    const next = function () {
      return reader.read().then(function (chunk) {
        if (chunk.done) { take(buffer); return; }
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        lines.forEach(take);
        return next();
      });
    };
    return next();
  });
}

/** Shut down: asks first when vast items are generating or pending, naming how many. */
export function shutDownGpu(status, log) {
  if (status.waiting > 0 && !window.confirm(t('gpuWaiting')(status.waiting))) return undefined;
  return post('/api/gpu/down').then(function (result) {
    log.innerHTML = '';
    // Some rentals could not be shut down: the error first, then what was.
    if (result.error) log.appendChild(el('li', { class: 'error', text: result.error }));
    const done = result.shutDown || [];
    done.filter(function (entry) { return !entry.recorded; }).forEach(function (entry) { log.appendChild(el('li', { class: 'error', text: entry.error })); });
    if (done.length) log.appendChild(el('li', { text: t('gpuIsShutDown') }));
    else if (!result.error) log.appendChild(el('li', { text: t('gpuNone') }));
  }, function (error) {
    log.innerHTML = '';
    log.appendChild(el('li', { class: 'error', text: error.message }));
  });
}

function gpuPanel(status) {
  const log = el('ul', { class: 'gpu-log', 'aria-live': 'polite' });
  const rows = [
    row(t('gpuLabel'), status.gpu),
    row(t('gpuPrice'), status.hourlyPrice !== undefined ? usd(status.hourlyPrice) + '/h' : undefined),
    row(t('gpuRunning'), status.running),
    row(t('gpuCost'), status.costSoFar !== undefined ? usd(status.costSoFar) : undefined),
    row(t('gpuIdleLeft'), status.idleLeft),
  ];
  let action = null;
  if (status.missingKey) action = el('p', { class: 'error', text: status.missingKey });
  else if (status.error) action = el('p', { class: 'error', text: t('gpuUnknown') + ': ' + status.error });
  else if (status.state === 'off') action = el('button', { class: 'primary gpu-rent', text: t('gpuRent'), onclick: pending(function () { return rentGpu(log); }) });
  else if (status.state === 'ready' || status.bootOverdue) action = el('button', { class: 'small gpu-down', text: t('gpuShutDown'), onclick: pending(function () { return shutDownGpu(status, log); }) });
  const overdue = status.bootOverdue ? el('p', { class: 'error', text: t('gpuBootOverdue') }) : null;
  return el('div', { class: 'gpu-panel', id: 'gpu-panel', hidden: true }, rows.concat([overdue, action, log]));
}

/** The chip and its panel, or nothing without a key and without a vast project. */
export function gpuChip(status) {
  if (!status || !status.shown) return null;
  const panel = gpuPanel(status);
  const chip = el('button', { class: 'small gpu-chip ' + status.state, 'aria-expanded': 'false', 'aria-controls': 'gpu-panel', text: status.chip });
  chip.addEventListener('click', function () {
    const open = panel.hidden;
    panel.hidden = !open;
    chip.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  return el('span', { class: 'gpu' }, [chip, panel]);
}

/**
 * The notice on the production page of a project whose video provider is vast, while no rental is ready. It offers
 * Rent GPU only while the GPU is off; while a rental starts or stops, the state is unknown or the key is missing, it
 * says so without the button.
 */
export function gpuNotice(project, status) {
  if (!project || !project.vast || !status || (status.state === 'ready' && !status.error)) return null;
  const rentable = status.state === 'off' && !status.error && !status.missingKey;
  const log = el('ul', { class: 'gpu-log', 'aria-live': 'polite' });
  const detail = status.missingKey ? el('span', { class: 'error', text: status.missingKey })
    : status.error ? el('span', { class: 'error', text: t('gpuUnknown') + ': ' + status.error })
    : !rentable ? el('span', { class: 'sub', text: status.chip }) : null;
  return el('div', { class: 'card gpu-notice' }, [
    el('strong', { text: t('gpuNotReady') }),
    ' ',
    rentable ? el('button', { class: 'primary gpu-rent', text: t('gpuRent'), onclick: pending(function () { return rentGpu(log); }) }) : detail,
    log,
  ]);
}
