// The surface rules exist twice (ADR 0069, ST-163): in the board's page renderer packages/cli/src/board/surface.js,
// which enables a Button, and in core's packages/core/src/surface-model.ts, which checks an answer before the board
// writes it. The board is build-free, so the page cannot import core. These cases run both on the same surface and
// data and expect the same result, so the page never offers an answer the board refuses, or the reverse.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  failingSurfaceChecks,
  resolveSurfaceValue,
  surfaceActions,
  surfaceComponents,
} from '../packages/core/src/surface-model.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface Page {
  surfaceModel(messages: unknown[]): unknown;
  failingChecks(model: unknown): { id: string; name: string }[];
  resolve(value: unknown, data: unknown): unknown;
  renderSurface(messages: unknown[], options: unknown): FakeElement;
}
let page: Page;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  page = (await import('../packages/cli/src/board/surface.js')) as Page;
});

const CATALOG = 'urn:coreslopper:surface-catalog:1';
/** A surface document: createSurface with the components and the data, then any further messages. */
const surface = (components: unknown[], data: Record<string, unknown> = {}, more: unknown[] = []): unknown[] => [
  { version: '1.0', createSurface: { surfaceId: 'x', catalogId: CATALOG, components, dataModel: data } },
  ...more,
];
const required = (path: string, message?: string) => ({ condition: { '@call': 'required', args: { value: { '@path': path } } }, ...(message ? { message } : {}) });
const button = (id: string, extra: Record<string, unknown> = {}) => [
  { id, component: 'Button', child: `${id}-label`, action: { event: { name: id } }, ...extra },
  { id: `${id}-label`, component: 'Text', text: id },
];
const column = (...children: string[]) => ({ id: 'root', component: 'Column', children });

/** Each case: a surface document and the data the checks read (the surface's own data model). */
const checkCases: [string, unknown[]][] = [
  ['an input named by its label', surface([column('note', 'go'), { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, '@checks': [required('/note')] }, ...button('go')], { note: '' })],
  ['an input named by its check\'s message', surface([column('note'), { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, '@checks': [required('/note', 'A note')] }])],
  ['a label bound to the data', surface([column('note'), { id: 'note', component: 'TextField', label: { '@path': '/what' }, value: { '@path': '/note' }, '@checks': [required('/note')] }], { what: 'Your note' })],
  ['an input without a label, by its data', surface([column('note'), { id: 'note', component: 'TextField', value: { '@path': '/a~1b' }, '@checks': [required('/a~1b')] }])],
  ['a Button check, by the input bound to the checked value', surface([column('voice', 'go'), { id: 'voice', component: 'ChoicePicker', label: 'Voice', options: [{ label: 'A', value: 'a' }], value: { '@path': '/voice' } }, ...button('go', { '@checks': [required('/voice')] })])],
  ['a Button check with no input bound to its value, by its data', surface([column('go'), ...button('go', { '@checks': [required('/mood')] })])],
  ['a Button check on a literal, by the Button', surface([column('go'), ...button('go', { '@checks': [{ condition: false }] })])],
  ['a check whose condition reads a result object', surface([column('a', 'b'), ...button('a', { '@checks': [{ condition: { '@path': '/bad' }, message: 'Bad' }] }), ...button('b', { '@checks': [{ condition: { '@path': '/good' }, message: 'Good' }] })], { bad: { valid: false }, good: { valid: true } })],
  ['an unknown function call passes', surface([column('go'), ...button('go', { '@checks': [{ condition: { '@call': 'email', args: { value: '' } }, message: 'Mail' }] })])],
  ['given values: zero, false, an object; not given: an empty list', surface([column('go'), ...button('go', { '@checks': [required('/zero', 'Zero'), required('/no', 'No'), required('/object', 'Object'), required('/list', 'List')] })], { zero: 0, no: false, object: {}, list: [] })],
  ['a component root does not reach is not checked', surface([column('go'), ...button('go'), { id: 'lost', component: 'TextField', label: 'Lost', value: { '@path': '/lost' }, '@checks': [required('/lost')] }])],
  ['nested rows and cards in drawing order, a shared child once', surface([
    column('row', 'card', 'row'),
    { id: 'row', component: 'Row', children: ['one', 'two'] },
    { id: 'card', component: 'Card', child: 'three' },
    { id: 'one', component: 'TextField', label: 'One', value: { '@path': '/one' }, '@checks': [required('/one')] },
    { id: 'two', component: 'TextField', label: 'Two', value: { '@path': '/two' }, '@checks': [required('/two')] },
    { id: 'three', component: 'TextField', label: 'Three', value: { '@path': '/three' }, '@checks': [required('/three')] },
  ])],
  ['a later updateComponents replaces a component', surface(
    [column('note'), { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, '@checks': [required('/note')] }],
    {},
    [{ version: '1.0', updateComponents: { surfaceId: 'x', components: [{ id: 'note', component: 'TextField', label: 'Renamed', value: { '@path': '/note' }, '@checks': [required('/note')] }] } }],
  )],
];

