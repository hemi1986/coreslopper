import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { boardServesFile } from '@coreslopper/core';
import { SURFACE_CATALOG_ID, surfaceCatalog, validateSurface, type SurfaceKind } from '@coreslopper/core/surface';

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
const servesFile = (path: string) => boardServesFile('project', path) && EXISTING.has(path);

type Component = Record<string, unknown>;
const text = (id: string, value: string): Component => ({ id, component: 'Text', text: value });
const button = (id: string, label: string, name: string): Component[] => [
  { id, component: 'Button', child: `${id}-label`, action: { event: { name, context: { choice: { '@path': '/choice' } } } } },
  text(`${id}-label`, label),
];
const surface = (components: Component[], dataModel: Record<string, unknown> = {}) => [
  { version: '1.0', createSurface: { surfaceId: 'q-look', catalogId: SURFACE_CATALOG_ID, components, dataModel } },
];
const check = (document: unknown, kind: SurfaceKind = 'question') => validateSurface(JSON.stringify(document), kind, servesFile);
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
const addToRoot = (document: ReturnType<typeof surface>, ...components: Component[]) => {
  const list = componentsOf(document);
  (list[0]!.children as string[]).push(...components.map((component) => component.id as string));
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
      child: 'yes-label',
      action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com' } } },
    });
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
    expect(pointers(document)).toEqual([at(1), `${at(2)}/justify`]);
  });

  it('refuses what is not a surface document', () => {
    expect(validateSurface('{', 'question', servesFile).map((fault) => fault.pointer)).toEqual(['']);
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
});
