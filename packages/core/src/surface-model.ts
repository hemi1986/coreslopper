/**
 * What a surface means at a click (ADR 0069, ST-163): its components after every message, the dynamic values resolved
 * against the surface's data, the `required` checks that fail, and the actions its Buttons send to the agent. The
 * board's page renderer (`packages/cli/src/board/surface.js`) applies the same rules in the browser; the board checks
 * an answer with these before it writes it, so an answer the page would not offer is refused when it is sent anyway.
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBinding = (value: unknown): value is { '@path': string } => isObject(value) && typeof value['@path'] === 'string';
const isCall = (value: unknown): value is { '@call': string; args?: Json } => isObject(value) && typeof value['@call'] === 'string';

/** A surface's components by id, after every message in order; a later component replaces one with its id. */
export type SurfaceComponents = Map<string, Json>;

/** The components of a surface document (an array of A2UI messages). */
export function surfaceComponents(messages: unknown[]): SurfaceComponents {
  const components: SurfaceComponents = new Map();
  for (const message of messages) {
    if (!isObject(message)) continue;
    const body = message.createSurface ?? message.updateComponents;
    if (!isObject(body) || !Array.isArray(body.components)) continue;
    for (const component of body.components) {
      if (isObject(component) && typeof component.id === 'string') components.set(component.id, component);
    }
  }
  return components;
}

/** The value at a JSON pointer in `data` ("" and "/" are the whole data); only own properties are walked. */
export function surfaceValueAt(data: unknown, pointer: string): unknown {
  if (!pointer || pointer === '/') return data;
  let value = data;
  for (const part of pointer.replace(/^\//, '').split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Json)[key];
  }
  return value;
}

/** Whether a value counts as given for `required`: not null, undefined, an empty string or an empty list. */
function given(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string' || Array.isArray(value)) return value.length > 0;
  return true;
}

/** A dynamic value against the data: a literal, a data binding, or the function `required` (true when its value is given). */
export function resolveSurfaceValue(value: unknown, data: unknown): unknown {
  if (isBinding(value)) return surfaceValueAt(data, value['@path']);
  if (isCall(value)) return value['@call'] === 'required' ? given(resolveSurfaceValue(value.args?.value, data)) : undefined;
  return value;
}

/** The ids of the components `root` reaches, in drawing order (depth first, children in order). */
function reachable(components: SurfaceComponents): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const stack = ['root'];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const component = components.get(id);
    if (seen.has(id) || !component) continue;
    seen.add(id);
    order.push(id);
    const next = [
      ...(typeof component.child === 'string' ? [component.child] : []),
      ...(Array.isArray(component.children) ? component.children.filter((child): child is string => typeof child === 'string') : []),
    ];
    for (let index = next.length - 1; index >= 0; index -= 1) stack.push(next[index]!);
  }
  return order;
}

/** What a check's condition says about the data: a boolean, or a result object's `valid`. */
function passes(condition: unknown, data: unknown): boolean {
  const result = resolveSurfaceValue(condition, data);
  if (isObject(result) && 'valid' in result) return result.valid === true;
  return result === undefined && isCall(condition) ? true : Boolean(result);
}

/** The text an input is named by: its label, else the data it is bound to, else its id. */
function inputName(component: Json, data: unknown): string {
  const label = component.label !== undefined ? resolveSurfaceValue(component.label, data) : undefined;
  if (typeof label === 'string' && label) return label;
  return isBinding(component.value) ? component.value['@path'].replace(/^\//, '') : String(component.id);
}

/** A check of a surface that fails on its data. */
export interface FailingCheck {
  /** The component that carries the check. */
  id: string;
  /** The name of its input: the check's own message, else the label of the input it is on or that is bound to its value. */
  name: string;
}

/** The checks of the surface's reachable components that fail on `data`, in drawing order. */
export function failingSurfaceChecks(components: SurfaceComponents, data: unknown): FailingCheck[] {
  const failing: FailingCheck[] = [];
  const ids = reachable(components);
  for (const id of ids) {
    const component = components.get(id)!;
    for (const check of Array.isArray(component['@checks']) ? component['@checks'] : []) {
      if (!isObject(check) || passes(check.condition, data)) continue;
      let name = typeof check.message === 'string' && check.message ? check.message : '';
      if (!name && component.component !== 'Button') name = inputName(component, data);
      if (!name) {
        const read = isCall(check.condition) && check.condition.args ? check.condition.args.value : check.condition;
        const bound = isBinding(read)
          ? ids.map((other) => components.get(other)!).find((other) => isBinding(other.value) && other.value['@path'] === read['@path'])
          : undefined;
        name = bound ? inputName(bound, data) : isBinding(read) ? read['@path'].replace(/^\//, '') : id;
      }
      failing.push({ id, name });
    }
  }
  return failing;
}

/** An action a Button of the surface sends to the agent. */
export interface SurfaceAction {
  /** The Button's id. */
  id: string;
  /** The event's name. */
  name: string;
  /** The event's context as written: literals, data bindings and function calls. */
  context: Json;
}

/** The actions the surface's reachable Buttons send to the agent, in drawing order. */
export function surfaceActions(components: SurfaceComponents): SurfaceAction[] {
  return reachable(components).flatMap((id) => {
    const component = components.get(id)!;
    const action = component.component === 'Button' && isObject(component.action) ? component.action : undefined;
    const event = action && isObject(action.event) ? action.event : undefined;
    if (!event || typeof event.name !== 'string') return [];
    return [{ id, name: event.name, context: isObject(event.context) ? event.context : {} }];
  });
}

/** An action's context with every value resolved against the data at the click. */
export function resolveActionContext(context: Json, data: unknown): Record<string, unknown> {
  // fromEntries defines own properties, so a key such as "__proto__" stays a key. A binding to no value is left out,
  // as JSON leaves out undefined.
  return Object.fromEntries(
    Object.entries(context)
      .map(([key, value]) => [key, resolveSurfaceValue(value, data)] as const)
      .filter(([, value]) => value !== undefined),
  );
}
