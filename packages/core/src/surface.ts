/**
 * Surfaces (ADR 0069): what a board question or an agent report shows, as an A2UI 1.0 document. A surface document
 * is a JSON array of agent-to-renderer messages – one `createSurface`, then `updateComponents` and
 * `updateDataModel` of the same surface – built from the surface catalog only.
 *
 * `validateSurface` is the one check for every writer and reader of a surface. It uses the A2UI 1.0 JSON Schemas
 * vendored in `surface/a2ui/` (SOURCE.md) and adds the board's own rules: one surface with one root, references
 * that resolve, the limits, and media that are files the board serves for the project.
 */
import { readFileSync } from 'node:fs';
import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';

/** The surface catalog's id; a surface, component or function call may name no other catalog. */
export const SURFACE_CATALOG_ID = 'urn:coreslopper:surface-catalog:1';

/** A question asks the user and needs a Button that answers; a report only shows. */
export type SurfaceKind = 'question' | 'report';

/** One fault: a JSON pointer into the document (`''` is the whole document) and one sentence. */
export interface SurfaceFault {
  pointer: string;
  message: string;
}

/** How large a surface may be. */
export const SURFACE_LIMITS = { components: 200, media: 24, bytes: 256 * 1024 } as const;

/** The only messages a surface document holds. */
const SURFACE_MESSAGES = ['createSurface', 'updateComponents', 'updateDataModel'] as const;
type SurfaceMessage = (typeof SURFACE_MESSAGES)[number];
/** A2UI messages a surface document never holds. */
const OTHER_MESSAGES = new Set(['deleteSurface', 'callRendererFunction', 'agentFunctionResponse']);
/** The schema of each message in the vendored `agent_to_renderer.json`. */
const MESSAGE_DEF: Record<SurfaceMessage, string> = {
  createSurface: 'CreateSurfaceMessage',
  updateComponents: 'UpdateComponentsMessage',
  updateDataModel: 'UpdateDataModelMessage',
};
/** The components that show a file, with the properties that hold it (the vendored Basic Catalog's names). */
const MEDIA_FILES: Record<string, string[]> = { Image: ['url'], Video: ['url', 'posterUrl'], AudioPlayer: ['url'] };
const mediaProperties = (type: unknown): string[] =>
  typeof type === 'string' && Object.hasOwn(MEDIA_FILES, type) ? MEDIA_FILES[type]! : [];
/** The functions of the surface catalog. */
const SURFACE_FUNCTIONS = new Set(['required']);

const SPEC = 'https://a2ui.org/specification/v1_0/';
const fromHere = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown>;

/** The surface catalog, in the A2UI catalog-definition format. */
export function surfaceCatalog(): Record<string, unknown> {
  return fromHere('./surface/surface-catalog.json');
}

interface Schemas {
  message(kind: SurfaceMessage): ValidateFunction;
  component(type: string): ValidateFunction;
  types: Set<string>;
}

let schemas: Schemas | undefined;

