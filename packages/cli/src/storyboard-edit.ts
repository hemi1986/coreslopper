import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { LineCounter, Scalar, isAlias, isMap, isNode, isScalar, isSeq, parse as parseYaml, parseDocument, type Document, type YAMLMap } from 'yaml';
import { StoryboardSchema, ValidationError, asErrorMessage, formatZodError, writeTextAtomic, type Storyboard } from '@coreslopper/core';
import { assetPath, clipAssetFieldName, clipAssetFields, clipAssetTarget } from './clip-assets.js';
import { withFileLock } from './file-lock.js';
import { validateProject } from './validate.js';

// Mechanical edits of storyboard.yaml. The agent writes the storyboard; a command changes it only where a rule names
// the field and the value: a review round's change (`review-apply`) and the `asset` of a shot whose clip the queue
// filed (`writeClipAssets`). Every edit is checked as the hook checks the file before it is written.

/** Every step of `path` below the shot is a plain map or missing; a null, scalar, alias or merge key is refused. */
export function assertWritable(node: YAMLMap, shot: string, path: string[]): void {
  let current: YAMLMap = node;
  for (const [index, key] of path.slice(0, -1).entries()) {
    const field = path.slice(0, index + 1).join('.');
    if (current.items.some((pair) => isScalar(pair.key) && pair.key.value === '<<')) {
      throw new ValidationError(`${shot} takes fields through a YAML merge key; write ${path.join('.')} by hand.`);
    }
    if (!current.has(key)) return;
    const next = current.get(key, true);
    if (!isMap(next)) throw new ValidationError(`${shot}: ${field} in storyboard.yaml is not a map (null, a value or an alias), so ${path.join('.')} cannot be written.`);
    current = next;
  }
  if (current.items.some((pair) => isScalar(pair.key) && pair.key.value === '<<')) {
    throw new ValidationError(`${shot} takes fields through a YAML merge key; write ${path.join('.')} by hand.`);
  }
}

