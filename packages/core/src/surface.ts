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
import { boardServesFile, type BoardFileOwner } from './board-files.js';
import { ValidationError } from './errors.js';

/** The surface catalog's id; a surface, component or function call may name no other catalog. */
export const SURFACE_CATALOG_ID = 'urn:coreslopper:surface-catalog:1';

/** What a fault of a report starts with when it has an action that goes to the agent: the sentence says it whole, with its pointer. */
export const REPORT_CANNOT_ASK = 'A report cannot ask:';

/** A question asks the user and needs a Button that answers; a report only shows. */
export type SurfaceKind = 'question' | 'report';

/** One fault: a JSON pointer into the document (`''` is the whole document) and one sentence. */
export interface SurfaceFault {
  pointer: string;
  message: string;
}

/**
 * How large a surface may be; `depth` counts nested arrays and objects, the document's array included, and `items` is
 * the length of any one array and the number of properties of any one object (the schema check's cost grows with the
 * square of a long failing list).
 */
export const SURFACE_LIMITS = { components: 200, media: 24, bytes: 256 * 1024, depth: 32, items: 256 } as const;

/** Where a surface's files come from, and whether a file exists. */
export interface SurfaceFiles {
  /** The folder the files are relative to: a project's or a series canon's (`boardServesFile`). */
  owner: BoardFileOwner;
  /** Whether a plain path (not URL-encoded), relative to that folder, is an existing file. */
  exists: (path: string) => boolean;
}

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
  /**
   * The one alternative an object names by its marker property, among the schemas the failed oneOfs at its place
   * offer; `undefined` when it names none, two, or one they do not offer.
   */
  alternative(value: Json, offered: unknown[]): ValidateFunction | undefined;
  types: Set<string>;
}

let schemas: Schemas | undefined;

