import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { ValidationError, boardServesFile } from '@coreslopper/core';
import { SURFACE_CATALOG_ID, SURFACE_FAULT_LIMIT, surfaceCatalog, validateSurface, type SurfaceKind } from '@coreslopper/core/surface';

const A2UI = 'packages/core/src/surface/a2ui/';
const vendored = (file: string) => JSON.parse(readFileSync(`${A2UI}${file}`, 'utf8')) as Record<string, any>;

/** The project's files that exist in these fixtures. */
const EXISTING = new Set([
  'assets/keyframes/s03-a.png',
  'assets/keyframes/s03-b.png',
  'assets/keyframes/s03-c.png',
  'renders/preview-16x9.mp4',
  'state.json',
]);
const files = { owner: 'project' as const, exists: (path: string) => EXISTING.has(path) };

type Component = Record<string, unknown>;
const text = (id: string, value: string): Component => ({ id, component: 'Text', text: value });
const button = (id: string, label: string, name: string): Component[] => [
  { id, component: 'Button', child: `${id}-label`, action: { event: { name, context: { choice: { '@path': '/choice' } } } } },
  text(`${id}-label`, label),
];
const surface = (components: Component[], dataModel: Record<string, unknown> = {}) => [
  { version: '1.0', createSurface: { surfaceId: 'q-look', catalogId: SURFACE_CATALOG_ID, components, dataModel } },
];
const check = (document: unknown, kind: SurfaceKind = 'question') => validateSurface(JSON.stringify(document), kind, files);
const pointers = (document: unknown, kind: SurfaceKind = 'question') => check(document, kind).map((fault) => fault.pointer);

/** A candidate choice of 3 images with a note field and one Button. */
const candidateChoice = () =>
  surface(
    [
      { id: 'root', component: 'Column', children: ['title', 'picker', 'note', 'send'] },
      text('title', 'Which look for shot s03?'),
      {
        id: 'picker',
        component: 'CandidatePicker',
        candidates: ['a', 'b', 'c'].map((key) => ({ id: key, label: `Take ${key}`, file: `assets/keyframes/s03-${key}.png` })),
        value: { '@path': '/choice' },
      },
      { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, variant: 'longText' },
      ...button('send', 'Choose', 'answer'),
    ],
    { choice: '', note: '' },
  );

/** A ChoicePicker question. */
const choicePickerQuestion = () =>
  surface(
    [
      { id: 'root', component: 'Column', children: ['voice', 'ok'] },
      {
        id: 'voice',
        component: 'ChoicePicker',
        label: 'Which voice?',
        options: [
          { label: 'Warm', value: 'warm' },
          { label: 'Bright', value: 'bright' },
        ],
        value: { '@path': '/voice' },
        '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/voice' } } }, message: 'Pick a voice.' }],
      },
      ...button('ok', 'OK', 'answer'),
    ],
    { voice: [] },
  );

/** A text with two Buttons. */
const textWithTwoButtons = () =>
  surface([
    { id: 'root', component: 'Column', children: ['question', 'buttons'] },
    text('question', 'Render the 9:16 version now?'),
    { id: 'buttons', component: 'Row', children: ['yes', 'no'] },
    ...button('yes', 'Yes', 'yes'),
    ...button('no', 'No', 'no'),
  ]);

/** A report with a Video and no Button. */
const reportWithVideo = () =>
  surface([
    { id: 'root', component: 'Column', children: ['summary', 'video'] },
    text('summary', 'The preview is rendered.'),
    { id: 'video', component: 'Video', url: 'renders/preview-16x9.mp4' },
  ]);

/** The components of the first message, to change a fixture in place. */
const componentsOf = (document: ReturnType<typeof surface>) => document[0]!.createSurface.components;
/** Add components and make root the parent of each one that is not another added component's child. */
const addToRoot = (document: ReturnType<typeof surface>, ...components: Component[]) => {
  const list = componentsOf(document);
  const nested = new Set(components.map((component) => component.child));
  (list[0]!.children as string[]).push(...components.map((component) => component.id as string).filter((id) => !nested.has(id)));
  list.push(...components);
  return document;
};
const at = (index: number) => `/0/createSurface/components/${index}`;

