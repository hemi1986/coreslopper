// A small fake DOM for the board's page modules (packages/cli/src/board/): no DOM library is installed, so tests stub
// `document` with these through `vi.stubGlobal` (the seam catalog's board page view).
export class FakeText {
  constructor(public data: string) {}
  text() { return this.data; }
}

export class FakeElement {
  tagName: string;
  children: (FakeElement | FakeText)[] = [];
  parent: FakeElement | null = null;
  attributes = new Map<string, string>();
  className = '';
  hidden = false;
  disabled = false;
  checked = false;
  value = '';
  listeners = new Map<string, ((event: unknown) => unknown)[]>();
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; }
  set textContent(value: string) { this.children = value ? [new FakeText(value)] : []; }
  get textContent() { return this.text(); }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
    if (name === 'checked') this.checked = true;
    if (name === 'hidden') this.hidden = true;
    if (name === 'value') this.value = String(value);
  }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  hasAttribute(name: string) { return this.attributes.has(name); }
  addEventListener(type: string, fn: (event: unknown) => unknown) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  fire(type: string) { for (const fn of this.listeners.get(type) ?? []) fn({ currentTarget: this, target: this }); }
  appendChild(child: FakeElement | FakeText) {
    if (child instanceof FakeElement) {
      child.parent?.children.splice(child.parent.children.indexOf(child), 1);
      child.parent = this;
    }
    this.children.push(child);
    return child;
  }
  get firstChild(): FakeElement | FakeText | null { return this.children[0] ?? null; }
  insertBefore(child: FakeElement | FakeText, reference: FakeElement | FakeText | null) {
    if (child instanceof FakeElement) {
      child.parent?.children.splice(child.parent.children.indexOf(child), 1);
      child.parent = this;
    }
    const at = reference ? this.children.indexOf(reference) : -1;
    this.children.splice(at < 0 ? this.children.length : at, 0, child);
    return child;
  }
  /** The selectors the board's busy checks use: tag names (`video, audio`) and attributes (`[data-edited]`). */
  querySelectorAll(selector: string): FakeElement[] {
    const wanted = selector.split(',').map((part) => part.trim());
    return this.all().filter((e) => wanted.some((part) => (part.startsWith('[') ? e.hasAttribute(part.slice(1, -1)) : e.tagName === part.toUpperCase())));
  }
  querySelector(selector: string): FakeElement | null { return this.querySelectorAll(selector)[0] ?? null; }
  contains(node: unknown): boolean { return node === this || this.all().includes(node as FakeElement); }
  selectionStart = 0;
  selectionEnd = 0;
  /** Takes the focus: `document.activeElement` of the stubbed document, when the test gave it one. */
  focus() { (globalThis as unknown as { document?: { activeElement?: unknown } }).document!.activeElement = this; }
  setSelectionRange(start: number, end: number) { this.selectionStart = start; this.selectionEnd = end; }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  elements(): FakeElement[] { return this.children.filter((c): c is FakeElement => c instanceof FakeElement); }
  all(): FakeElement[] { return this.elements().flatMap((c) => [c, ...c.all()]); }
  text(): string { return this.children.map((c) => c.text()).join(''); }
  has(name: string) { return this.className.split(' ').includes(name); }
}