function loadSchemas(): Schemas {
  if (schemas) return schemas;
  // verbose: a failed oneOf carries its alternatives, so errorsOf can tell which ones it offers.
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false, verbose: true });
  const catalog = surfaceCatalog();
  ajv.addSchema(fromHere('./surface/a2ui/common_types.json'));
  // agent_to_renderer.json refers to the active catalog as `catalog.json`, as the specification's own test runner does.
  ajv.addSchema({ ...catalog, $id: `${SPEC}catalog.json` });
  ajv.addSchema(fromHere('./surface/a2ui/agent_to_renderer.json'));
  const types = new Set(Object.keys(catalog.components as object));
  const components = new Map<string, ValidateFunction>();
  const common = `${SPEC}common_types.json#/$defs`;
  const alternatives = {
    binding: ajv.compile({ $ref: `${common}/DataBinding` }),
    // `required` is the surface catalog's one function; the catalog check reports any other.
    required: ajv.compile({
      allOf: [{ $ref: `${common}/FunctionCommon` }, { $ref: `${SPEC}catalog.json#/functions/required` }],
      unevaluatedProperties: false,
    }),
    event: ajv.compile({ $ref: `${common}/Action/oneOf/0` }),
    functionCall: ajv.compile({ $ref: `${common}/Action/oneOf/1` }),
  };
  schemas = {
    types,
    alternative(value, offered) {
      const marks = (['@path', '@call', 'event', 'functionCall'] as const).filter((key) => Object.hasOwn(value, key));
      if (marks.length !== 1) return undefined;
      const mark = marks[0]!;
      const offers = (test: (alternative: Json) => boolean) => offered.some((alternative) => isObject(alternative) && test(alternative));
      const refers = (name: string) => offers((alternative) => typeof alternative.$ref === 'string' && alternative.$ref.endsWith(`/$defs/${name}`));
      const requires = (key: string) => offers((alternative) => Array.isArray(alternative.required) && alternative.required.includes(key));
      if (mark === '@path') return refers('DataBinding') ? alternatives.binding : undefined;
      // A function call is offered as a whole (FunctionCall) or, inside one, as the catalog's functions (anyFunction).
      if (mark === '@call') return (refers('FunctionCall') || refers('anyFunction')) && value['@call'] === 'required' ? alternatives.required : undefined;
      if (!requires(mark)) return undefined;
      return mark === 'event' ? alternatives.event : alternatives.functionCall;
    },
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
/** The places above a JSON pointer, the whole document `''` first: `/a/b` has `''` and `/a`. */
const ancestors = (pointer: string): string[] => {
  const places: string[] = [];
  for (let end = pointer.indexOf('/'); end !== -1; end = pointer.indexOf('/', end + 1)) places.push(pointer.slice(0, end));
  return places;
};
/** How many faults `validateSurface` returns at most; one more fault at `''` counts the rest. */
export const SURFACE_FAULT_LIMIT = 100;

const COMBINATORS = new Set(['oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else']);

/** The value at a JSON pointer inside `root`; `undefined` when there is none. */
function valueAt(root: unknown, pointer: string): unknown {
  let value = root;
  for (const part of pointer.split('/').slice(1)) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/**
 * The errors of `validate` on `data`, with each failed `oneOf` at an object settled. An object that names one of the
 * alternatives the `oneOf` offers by its marker (`@path`, `@call`, `event`, `functionCall`) is checked against that one
 * alone: the errors of the others would point at properties that are right. Any other object there gets one error at
 * its place, so a place is never left without a fault.
 */
function errorsOf(validate: ValidateFunction, data: unknown, schemas: Schemas): ErrorObject[] {
  if (validate(data)) return [];
  const errors = validate.errors ?? [];
  // Several oneOfs can fail at one place (a function call's own inside a dynamic value's): their alternatives together.
  const offered = new Map<string, unknown[]>();
  for (const error of errors) {
    if (error.keyword !== 'oneOf' || !Array.isArray(error.schema)) continue;
    const list = offered.get(error.instancePath) ?? [];
    for (const alternative of error.schema) list.push(alternative);
    offered.set(error.instancePath, list);
  }
  const settled = new Set<string>();
  const added: ErrorObject[] = [];
  for (const place of [...offered.keys()].sort((a, b) => a.length - b.length)) {
    if (ancestors(place).some((outer) => settled.has(outer))) continue;
    const value = valueAt(data, place);
    if (!isObject(value)) continue;
    settled.add(place);
    const alternative = schemas.alternative(value, offered.get(place)!);
    const inner = alternative ? errorsOf(alternative, value, schemas) : [];
    if (inner.length === 0) {
      added.push({ keyword: 'oneOf', instancePath: place, schemaPath: '', params: { settled: true }, message: 'none of the forms allowed here fits' });
    } else {
      for (const error of inner) added.push({ ...error, instancePath: `${place}${error.instancePath}` });
    }
  }
  if (settled.size === 0) return errors;
  const inSettled = (path: string) => settled.has(path) || ancestors(path).some((outer) => settled.has(outer));
  return errors.filter((error) => !inSettled(error.instancePath)).concat(added);
}

/**
 * Turn the schema's errors into faults: the deepest error of each place, without the errors of the alternatives a
 * `oneOf` tried, and without function names, which the catalog check reports.
 */
function schemaFaults(errors: ErrorObject[], prefix: string, skip: (path: string) => boolean = () => false): SurfaceFault[] {
  // A missing or a surplus property is a place of its own. Where a oneOf or anyOf failed at the object, it belongs to
  // an alternative the object did not name (errorsOf checked a named one alone), so it says nothing about the object.
  const tried = new Set(
    errors
      .filter((error) => (error.keyword === 'oneOf' || error.keyword === 'anyOf') && !(error.params as { settled?: boolean }).settled && !skip(error.instancePath))
      .map((error) => error.instancePath),
  );
  const kept: { path: string; message: string }[] = [];
  for (const error of errors) {
    const settledHere = (error.params as { settled?: boolean }).settled === true;
    if ((COMBINATORS.has(error.keyword) && !settledHere) || (error.keyword === 'const' && error.instancePath.endsWith('/@call')) || skip(error.instancePath)) {
      continue;
    }
    const params = error.params as { missingProperty?: string; additionalProperty?: string; unevaluatedProperty?: string };
    const property = error.keyword === 'required' ? params.missingProperty : (params.additionalProperty ?? params.unevaluatedProperty);
    if (property === undefined) {
      kept.push({ path: error.instancePath, message: `Does not match the A2UI 1.0 schema: ${error.message ?? error.keyword}.` });
    } else if (!tried.has(error.instancePath)) {
      kept.push({
        path: `${error.instancePath}/${token(property)}`,
        message:
          error.keyword === 'required'
            ? `Does not match the A2UI 1.0 schema: ${error.message ?? error.keyword}.`
            : `"${property}" is not a property here in A2UI 1.0 or the surface catalog.`,
      });
    }
  }
  // The depth limit keeps every pointer short, so collecting each error's ancestors is linear in the errors.
  const above = new Set(kept.flatMap(({ path }) => ancestors(path)));
  const faults = new Map<string, string>();
  for (const { path, message } of kept) {
    if (!above.has(path) && !faults.has(`${prefix}${path}`)) faults.set(`${prefix}${path}`, message);
  }
  // A place where no alternative fits and no error of its own is left gets one fault, and the places inside it none.
  const reported = new Set(kept.flatMap(({ path }) => [path, ...ancestors(path)]));
  const unfit = new Set<string>();
  for (const place of [...tried].sort((a, b) => a.length - b.length)) {
    if (reported.has(place) || ancestors(place).some((outer) => unfit.has(outer))) continue;
    unfit.add(place);
    faults.set(`${prefix}${place}`, 'Does not match the A2UI 1.0 schema: none of the forms allowed here fits.');
  }
  return [...faults].map(([pointer, message]) => ({ pointer, message }));
}

interface Placed {
  pointer: string;
  component: Json;
}

/**
 * The first place nested deeper than the depth limit or holding a longer array than the item limit, found without
 * recursion; `undefined` when there is none. A reader of a parsed surface (the board's agent panel) checks it before
 * any recursive step, such as serialising the surface again.
 */
export function surfaceTooLarge(value: unknown): SurfaceFault | undefined {
  const stack: { value: unknown; pointer: string; depth: number }[] = [{ value, pointer: '', depth: 1 }];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (typeof item.value !== 'object' || item.value === null) continue;
    if (item.depth > SURFACE_LIMITS.depth) {
      return { pointer: item.pointer, message: `The document nests deeper than ${SURFACE_LIMITS.depth} levels here.` };
    }
    if (Array.isArray(item.value) && item.value.length > SURFACE_LIMITS.items) {
      return { pointer: item.pointer, message: `The list has ${item.value.length} items; a surface's lists hold at most ${SURFACE_LIMITS.items}.` };
    }
    const keys = Array.isArray(item.value) ? 0 : Object.keys(item.value).length;
    if (keys > SURFACE_LIMITS.items) {
      return { pointer: item.pointer, message: `The object has ${keys} properties; a surface's objects hold at most ${SURFACE_LIMITS.items}.` };
    }
    const entries = Array.isArray(item.value)
      ? item.value.map((inner, index) => [String(index), inner] as const)
      : Object.entries(item.value).map(([key, inner]) => [token(key), inner] as const);
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const [key, inner] = entries[index]!;
      stack.push({ value: inner, pointer: `${item.pointer}/${key}`, depth: item.depth + 1 });
    }
  }
  return undefined;
}