describe('surface catalog', () => {
  it('validates against the vendored catalog_definition.json', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    ajv.addSchema(vendored('common_types.json'));
    const validate = ajv.compile(vendored('catalog_definition.json'));
    expect(validate(surfaceCatalog()), JSON.stringify(validate.errors)).toBe(true);
    expect(surfaceCatalog().catalogId).toBe('urn:coreslopper:surface-catalog:1');
  });

  it('takes its Basic Catalog components and the function required unchanged from the vendored Basic Catalog', () => {
    const basic = vendored('basic_catalog.json');
    const catalog = surfaceCatalog() as Record<string, any>;
    const fromBasic = ['Text', 'Row', 'Column', 'Card', 'Divider', 'Image', 'Video', 'AudioPlayer', 'ChoicePicker', 'TextField', 'CheckBox', 'Slider', 'Button'];
    expect(Object.keys(catalog.components).sort()).toEqual([...fromBasic, 'CandidatePicker', 'ShotRef'].sort());
    for (const name of fromBasic) expect(catalog.components[name], name).toEqual(basic.components[name]);
    expect(Object.keys(catalog.functions)).toEqual(['required']);
    expect(catalog.functions.required).toEqual(basic.functions.required);
  });

  it('reads the files of Image, Video and AudioPlayer from the Basic Catalog property names', () => {
    const basic = vendored('basic_catalog.json');
    expect(Object.keys(basic.components.Image.properties)).toContain('url');
    expect(Object.keys(basic.components.Video.properties)).toEqual(expect.arrayContaining(['url', 'posterUrl']));
    expect(Object.keys(basic.components.AudioPlayer.properties)).toContain('url');
  });
});

describe('validateSurface – valid surfaces', () => {
  it('passes a candidate choice of 3 images with a note field and one Button', () => {
    expect(check(candidateChoice())).toEqual([]);
  });

  it('passes a ChoicePicker question', () => {
    expect(check(choicePickerQuestion())).toEqual([]);
  });

  it('passes a text with two Buttons', () => {
    expect(check(textWithTwoButtons())).toEqual([]);
  });

  it('passes a report with a Video and no Button', () => {
    expect(check(reportWithVideo(), 'report')).toEqual([]);
  });

  it('passes a surface whose components and data come in later messages of the same surface', () => {
    const document = [
      { version: '1.0', createSurface: { surfaceId: 'q', catalogId: SURFACE_CATALOG_ID } },
      { version: '1.0', updateComponents: { surfaceId: 'q', components: componentsOf(textWithTwoButtons()) } },
      { version: '1.0', updateDataModel: { surfaceId: 'q', path: '/choice', value: 'yes' } },
    ];
    expect(check(document)).toEqual([]);
  });
});