function loadSchemas(): Schemas {
  if (schemas) return schemas;
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
  const catalog = surfaceCatalog();
  ajv.addSchema(fromHere('./surface/a2ui/common_types.json'));
  // agent_to_renderer.json refers to the active catalog as `catalog.json`, as the specification's own test runner does.
  ajv.addSchema({ ...catalog, $id: `${SPEC}catalog.json` });
  ajv.addSchema(fromHere('./surface/a2ui/agent_to_renderer.json'));
  const types = new Set(Object.keys(catalog.components as object));
  const components = new Map<string, ValidateFunction>();
  schemas = {
    types,
    message: (kind) => ajv.getSchema(`${SPEC}agent_to_renderer.json#/$defs/${MESSAGE_DEF[kind]}`)!,
    // agent_to_renderer.json's Component, with the catalog entry the component names picked out of anyComponent.
    component(type) {
      let validate = components.get(type);
      if (!validate) {
        validate = ajv.compile({
          allOf: [{ $ref: `${SPEC}common_types.json#/$defs/ComponentCommon` }, { $ref: `${SPEC}catalog.json#/components/${type}` }],
          unevaluatedProperties: false,
        });
        components.set(type, validate);
      }
      return validate;
    },
  };
  return schemas;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const token = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1');

const COMBINATORS = new Set(['oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else']);

/**
 * Turn the schema's errors into faults: the deepest error of each place, without the errors of the alternatives a
 * `oneOf` tried, and without function names, which the catalog check reports.
 */
function schemaFaults(errors: ErrorObject[], prefix: string, skip: (path: string) => boolean = () => false): SurfaceFault[] {
  const kept = errors.filter(
    (error) => !COMBINATORS.has(error.keyword) && !(error.keyword === 'const' && error.instancePath.endsWith('/@call')) && !skip(error.instancePath),
  );
  const deepest = kept.filter((error) => !kept.some((other) => other.instancePath.startsWith(`${error.instancePath}/`)));
  const faults = new Map<string, string>();
  for (const error of deepest) {
    const extra = (error.params as { additionalProperty?: string; unevaluatedProperty?: string }).additionalProperty ??
      (error.params as { unevaluatedProperty?: string }).unevaluatedProperty;
    const pointer = `${prefix}${error.instancePath}${extra === undefined ? '' : `/${token(extra)}`}`;
    if (faults.has(pointer)) continue;
    faults.set(
      pointer,
      extra === undefined
        ? `Does not match the A2UI 1.0 schema: ${error.message ?? error.keyword}.`
        : `"${extra}" is not a property here in A2UI 1.0 or the surface catalog.`,
    );
  }
  return [...faults].map(([pointer, message]) => ({ pointer, message }));
}

interface Placed {
  pointer: string;
  component: Json;
}

/**
 * Check a surface document (its JSON text) for a question or a report. `servesFile` says whether a path, relative
 * to the project, is a file the board may serve and that exists. Returns every fault; none means the surface is
 * valid.
 */
export function validateSurface(document: string, kind: SurfaceKind, servesFile: (path: string) => boolean): SurfaceFault[] {
  const faults: SurfaceFault[] = [];
  const fault = (pointer: string, message: string) => faults.push({ pointer, message });
  const schemaErrors: SurfaceFault[] = [];

  const bytes = new TextEncoder().encode(document).length;
  if (bytes > SURFACE_LIMITS.bytes) {
    fault('', `The document has ${bytes} bytes; a surface holds at most ${SURFACE_LIMITS.bytes / 1024} KB.`);
  }
  let messages: unknown;
  try {
    messages = JSON.parse(document);
  } catch (error) {
    fault('', `The document is not JSON: ${(error as Error).message}.`);
    return faults;
  }
  if (!Array.isArray(messages)) {
    fault('', 'A surface document is a JSON array of A2UI messages.');
    return faults;
  }
  if (messages.length === 0) {
    fault('', 'The document holds no message; it starts with createSurface.');
    return faults;
  }

  const { types, message: messageSchema, component: componentSchema } = loadSchemas();
  const final = new Map<string, Placed>();
  let surfaceId: string | undefined;
  let tooMany = false;

  const checkFile = (value: unknown, pointer: string) => {
    if (typeof value !== 'string') {
      fault(pointer, 'A file is written as a path relative to the project; a data binding or a function is not allowed here.');
    } else if (value === '' || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/') || value.includes('\\')) {
      fault(pointer, `"${value}" is not a path relative to the project; a surface shows the project's own files, never a URL.`);
    } else if (value.includes('//')) {
      fault(pointer, `"${value}" contains "//"; a file is a plain path relative to the project.`);
    } else if (value.split('/').includes('..')) {
      fault(pointer, `"${value}" leaves the project folder with "..".`);
    } else if (!servesFile(value)) {
      fault(pointer, `"${value}" is not a file the board serves for this project, or it does not exist.`);
    }
  };

  /** The catalog checks of one component: its type, its catalog, its functions and its files. */
  const checkComponent = (component: Json, pointer: string): boolean => {
    const before = faults.length;
    const type = component.component as string;
    if (!types.has(type)) fault(`${pointer}/component`, `The component "${type}" is not in the surface catalog.`);
    if (component['@catalogId'] !== undefined && component['@catalogId'] !== SURFACE_CATALOG_ID) {
      fault(`${pointer}/@catalogId`, `A component may name the surface catalog only (${SURFACE_CATALOG_ID}).`);
    }
    const walk = (value: unknown, at: string) => {
      if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${at}/${index}`));
      if (!isObject(value)) return;
      if ('@call' in value) {
        if (!SURFACE_FUNCTIONS.has(value['@call'] as string)) {
          fault(`${at}/@call`, `The function ${JSON.stringify(value['@call'])} is not in the surface catalog; only required is.`);
        }
        if (value.catalogId !== undefined && value.catalogId !== SURFACE_CATALOG_ID) {
          fault(`${at}/catalogId`, `A function may name the surface catalog only (${SURFACE_CATALOG_ID}).`);
        }
      }
      for (const [key, inner] of Object.entries(value)) walk(inner, `${at}/${token(key)}`);
    };
    walk(component, pointer);
    for (const property of mediaProperties(type)) {
      if (component[property] !== undefined) checkFile(component[property], `${pointer}/${property}`);
    }
    if (type === 'CandidatePicker' && Array.isArray(component.candidates)) {
      const ids = new Set<unknown>();
      component.candidates.forEach((candidate: unknown, index) => {
        if (!isObject(candidate)) return;
        if (candidate.file !== undefined) checkFile(candidate.file, `${pointer}/candidates/${index}/file`);
        if (ids.has(candidate.id)) fault(`${pointer}/candidates/${index}/id`, `Two candidates have the id ${JSON.stringify(candidate.id)}.`);
        ids.add(candidate.id);
      });
    }
    return faults.length === before;
  };

  messages.forEach((message: unknown, index) => {
    const at = `/${index}`;
    if (!isObject(message)) return fault(at, 'A message is a JSON object.');
    if (message.version !== '1.0') {
      fault(
        `${at}/version`,
        message.version === undefined
          ? 'The message names no version; the board takes A2UI 1.0 only.'
          : `The message names version ${JSON.stringify(message.version)}; the board takes A2UI 1.0 only.`,
      );
    }
    const keys = Object.keys(message).filter((key) => key !== 'version');
    if (keys.length !== 1) return fault(at, 'A message holds exactly one of createSurface, updateComponents and updateDataModel.');
    const name = keys[0]!;
    if (!(SURFACE_MESSAGES as readonly string[]).includes(name)) {
      return fault(
        `${at}/${token(name)}`,
        OTHER_MESSAGES.has(name)
          ? `${name} is not allowed in a surface document; it holds one createSurface, then updateComponents and updateDataModel.`
          : `${JSON.stringify(name)} is not an A2UI 1.0 message.`,
      );
    }
    const kindOfMessage = name as SurfaceMessage;
    if (index === 0 && kindOfMessage !== 'createSurface') fault(at, 'The document starts with createSurface.');
    if (index > 0 && kindOfMessage === 'createSurface') fault(`${at}/createSurface`, 'A surface document creates one surface only.');

    const validate = messageSchema(kindOfMessage);
    if (!validate(message)) {
      const inComponents = `/${kindOfMessage}/components/`;
      schemaErrors.push(...schemaFaults(validate.errors ?? [], at, (path) => path.startsWith(inComponents)));
    }
    const body = message[kindOfMessage];
    if (!isObject(body)) return;
    if (typeof body.surfaceId === 'string') {
      if (surfaceId === undefined && kindOfMessage === 'createSurface') surfaceId = body.surfaceId;
      else if (surfaceId !== undefined && body.surfaceId !== surfaceId) {
        fault(`${at}/${kindOfMessage}/surfaceId`, `The message is for the surface "${body.surfaceId}"; the document's surface is "${surfaceId}".`);
      }
    }
    if (kindOfMessage === 'createSurface' && body.catalogId !== undefined && body.catalogId !== SURFACE_CATALOG_ID) {
      fault(`${at}/createSurface/catalogId`, `A surface uses the surface catalog (${SURFACE_CATALOG_ID}), not ${JSON.stringify(body.catalogId)}.`);
    }
    if (!Array.isArray(body.components)) return;

    const ids = new Set<string>();
    body.components.forEach((component: unknown, position) => {
      const pointer = `${at}/${kindOfMessage}/components/${position}`;
      if (!isObject(component)) return fault(pointer, 'A component is a JSON object.');
      if (typeof component.id !== 'string') return fault(pointer, 'A component needs an id.');
      if (typeof component.component !== 'string') return fault(pointer, 'A component names its type in "component".');
      if (ids.has(component.id)) fault(`${pointer}/id`, `Two components in one message have the id "${component.id}".`);
      ids.add(component.id);
      if (checkComponent(component, pointer)) {
        const validateComponent = componentSchema(component.component);
        if (!validateComponent(component)) schemaErrors.push(...schemaFaults(validateComponent.errors ?? [], pointer));
      }
      // A later message replaces the component with the same id.
      if (!final.has(component.id) && final.size >= SURFACE_LIMITS.components && !tooMany) {
        tooMany = true;
        fault(pointer, `The surface has more than ${SURFACE_LIMITS.components} components.`);
      }
      final.set(component.id, { pointer, component });
    });
  });

  if (!final.has('root')) fault('', 'No component has the id root.');

  // Every child reference resolves, children come from a list of ids, and the components form a tree.
  const children = new Map<string, { id: string; pointer: string }[]>();
  for (const [id, { pointer, component }] of final) {
    const references: { id: string; pointer: string }[] = [];
    if (typeof component.child === 'string') references.push({ id: component.child, pointer: `${pointer}/child` });
    if (Array.isArray(component.children)) {
      component.children.forEach((child: unknown, index) => {
        if (typeof child === 'string') references.push({ id: child, pointer: `${pointer}/children/${index}` });
      });
    } else if (isObject(component.children)) {
      fault(`${pointer}/children`, 'Children from a data list are not supported; list the child ids.');
    }
    for (const reference of references) {
      if (!final.has(reference.id)) fault(reference.pointer, `No component has the id "${reference.id}".`);
    }
    children.set(id, references.filter((reference) => final.has(reference.id)));
  }
  const done = new Set<string>();
  const visit = (id: string, path: Set<string>) => {
    if (done.has(id)) return;
    path.add(id);
    for (const reference of children.get(id) ?? []) {
      if (path.has(reference.id)) fault(reference.pointer, `The child "${reference.id}" contains this component; a surface is a tree.`);
      else visit(reference.id, path);
    }
    path.delete(id);
    done.add(id);
  };
  for (const id of final.keys()) visit(id, new Set());

  // The media limit counts each Image, Video and AudioPlayer and each candidate.
  let media = 0;
  const buttons: string[] = [];
  for (const { pointer, component } of final.values()) {
    const shown =
      component.component === 'CandidatePicker' && Array.isArray(component.candidates)
        ? component.candidates.map((_, index) => `${pointer}/candidates/${index}`)
        : mediaProperties(component.component).length > 0
          ? [pointer]
          : [];
    for (const place of shown) {
      media += 1;
      if (media === SURFACE_LIMITS.media + 1) fault(place, `The surface shows more than ${SURFACE_LIMITS.media} media.`);
    }
    if (component.component === 'Button' && isObject(component.action) && 'event' in component.action) buttons.push(`${pointer}/action/event`);
  }

  if (kind === 'question' && buttons.length === 0) {
    fault('', 'A question needs at least one Button with an event action, so the user can answer.');
  }
  if (kind === 'report') {
    for (const pointer of buttons) fault(pointer, 'A report asks nothing: a Button with an event action belongs in a question.');
  }

  const placed = new Set(faults.map((item) => item.pointer));
  return [...faults, ...schemaErrors.filter((item) => !placed.has(item.pointer))];
}