/** The data of a case's surface document. */
const dataOf = (messages: unknown[]) => (messages[0] as { createSurface: { dataModel: Record<string, unknown> } }).createSurface.dataModel;

describe('the surface rules: page and board agree', () => {
  it.each(checkCases)('the failing required checks and their names: %s', (_name, messages) => {
    const onPage = page.failingChecks(page.surfaceModel(messages));
    expect(failingSurfaceChecks(surfaceComponents(messages), dataOf(messages))).toEqual(onPage);
  });

  it('the checks named in each case are the expected ones', () => {
    // An independent anchor for the parity above: both could be wrong alike.
    const names = Object.fromEntries(checkCases.map(([name, messages]) => [name, failingSurfaceChecks(surfaceComponents(messages), dataOf(messages)).map((check) => check.name)]));
    expect(names).toEqual({
      'an input named by its label': ['Note'],
      'an input named by its check\'s message': ['A note'],
      'a label bound to the data': ['Your note'],
      'an input without a label, by its data': ['a~1b'],
      'a Button check, by the input bound to the checked value': ['Voice'],
      'a Button check with no input bound to its value, by its data': ['mood'],
      'a Button check on a literal, by the Button': ['go'],
      'a check whose condition reads a result object': ['Bad'],
      'an unknown function call passes': [],
      'given values: zero, false, an object; not given: an empty list': ['List'],
      'a component root does not reach is not checked': [],
      'nested rows and cards in drawing order, a shared child once': ['One', 'Two', 'Three'],
      'a later updateComponents replaces a component': ['Renamed'],
    });
  });

  const actionCases: [string, unknown[]][] = [
    ['Buttons in rows and cards, in drawing order', surface([
      column('row', 'card'),
      { id: 'row', component: 'Row', children: ['keep', 'skip'] },
      { id: 'card', component: 'Card', child: 'later' },
      ...button('keep'), ...button('skip'), ...button('later'),
    ])],
    ['a Button root does not reach, and one with a local function call', surface([
      column('go', 'local'),
      ...button('go'),
      { id: 'local', component: 'Button', child: 'local-label', action: { functionCall: { call: 'openUrl', args: {} } } },
      { id: 'local-label', component: 'Text', text: 'local' },
      ...button('lost'),
    ])],
    ['a Button renamed by updateComponents, disabled by a check', surface(
      [column('go'), ...button('go', { '@checks': [required('/note')] })],
      {},
      [{ version: '1.0', updateComponents: { surfaceId: 'x', components: [{ id: 'go', component: 'Button', child: 'go-label', action: { event: { name: 'renamed' } } }] } }],
    )],
  ];

  it.each(actionCases)('the actions a click sends: %s', (_name, messages) => {
    const sent: string[] = [];
    const view = page.renderSurface(messages, { file: (path: string) => path, onAction: (action: { name: string }) => { sent.push(action.name); } });
    for (const node of view.all().filter((e) => e.tagName === 'BUTTON')) {
      // Every Button the page wires, enabled or not.
      node.disabled = false;
      node.fire('click');
    }
    expect(surfaceActions(surfaceComponents(messages)).map((action) => action.name)).toEqual(sent);
  });

  const values: [string, unknown][] = [
    ['a literal text', 'calm'],
    ['a literal number', 7],
    ['a literal list', ['a', 'b']],
    ['a binding', { '@path': '/candidate' }],
    ['a nested binding with escapes', { '@path': '/deep/a~1b/c~0d' }],
    ['a binding to nothing', { '@path': '/missing/value' }],
    ['a binding to the whole data', { '@path': '/' }],
    ['a binding through an inherited property', { '@path': '/candidate/constructor' }],
    ['required of a given value', { '@call': 'required', args: { value: { '@path': '/candidate' } } }],
    ['required of an empty list', { '@call': 'required', args: { value: { '@path': '/empty' } } }],
    ['an unknown function call', { '@call': 'email', args: { value: 'x' } }],
  ];
  const data = { candidate: 'b', empty: [], deep: { 'a/b': { 'c~d': 'found' } } };

  it.each(values)('a context value resolved at the click: %s', (_name, value) => {
    expect(resolveSurfaceValue(value, data)).toEqual(page.resolve(value, data));
  });
});