describe('validateSurface – faults', () => {
  it('refuses the component Tabs', () => {
    const document = addToRoot(textWithTwoButtons(), { id: 'tabs', component: 'Tabs', tabs: [] });
    expect(check(document)).toEqual([{ pointer: `${at(7)}/component`, message: 'The component "Tabs" is not in the surface catalog.' }]);
  });

  it('refuses version 0.9', () => {
    const document = textWithTwoButtons() as Record<string, any>[];
    document[0]!.version = '0.9';
    expect(pointers(document)).toEqual(['/0/version']);
  });

  it('refuses two components with the id root', () => {
    const document = textWithTwoButtons();
    componentsOf(document).push(text('root', 'A second root.'));
    expect(pointers(document)).toEqual([`${at(7)}/id`]);
  });

  it('refuses a child id that does not exist', () => {
    const document = textWithTwoButtons();
    (componentsOf(document)[0]!.children as string[]).push('missing');
    expect(check(document)).toEqual([{ pointer: `${at(0)}/children/2`, message: 'No component has the id "missing".' }]);
  });

  it('refuses 201 components', () => {
    const withTexts = (count: number) =>
      addToRoot(textWithTwoButtons(), ...Array.from({ length: count }, (_, index) => text(`line-${index}`, 'More.'))); // 7 + count
    expect(check(withTexts(193))).toEqual([]);
    const document = withTexts(194);
    expect(componentsOf(document)).toHaveLength(201);
    expect(pointers(document)).toEqual([at(200)]);
  });

  it('refuses 25 media', () => {
    const withStills = (count: number) =>
      addToRoot(reportWithVideo(), ...Array.from({ length: count }, (_, index) => ({ id: `still-${index}`, component: 'Image', url: 'assets/keyframes/s03-a.png' })));
    expect(check(withStills(23), 'report')).toEqual([]);
    expect(pointers(withStills(24), 'report')).toEqual([at(26)]);
  });

  it('refuses a document of 257 KB', () => {
    const document = addToRoot(textWithTwoButtons(), text('long', 'x'.repeat(257 * 1024)));
    expect(pointers(document)).toEqual(['']);
  });

  it('refuses the file https://example.com/a.png', () => {
    const document = addToRoot(reportWithVideo(), { id: 'web', component: 'Image', url: 'https://example.com/a.png' });
    expect(pointers(document, 'report')).toEqual([`${at(3)}/url`]);
  });

  it('refuses the file state.json', () => {
    const document = addToRoot(reportWithVideo(), { id: 'state', component: 'AudioPlayer', url: 'state.json' });
    expect(pointers(document, 'report')).toEqual([`${at(3)}/url`]);
  });

  it('refuses the file ../other/a.png', () => {
    const document = candidateChoice();
    (componentsOf(document)[2]!.candidates as { file: string }[])[1]!.file = '../other/a.png';
    expect(pointers(document)).toEqual([`${at(2)}/candidates/1/file`]);
  });

  it('refuses a file that does not exist', () => {
    const document = addToRoot(reportWithVideo(), { id: 'gone', component: 'Image', url: 'assets/keyframes/missing.png' });
    expect(pointers(document, 'report')).toEqual([`${at(3)}/url`]);
  });

  it('refuses a functionCall other than required', () => {
    const document = addToRoot(textWithTwoButtons(), {
      id: 'open',
      component: 'Button',
      child: 'open-label',
      action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com' } } },
    }, text('open-label', 'Open'));
    expect(pointers(document)).toEqual([`${at(7)}/action/functionCall/@call`]);
  });

  it('refuses a question without an event action', () => {
    const document = reportWithVideo();
    expect(check(document, 'question')).toEqual([
      { pointer: '', message: 'A question needs at least one Button with an event action, so the user can answer.' },
    ]);
  });

  it('refuses a report with an event action', () => {
    const document = addToRoot(reportWithVideo(), ...button('ok', 'OK', 'ok'));
    expect(pointers(document, 'report')).toEqual([`${at(3)}/action/event`]);
  });

  it('returns both faults of a document with two faults', () => {
    const document = addToRoot(textWithTwoButtons(), { id: 'tabs', component: 'Tabs', tabs: [] }) as Record<string, any>[];
    document[0]!.version = '0.9';
    expect(pointers(document)).toEqual(['/0/version', `${at(7)}/component`]);
  });

  it('reports a schema fault at the place, without the alternatives the schema tried', () => {
    const document = textWithTwoButtons();
    delete componentsOf(document)[1]!.text;
    componentsOf(document)[2]!.justify = 'middle';
    expect(pointers(document)).toEqual([`${at(1)}/text`, `${at(2)}/justify`]);
    const button = textWithTwoButtons();
    delete componentsOf(button)[3]!.child;
    componentsOf(button)[3]!.variant = 'loud';
    // Without its child, the Button's label is no longer reachable from root.
    expect(pointers(button)).toEqual([at(4), `${at(3)}/child`, `${at(3)}/variant`]);
  });

  it('refuses what is not a surface document', () => {
    expect(validateSurface('{', 'question', files).map((fault) => fault.pointer)).toEqual(['']);
    expect(pointers({ version: '1.0' })).toEqual(['']);
    expect(pointers([])).toEqual(['']);
    const deleting = [...textWithTwoButtons(), { version: '1.0', deleteSurface: { surfaceId: 'q-look' } }];
    expect(pointers(deleting)).toEqual(['/1/deleteSurface']);
    const second = [...textWithTwoButtons(), ...surface([text('root', 'Again')])];
    expect(pointers(second)).toContain('/1/createSurface');
  });

  it('refuses a message for another surface, another catalog, a template child list and a cycle', () => {
    const other = [...textWithTwoButtons(), { version: '1.0', updateDataModel: { surfaceId: 'elsewhere', value: {} } }];
    expect(pointers(other)).toEqual(['/1/updateDataModel/surfaceId']);
    const basic = textWithTwoButtons();
    (basic[0]!.createSurface as Record<string, unknown>).catalogId = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
    expect(pointers(basic)).toEqual(['/0/createSurface/catalogId']);
    const template = textWithTwoButtons();
    componentsOf(template)[2]!.children = { componentId: 'yes', path: '/items' };
    expect(pointers(template)).toContain(`${at(2)}/children`);
    const cycle = textWithTwoButtons();
    (componentsOf(cycle)[2]!.children as string[]).push('root');
    expect(pointers(cycle)).toEqual([`${at(2)}/children/2`]);
  });

  it('refuses a file given as a data binding and two candidates with one id', () => {
    const bound = addToRoot(reportWithVideo(), { id: 'bound', component: 'Image', url: { '@path': '/file' } });
    expect(pointers(bound, 'report')).toEqual([`${at(3)}/url`]);
    const twice = candidateChoice();
    (componentsOf(twice)[2]!.candidates as { id: string }[])[2]!.id = 'a';
    expect(pointers(twice)).toEqual([`${at(2)}/candidates/2/id`]);
  });
});