/**
 * Check a surface document (its JSON text) for a question or a report. A file must be one the board serves for
 * `files.owner` (`boardServesFile`) and one `files.exists` finds. Returns every fault; none means the surface is
 * valid. An oversize, too deeply nested or too large surface gets that one fault and no further checks.
 */
export function validateSurface(document: string, kind: SurfaceKind, files: SurfaceFiles): SurfaceFault[] {
  if (kind !== 'question' && kind !== 'report') {
    throw new ValidationError(`A surface is a question or a report, not ${JSON.stringify(kind)}.`);
  }
  if (files.owner !== 'project' && files.owner !== 'series') {
    throw new ValidationError(`A surface's files belong to a project or a series, not ${JSON.stringify(files.owner)}.`);
  }
  const faults: SurfaceFault[] = [];
  /**
   * Schema faults at or below a covered place repeat a fault the catalog checks already named. A fault covers its own
   * pointer unless it passes `null`: a fault about the whole document or a whole component hides no schema fault.
   */
  const covered = new Set<string>();
  const fault = (pointer: string, message: string, cover: string | null = pointer) => {
    faults.push({ pointer, message });
    if (cover !== null) covered.add(cover);
  };
  const schemaErrors: SurfaceFault[] = [];
  const result = () => {
    const all = faults.concat(
      schemaErrors.filter((item) => !covered.has(item.pointer) && !ancestors(item.pointer).some((place) => covered.has(place))),
    );
    if (all.length <= SURFACE_FAULT_LIMIT) return all;
    const more = all.length - SURFACE_FAULT_LIMIT;
    return [...all.slice(0, SURFACE_FAULT_LIMIT), { pointer: '', message: `And ${more} more ${more === 1 ? 'fault' : 'faults'}.` }];
  };

  const bytes = new TextEncoder().encode(document).length;
  if (bytes > SURFACE_LIMITS.bytes) {
    fault('', `The document has ${bytes} bytes; a surface holds at most ${SURFACE_LIMITS.bytes / 1024} KB.`);
    return faults;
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
  const large = surfaceTooLarge(messages);
  if (large !== undefined) {
    fault(large.pointer, large.message);
    return faults;
  }

  const loaded = loadSchemas();
  const { types, message: messageSchema, component: componentSchema } = loaded;
  const final = new Map<string, Placed>();
  let surfaceId: string | undefined;
  let tooMany = false;

  const checkFile = (value: unknown, pointer: string) => {
    if (typeof value !== 'string') {
      fault(pointer, 'A file is written as a path relative to the project; a data binding or a function is not allowed here.');
    } else if (value === '' || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/') || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) {
      fault(pointer, `"${value}" is not a path relative to the project; a surface shows the project's own files, never a URL.`);
    } else if (value.includes('//')) {
      fault(pointer, `"${value}" contains "//"; a file is a plain path relative to the project.`);
    } else if (value.split('/').includes('..')) {
      fault(pointer, `"${value}" leaves the project folder with "..".`);
    } else if (!boardServesFile(files.owner, value)) {
      fault(pointer, `"${value}" is not a file the board serves for this ${files.owner}.`);
    } else if (!files.exists(value)) {
      fault(pointer, `"${value}" does not exist.`);
    }
  };

  /** The catalog checks of one component: its type, its catalog, its functions and its files. */
  const checkComponent = (component: Json, pointer: string) => {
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
          fault(`${at}/@call`, `The function ${JSON.stringify(value['@call'])} is not in the surface catalog; only required is.`, at);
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
    if (index === 0 && kindOfMessage !== 'createSurface') fault(at, 'The document starts with createSurface.', null);
    if (index > 0 && kindOfMessage === 'createSurface') fault(`${at}/createSurface`, 'A surface document creates one surface only.', null);

    const body = message[kindOfMessage];
    // Each component is checked on its own below; the message's schema checks a placeholder in its place, as checking
    // every component against every catalog type here would only make errors that are thrown away.
    const components = `/${kindOfMessage}/components`;
    const replaced = isObject(body) && Array.isArray(body.components) && body.components.length > 0;
    const shape = replaced ? { ...message, [kindOfMessage]: { ...body, components: [{}] } } : message;
    const skip = (path: string) => replaced && path.startsWith(`${components}/`);
    for (const item of schemaFaults(errorsOf(messageSchema(kindOfMessage), shape, loaded), at, skip)) schemaErrors.push(item);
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
      if (ids.has(component.id)) return fault(`${pointer}/id`, `Two components in one message have the id "${component.id}".`);
      ids.add(component.id);
      checkComponent(component, pointer);
      if (types.has(component.component)) {
        for (const item of schemaFaults(errorsOf(componentSchema(component.component), component, loaded), pointer)) schemaErrors.push(item);
      }
      // A later message replaces the component with the same id.
      if (!final.has(component.id) && final.size >= SURFACE_LIMITS.components && !tooMany) {
        tooMany = true;
        fault(pointer, `The surface has more than ${SURFACE_LIMITS.components} components.`, null);
      }
      final.set(component.id, { pointer, component });
    });
  });

  // The component limit stops the checks: the tree of an oversize surface is not walked.
  if (tooMany) return result();
  if (!final.has('root')) fault('', 'No component has the id root.', null);

  // Every child reference resolves, children come from a list of ids, and each component has one parent: a tree.
  const children = new Map<string, string[]>();
  const parented = new Set<string>();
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
    const own: string[] = [];
    for (const reference of references) {
      if (!final.has(reference.id)) {
        fault(reference.pointer, `No component has the id "${reference.id}".`);
      } else if (reference.id === 'root') {
        fault(reference.pointer, 'root is the top of the surface; it cannot be a child.');
      } else if (parented.has(reference.id)) {
        fault(reference.pointer, `The component "${reference.id}" already has a parent; a surface is a tree.`);
      } else {
        parented.add(reference.id);
        own.push(reference.id);
      }
    }
    children.set(id, own);
  }

  // Only what root reaches is shown: every other component is a fault, and the rules below count what is shown.
  const reachable = new Set<string>();
  if (final.has('root')) {
    const queue = ['root'];
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (reachable.has(id)) continue;
      reachable.add(id);
      queue.push(...(children.get(id) ?? []));
    }
    for (const [id, { pointer }] of final) {
      if (!reachable.has(id)) fault(pointer, `The component "${id}" is not reachable from root.`, null);
    }
  }

  // The media limit counts each Image, Video and AudioPlayer and each candidate.
  let media = 0;
  const buttons: string[] = [];
  for (const [id, { pointer, component }] of final) {
    if (!reachable.has(id)) continue;
    const shown =
      component.component === 'CandidatePicker' && Array.isArray(component.candidates)
        ? component.candidates.map((_, index) => `${pointer}/candidates/${index}`)
        : mediaProperties(component.component).length > 0
          ? [pointer]
          : [];
    for (const place of shown) {
      media += 1;
      if (media === SURFACE_LIMITS.media + 1) fault(place, `The surface shows more than ${SURFACE_LIMITS.media} media.`, null);
    }
    if (component.component === 'Button' && isObject(component.action) && 'event' in component.action) buttons.push(`${pointer}/action/event`);
  }

  if (kind === 'question' && buttons.length === 0) {
    fault('', 'A question needs at least one Button with an event action, so the user can answer.', null);
  }
  if (kind === 'report') {
    for (const pointer of buttons) fault(pointer, `${REPORT_CANNOT_ASK} remove the action at ${pointer}, or use ask.`, null);
  }

  return result();
}