/** The shot's map in the storyboard document, or undefined; a shot written as an alias is refused. */
export function shotNode(document: Document, shots: unknown, id: string): YAMLMap | undefined {
  if (!isSeq(shots)) return undefined;
  for (const item of shots.items) {
    if (isMap(item) && item.get('id') === id) return item;
    if (isAlias(item)) {
      const target = item.resolve(document);
      if (isMap(target) && target.get('id') === id) throw new ValidationError(`${id} is written as a YAML alias in storyboard.yaml; write its change by hand.`);
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// The asset of a filed clip
// ---------------------------------------------------------------------------

/** A filed clip of a shot: its path relative to the project, as the storyboard names it. */
export interface FiledClip {
  shot: string;
  asset: string;
}

export interface ClipAssetWrite extends FiledClip {
  /**
   * `written`: the storyboard now names the clip. `unchanged`: it did already. `kept`: the shot names another file
   * and keeps it. `none`: the shot plays no AI clip (a motion, footage or world shot), so there is no field for it.
   * `failed`: the path could not be written; the clip stays filed.
   */
  status: 'written' | 'unchanged' | 'kept' | 'none' | 'failed';
  /** The storyboard field: `asset`, or `layers.<n>.asset` of a mixed shot. */
  field?: string;
  /** What the field named before it was written. */
  previous?: string;
  /** Why nothing was written (`kept`, `failed`). */
  reason?: string;
}

export interface WriteClipAssetsOptions {
  /**
   * The clip was filed just now: it also replaces another of the shot's own clips the field names (its `_upscaled`
   * variant, or the clip beside it). Without it only an empty field is written, so a path set on purpose stays.
   */
  replace?: boolean;
}

/** A path as a YAML scalar: plain where that is safe, else double-quoted. */
function yamlScalar(value: string): string {
  return /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(value) ? value : JSON.stringify(value);
}

/** The map that holds a shot's clip field: the shot's own, or the map of its layer `layer`. */
function fieldMap(shot: YAMLMap, id: string, layer: number | undefined): YAMLMap {
  if (layer === undefined) return shot;
  const layers = shot.get('layers', true);
  const map = isSeq(layers) ? layers.items[layer] : undefined;
  if (!isMap(map)) throw new ValidationError(`${id}: layers.${layer} in storyboard.yaml is not a plain map (an alias or a value); write its asset by hand.`);
  return map;
}

/**
 * The text with `asset` set in one map, changed in place: the value of an existing one-line `asset` is replaced, a
 * new `asset` line is added after the map's last entry at the map's indent. Undefined when the map's form does not
 * allow that (a flow map, a block scalar).
 */
function spliceAsset(text: string, map: YAMLMap, lines: LineCounter, value: string): string | undefined {
  const existing = map.get('asset', true);
  if (existing !== undefined) {
    if (!isScalar(existing) || !existing.range) return undefined;
    if (existing.type !== Scalar.PLAIN && existing.type !== Scalar.QUOTE_SINGLE && existing.type !== Scalar.QUOTE_DOUBLE) return undefined;
    const [start, end] = existing.range;
    if (text.slice(start, end).includes('\n')) return undefined;
    return text.slice(0, start) + yamlScalar(value) + text.slice(end);
  }
  if (map.flow) return undefined;
  const first = map.items[0]?.key;
  const last = map.items.at(-1);
  const lastNode = last?.value ?? last?.key;
  if (!isScalar(first) || !first.range || !isNode(lastNode) || !lastNode.range) return undefined;
  const indent = ' '.repeat(lines.linePos(first.range[0]).col - 1);
  const line = `${indent}asset: ${yamlScalar(value)}\n`;
  // After the line the last entry ends on; a block scalar's range already ends behind its line break.
  let at = lastNode.range[1];
  if (text[at - 1] !== '\n') {
    const lineEnd = text.indexOf('\n', at);
    if (lineEnd === -1) return `${text}\n${line}`;
    at = lineEnd + 1;
  }
  return text.slice(0, at) + line + text.slice(at);
}

/**
 * storyboard.yaml with `asset` set on a shot or on a layer of it. The file is changed in place where its form allows
 * it, and the result is checked to hold the same data but for that field; otherwise the document is written out
 * again, which keeps comments and order.
 */
function withClipAsset(text: string, id: string, layer: number | undefined, value: string): string {
  const lines = new LineCounter();
  const document = parseDocument(text, { lineCounter: lines });
  const shot = shotNode(document, document.get('shots'), id);
  if (!shot) throw new ValidationError(`${id} is not a plain entry of shots in storyboard.yaml; write its asset by hand.`);
  const map = fieldMap(shot, id, layer);
  assertWritable(map, id, ['asset']);
  const spliced = spliceAsset(text, map, lines, value);
  map.set('asset', value);
  if (spliced !== undefined) {
    const check = parseDocument(spliced);
    if (check.errors.length === 0 && isDeepStrictEqual(check.toJS(), document.toJS())) return spliced;
  }
  return document.toString({ lineWidth: 0 });
}

/**
 * Write the path of filed clips into storyboard.yaml: on an `ai-clip` shot as its `asset`, on a mixed shot as the
 * `asset` of its AI-clip layer – where the renderer reads it. A shot that names another file (a still, another
 * shot's clip) keeps it. The storyboard is checked as the hook checks it and written once; a second call with the
 * same clips changes nothing. Nothing here throws for a shot or a storyboard that cannot take the path: the result
 * says so, and the clip stays filed.
 */
export async function writeClipAssets(projectDir: string, clips: readonly FiledClip[], options: WriteClipAssetsOptions = {}): Promise<ClipAssetWrite[]> {
  // One path per shot: the clip named last is the one filed last.
  const wanted = [...new Map(clips.map((clip) => [clip.shot, { shot: clip.shot, asset: assetPath(clip.asset) }])).values()];
  if (wanted.length === 0) return [];
  const failed = (reason: string): ClipAssetWrite[] => wanted.map((clip) => ({ ...clip, status: 'failed', reason }));
  const storyboardPath = join(projectDir, 'storyboard.yaml');
  if (!existsSync(storyboardPath)) return failed('storyboard.yaml is missing');
  try {
    // Reviews of one run end at the same time, and `queue accept` runs beside a run: one writer at a time.
    return await withFileLock(join(projectDir, 'assets', '.storyboard.lock'), async () => {
      const original = await readFile(storyboardPath, 'utf8');
      const read = parseDocument(original);
      if (read.errors.length > 0) return failed(`storyboard.yaml cannot be read: ${read.errors[0]!.message}`);
      const parsed = StoryboardSchema.safeParse(read.toJS());
      if (!parsed.success) return failed(`storyboard.yaml does not match its schema: ${formatZodError(parsed.error).join('; ')}`);

      let text = original;
      const results: ClipAssetWrite[] = [];
      for (const clip of wanted) {
        const shot = parsed.data.shots.find((entry) => entry.id === clip.shot);
        if (!shot) {
          results.push({ ...clip, status: 'failed', reason: `${clip.shot} is not in storyboard.yaml` });
          continue;
        }
        const fields = clipAssetFields(shot);
        if (fields.some((field) => field.asset !== undefined && assetPath(field.asset) === clip.asset)) {
          results.push({ ...clip, status: 'unchanged' });
          continue;
        }
        if (fields.length === 0) {
          results.push({ ...clip, status: 'none', reason: `its source is ${shot.source}` });
          continue;
        }
        const target = clipAssetTarget(shot);
        if (!target) {
          results.push({ ...clip, status: 'kept', reason: `its asset is ${fields.map((field) => field.asset).join(', ')}` });
          continue;
        }
        const field = clipAssetFieldName(target);
        if (target.asset !== undefined && !options.replace) {
          results.push({ ...clip, status: 'kept', field, reason: `its asset is ${target.asset}` });
          continue;
        }
        try {
          text = withClipAsset(text, clip.shot, target.layer, clip.asset);
          results.push({ ...clip, status: 'written', field, ...(target.asset !== undefined ? { previous: target.asset } : {}) });
        } catch (error) {
          results.push({ ...clip, status: 'failed', field, reason: asErrorMessage(error) });
        }
      }
      if (text === original) return results;

      // The hook's check of a storyboard edit, on the change before it is written.
      let reason: string | undefined;
      const changed = StoryboardSchema.safeParse(parseYaml(text));
      if (!changed.success) reason = `storyboard.yaml would not match its schema: ${formatZodError(changed.error).join('; ')}`;
      else reason = await invalid(projectDir, changed.data);
      if (reason !== undefined) {
        return results.map((result) => (result.status === 'written' ? { shot: result.shot, asset: result.asset, status: 'failed', field: result.field, reason } : result));
      }
      await writeTextAtomic(storyboardPath, text);
      return results;
    });
  } catch (error) {
    return failed(asErrorMessage(error));
  }
}

/** Why the project does not validate with this storyboard, or undefined when it does. */
async function invalid(projectDir: string, storyboard: Storyboard): Promise<string | undefined> {
  try {
    await validateProject(projectDir, { write: false, storyboard });
    return undefined;
  } catch (error) {
    return `the project does not validate, so storyboard.yaml was not changed: ${asErrorMessage(error)}`;
  }
}

/**
 * One line per write that changed something or went wrong; a path that was already there says nothing. `kept` also
 * names the shots that keep another file, which matters when their clip was filed just now.
 */
export function clipAssetLines(results: readonly ClipAssetWrite[], options: { kept?: boolean } = {}): string[] {
  return results.flatMap((result) => {
    if (result.status === 'written') {
      return [`${result.shot}: ${result.field} ${result.asset}${result.previous ? ` (was ${result.previous})` : ''}`];
    }
    if (result.status === 'kept') return options.kept ? [`${result.shot}: ${result.reason}; storyboard.yaml keeps it, the filed clip is ${result.asset}`] : [];
    if (result.status === 'failed') return [`${result.shot}: the asset path ${result.asset} was not written to storyboard.yaml (${result.reason}); the clip stays filed`];
    return [];
  });
}