describe('validateSurface – review round 1', () => {
  const chain = (count: number) =>
    surface([
      ...Array.from({ length: count }, (_, index) => ({ id: index === 0 ? 'root' : `c${index}`, component: 'Column', children: [`c${index + 1}`] })),
      text(`c${count}`, 'End.'),
    ]);

  it('returns one fault for a too deeply nested property and does not throw', () => {
    const document = JSON.stringify(addToRoot(textWithTwoButtons(), { id: 'deep', component: 'Text', text: 'DEEP' }));
    const nested = `${'['.repeat(5000)}"x"${']'.repeat(5000)}`;
    const faults = validateSurface(document.replace('"DEEP"', nested), 'question', files);
    expect(faults).toHaveLength(1);
    expect(faults[0]!.pointer.startsWith(`${at(7)}/text/0/0`)).toBe(true);
    expect(faults[0]!.message).toContain('deeper than 32 levels');
  });

  it('returns only the size fault for a 300 KB chain of Columns, without throwing', () => {
    const document = chain(6000);
    expect(JSON.stringify(document).length).toBeGreaterThan(300 * 1024);
    expect(pointers(document, 'report')).toEqual(['']);
  });

  it('stops after the component limit, before the tree checks', () => {
    expect(pointers(chain(250), 'report')).toEqual([at(200)]);
  });

  it('refuses a question whose only event Button root does not reach', () => {
    const document = surface([text('root', 'Which take?'), ...button('orphan', 'Answer', 'answer')]);
    expect(check(document)).toEqual([
      { pointer: at(1), message: 'The component "orphan" is not reachable from root.' },
      { pointer: at(2), message: 'The component "orphan-label" is not reachable from root.' },
      { pointer: '', message: 'A question needs at least one Button with an event action, so the user can answer.' },
    ]);
  });

  it('refuses a child listed twice and a component with two parents', () => {
    const twice = textWithTwoButtons();
    (componentsOf(twice)[2]!.children as string[]).push('yes');
    expect(check(twice)).toEqual([{ pointer: `${at(2)}/children/2`, message: 'The component "yes" already has a parent; a surface is a tree.' }]);
    const shared = textWithTwoButtons();
    (componentsOf(shared)[0]!.children as string[]).push('yes');
    expect(pointers(shared)).toEqual([`${at(2)}/children/0`]);
  });

  it('reports a schema fault beside a catalog fault in one component', () => {
    const document = addToRoot(reportWithVideo(), { id: 'web', component: 'Image', url: 'https://example.com/a.png', evil: 1 });
    expect(pointers(document, 'report')).toEqual([`${at(3)}/url`, `${at(3)}/evil`]);
  });

  it('refuses a file with a control character', () => {
    const document = addToRoot(reportWithVideo(), { id: 'nul', component: 'Image', url: 'assets/keyframes/s03-a.png\u0000' });
    expect(check(document, 'report')).toEqual([
      { pointer: `${at(3)}/url`, message: `"assets/keyframes/s03-a.png\u0000" is not a path relative to the project; a surface shows the project's own files, never a URL.` },
    ]);
  });

  it('refuses a Video poster that is a URL', () => {
    const document = reportWithVideo();
    componentsOf(document)[2]!.posterUrl = 'https://example.com/poster.png';
    expect(pointers(document, 'report')).toEqual([`${at(2)}/posterUrl`]);
  });

  it('throws a ValidationError for a kind that is neither question nor report', () => {
    expect(() => validateSurface(JSON.stringify(reportWithVideo()), 'bogus' as SurfaceKind, files)).toThrow(ValidationError);
  });

  it('applies the served-file rule itself: state.json is refused even when it exists', () => {
    const document = addToRoot(reportWithVideo(), { id: 'state', component: 'Image', url: 'state.json' });
    expect(check(document, 'report')).toEqual([{ pointer: `${at(3)}/url`, message: '"state.json" is not a file the board serves for this project.' }]);
    const series = validateSurface(JSON.stringify(reportWithVideo()), 'report', { owner: 'series', exists: () => true });
    expect(series).toEqual([{ pointer: `${at(2)}/url`, message: '"renders/preview-16x9.mp4" is not a file the board serves for this series.' }]);
  });
});

describe('validateSurface – review round 2', () => {
  it('returns 50 944 wrong children entries within a second, as 100 faults and a count of the rest', () => {
    const ids = Array.from({ length: 199 }, (_, index) => `c${index}`);
    const columns = ids.map((id) => ({ id, component: 'Column', children: Array.from({ length: 256 }, () => 0) }));
    const started = performance.now();
    const faults = check(surface([{ id: 'root', component: 'Column', children: ids }, ...columns]), 'report');
    expect(performance.now() - started).toBeLessThan(1000);
    expect(faults).toHaveLength(SURFACE_FAULT_LIMIT + 1);
    expect(faults[0]!.pointer).toBe(`${at(1)}/children/0`);
    expect(faults.at(-1)).toEqual({ pointer: '', message: `And ${199 * 256 - SURFACE_FAULT_LIMIT} more faults.` });
  });

  it('returns a document fault and a schema fault side by side', () => {
    const document = surface([{ id: 'root', component: 'Column', children: ['note'] }, { ...text('note', 'Look.'), evil: 1 }]);
    expect(pointers(document)).toEqual(['', `${at(1)}/evil`]);
  });

  it('reports the schema faults of a component that root does not reach', () => {
    const document = textWithTwoButtons();
    componentsOf(document).push({ ...text('lost', 'Lost.'), evil: 1 });
    expect(pointers(document)).toEqual([at(7), `${at(7)}/evil`]);
  });

  it('throws a ValidationError for an owner that is neither project nor series', () => {
    const owner = 'bogus' as 'project';
    expect(() => validateSurface(JSON.stringify(reportWithVideo()), 'report', { owner, exists: () => true })).toThrow(ValidationError);
  });

  it('names root listed as a child for what it is', () => {
    const document = textWithTwoButtons();
    (componentsOf(document)[2]!.children as string[]).push('root');
    expect(check(document)).toEqual([{ pointer: `${at(2)}/children/2`, message: 'root is the top of the surface; it cannot be a child.' }]);
  });
});

describe('validateSurface – review round 3', () => {
  it('refuses 100 000 numbers as components with one fault at the list, within a second', () => {
    const started = performance.now();
    const faults = check(surface(Array.from({ length: 100_000 }, () => 1 as unknown as Component)));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(faults).toEqual([{ pointer: '/0/createSurface/components', message: "The list has 100000 items; a surface's lists hold at most 256." }]);
  });

  it('refuses a TextField with 8 000 failing checks with one fault at the list, within a second', () => {
    const field = { id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/name' }, '@checks': Array.from({ length: 8000 }, () => 5) };
    const started = performance.now();
    const faults = check(addToRoot(textWithTwoButtons(), field));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(pointers(addToRoot(textWithTwoButtons(), field))).toEqual([`${at(7)}/@checks`]);
    expect(faults[0]!.message).toBe("The list has 8000 items; a surface's lists hold at most 256.");
  });

  it('checks 199 TextFields with 256 failing checks each within a second', () => {
    const ids = Array.from({ length: 199 }, (_, index) => `t${index}`);
    const fields = ids.map((id) => ({ id, component: 'TextField', label: 'x', value: { '@path': '/x' }, '@checks': Array.from({ length: 256 }, () => 5) }));
    const started = performance.now();
    const faults = check(surface([{ id: 'root', component: 'Column', children: ids }, ...fields]), 'report');
    expect(performance.now() - started).toBeLessThan(1000);
    expect(faults).toHaveLength(SURFACE_FAULT_LIMIT + 1);
  });

  it("returns a report Button's fault beside its event's schema faults", () => {
    const document = surface([{ id: 'root', component: 'Button', child: 'label', action: { event: { context: 5 } } }, text('label', 'OK')]);
    expect(pointers(document, 'report')).toEqual([`${at(0)}/action/event`, `${at(0)}/action/event/name`, `${at(0)}/action/event/context`]);
  });

  it("returns a second createSurface's fault beside its schema faults", () => {
    const document = [...textWithTwoButtons(), { version: '1.0', createSurface: { surfaceId: 'q-look', evil: 1 } }];
    expect(pointers(document)).toEqual(['/1/createSurface', '/1/createSurface/evil']);
  });
});

describe('validateSurface – review round 4', () => {
  const field = (extra: Component) => ({ id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/name' }, ...extra });
  const askWith = (action: unknown) => {
    const document = textWithTwoButtons();
    componentsOf(document)[3]!.action = action;
    return document;
  };

  it('refuses an event context with 19 000 keys with one fault at the object, within a second', () => {
    const context = Object.fromEntries(Array.from({ length: 19_000 }, (_, index) => [`k${index}`, null]));
    const started = performance.now();
    const faults = check(askWith({ event: { name: 'yes', context } }));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(faults).toEqual([{ pointer: `${at(3)}/action/event/context`, message: "The object has 19000 properties; a surface's objects hold at most 256." }]);
  });

  it('reports a data binding, a function call and its args against the alternative they name', () => {
    expect(pointers(addToRoot(textWithTwoButtons(), field({ value: { '@path': '/name', evil: 1 } })))).toEqual([`${at(7)}/value/evil`]);
    const condition = (value: Component) => field({ '@checks': [{ condition: value }] });
    expect(pointers(addToRoot(textWithTwoButtons(), condition({ '@call': 'required', args: { value: { '@path': '/name' } }, evil: 1 })))).toEqual([
      `${at(7)}/@checks/0/condition/evil`,
    ]);
    expect(pointers(addToRoot(textWithTwoButtons(), condition({ '@call': 'required', args: { value: 1, evil: 1 } })))).toEqual([
      `${at(7)}/@checks/0/condition/args/evil`,
    ]);
  });

  it('reports an action that names no alternative, or two, with one fault at the action', () => {
    const fault = { pointer: `${at(3)}/action`, message: 'Does not match the A2UI 1.0 schema: none of the forms allowed here fits.' };
    expect(check(askWith({ evil: 1 }))).toEqual([fault]);
    expect(check(askWith({ event: { name: 'yes' }, functionCall: {} }))).toEqual([fault]);
  });

  it('reports a surplus property beside a deeper fault of the same component', () => {
    const document = addToRoot(textWithTwoButtons(), { id: 'odd', component: 'Text', text: 5, evil: 1 });
    expect(pointers(document)).toEqual([`${at(7)}/text`, `${at(7)}/evil`]);
  });
});

describe('validateSurface – review round 5', () => {
  const unfit = (pointer: string) => ({ pointer, message: 'Does not match the A2UI 1.0 schema: none of the forms allowed here fits.' });
  const withAction = (action: unknown) => {
    const document = textWithTwoButtons();
    componentsOf(document)[3]!.action = action;
    return document;
  };

  it('refuses a marker that names an alternative the place does not offer', () => {
    const odd = (component: Component) => check(addToRoot(textWithTwoButtons(), component));
    expect(odd({ id: 'odd', component: 'Text', text: { event: { name: 'x' } } })).toEqual([unfit(`${at(7)}/text`)]);
    expect(odd({ id: 'odd', component: 'Text', text: { functionCall: { '@call': 'required', args: { value: 1 } } } })).toEqual([unfit(`${at(7)}/text`)]);
    expect(odd({ id: 'odd', component: 'CheckBox', label: 'Sure?', value: { event: { name: 'x' } } })).toEqual([unfit(`${at(7)}/value`)]);
    expect(check(withAction({ '@path': '/a' }))).toEqual([unfit(`${at(3)}/action`)]);
    expect(check(withAction({ '@call': 'required', args: { value: 1 } }))).toEqual([unfit(`${at(3)}/action`)]);
    expect(check(withAction({ event: { name: 'yes', userMessage: { event: { name: 'x' } } } }))).toEqual([unfit(`${at(3)}/action/event/userMessage`)]);
    const condition = { id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/name' }, '@checks': [{ condition: { event: { name: 'x' } } }] };
    expect(odd(condition)).toEqual([unfit(`${at(7)}/@checks/0/condition`)]);
  });

  it("reports a function call action's arguments against the function it names", () => {
    expect(pointers(withAction({ functionCall: { '@call': 'required', args: {} } }))).toEqual([`${at(3)}/action/functionCall/args/value`]);
    expect(pointers(withAction({ functionCall: { '@call': 'required', args: { value: 1, evil: 1 } } }))).toEqual([
      `${at(3)}/action/functionCall/args/evil`,
    ]);
  });

  it('refuses an object that names no alternative with one fault at its place', () => {
    const document = addToRoot(textWithTwoButtons(), { id: 'odd', component: 'Text', text: { args: { value: 1 } } });
    expect(check(document)).toEqual([unfit(`${at(7)}/text`)]);
  });

  it('checks 50 Buttons with 256 wrong data bindings each within a second', () => {
    const context = Object.fromEntries(Array.from({ length: 256 }, (_, index) => [`k${index}`, { '@path': 5 }]));
    const buttons = Array.from({ length: 50 }, (_, index) => [
      { id: `b${index}`, component: 'Button', child: `l${index}`, action: { event: { name: 'a', context } } },
      text(`l${index}`, 'OK'),
    ]).flat();
    const document = surface([{ id: 'root', component: 'Column', children: buttons.filter((_, index) => index % 2 === 0).map((button) => button.id) }, ...buttons]);
    expect(JSON.stringify(document).length).toBeGreaterThan(230 * 1024);
    const started = performance.now();
    const faults = check(document);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(faults).toHaveLength(SURFACE_FAULT_LIMIT + 1);
    expect(faults[0]!.pointer).toBe(`${at(1)}/action/event/context/k0/@path`);
  });
});

describe('boardServesFile', () => {
  it('serves the media folders and documents of a project, never project.yaml, state.json, a dot file or ..', () => {
    for (const path of ['renders/a.mp4', 'review/notes.md', 'assets/x.png', 'characters/a/sheet.png', 'brief.md', 'script.yaml']) {
      expect(boardServesFile('project', path), path).toBe(true);
    }
    for (const path of ['project.yaml', 'state.json', 'assets/.cache/x', '.env', 'renders/../state.json', 'bible.md']) {
      expect(boardServesFile('project', path), path).toBe(false);
    }
  });

  it('serves a series canon its folders and bible.md', () => {
    expect(boardServesFile('series', 'bible.md')).toBe(true);
    expect(boardServesFile('series', 'series.yaml')).toBe(false);
    expect(boardServesFile('series', 'renders/a.mp4')).toBe(false);
  });

  it('serves only the preview and depth videos of assets/blockouts, nothing else in that folder', () => {
    for (const path of ['assets/blockouts/shot-004.preview.mp4', 'assets/blockouts/shot-004.depth.mp4']) {
      expect(boardServesFile('project', path), path).toBe(true);
    }
    for (const path of [
      'assets/blockouts/shot-004.json',
      'assets/blockouts/shot-004.render.json',
      'assets/blockouts/shot-004.pose.mp4',
      'assets/blockouts/shot-004.txt',
      'assets/blockouts/other.preview.mp4',
      'assets/blockouts/shot-04.preview.mp4',
      'assets/blockouts/nested/shot-004.preview.mp4',
      'assets/blockouts/../project.yaml',
    ]) {
      expect(boardServesFile('project', path), path).toBe(false);
    }
  });
});
