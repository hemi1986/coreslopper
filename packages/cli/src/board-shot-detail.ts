import { readFile } from 'node:fs/promises';
import { asErrorMessage, modelCatalog, projectPaths, type ModelCatalog, type ResolvedShot, type ShotNote } from '@coreslopper/core';
import { fileStamp, sheetSource, shotCard, type ContactSheet, type ContactSheetCard } from './board-contact-sheet.js';
import { loadShotNotes, notesOfShot } from './board-shot-notes-file.js';
import { loadQueue, type QueueAttempt, type QueueEntry } from './queue.js';

// A shot's details on the board (ST-083): what the contact sheet's modal shows for one shot – its card, the prompts,
// the filed clip, and every attempt of its clip queue item with the verdict and the provider and model that made it.
// Read-only, built on every request like the contact sheet.

/** A file of the shot, relative to the project, served through the project file route. */
export interface ShotFile {
  path: string;
  modified: string;
}

/** One attempt of the shot's clip: `<out dir>/attempts/<shot>-a<n>.<ext>`. */
export interface ShotAttempt {
  n: number;
  /** The attempt's file; missing when it is no longer on disk. */
  file?: ShotFile;
  verdict?: 'pass' | 'fail';
  score?: number;
  provider?: string;
  /** From `assets/manifest.jsonl`; missing when no generation there matches the attempt. */
  model?: string;
  /** The attempt filed at the item's `out`: the accepted one, else the last that passed. */
  filed: boolean;
}

export type ShotDetail =
  | Exclude<ContactSheet, { status: 'ok' }>
  | { status: 'unknown'; shot: string }
  | {
      status: 'ok';
      card: ContactSheetCard;
      prompts: { keyframe?: string; video?: string };
      /** Only for a shot that generates a clip (`ai-clip`, `mixed`): the filed clip and the attempts. */
      clip?: { filed?: ShotFile; attempts: ShotAttempt[]; queueError?: string };
      /** The shot's notes (ST-084), drafts and sent ones, in the order added; `notesError` when the notes file is broken. */
      notes: ShotNote[];
      notesError?: string;
      /** The models the modal's "Provider → Model" rows offer per purpose and provider (ADR 0060). */
      catalog: ModelCatalog['purposes'];
    };

/** The lines of `assets/manifest.jsonl` a model can come from; a line that does not parse is left out, and its fields are checked where they are read. */
interface ManifestLine {
  operation?: unknown;
  provider?: unknown;
  model?: unknown;
  seed?: unknown;
  references?: unknown;
  status?: unknown;
}

async function manifestLines(projectDir: string): Promise<ManifestLine[]> {
  const raw = await readFile(projectPaths(projectDir).manifest, 'utf8').catch(() => '');
  return raw.split('\n').flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const value = JSON.parse(line) as unknown;
      return value && typeof value === 'object' && !Array.isArray(value) ? [value as ManifestLine] : [];
    } catch {
      return [];
    }
  });
}

/** Whether a manifest line is a successful generation (not the restore pass) with this seed, provider and a shared reference. */
function lineMatches(line: ManifestLine, attempt: QueueAttempt, references: string[]): boolean {
  return (
    line.status === 'ok' &&
    line.operation !== 'upscaleVideo' &&
    typeof line.seed === 'number' &&
    line.seed === attempt.seed &&
    (attempt.provider === undefined || line.provider === attempt.provider) &&
    (references.length === 0 || (Array.isArray(line.references) && line.references.some((ref) => references.includes(ref))))
  );
}

/**
 * The model of an attempt from the manifest. The lines that match its seed, provider and a reference of the queue item
 * (its start frame) are paired in order with the item's attempts that have the same seed and provider, the k-th
 * attempt with the k-th line – a replaced item starts its seeds again. When the counts do not line up (a cache hit
 * wrote a second line, a line is missing), the attempt's model is unknown rather than another attempt's. The restore
 * pass (`upscaleVideo`) carries the clip's seed too and is left out, so the model is the one that made the clip.
 */
function attemptModel(attempt: QueueAttempt, entry: QueueEntry, manifest: ManifestLine[]): string | undefined {
  if (attempt.seed === undefined) return undefined;
  const references = Array.isArray(entry.item.references) ? (entry.item.references as unknown[]).filter((ref): ref is string => typeof ref === 'string') : [];
  const lines = manifest.filter((line) => lineMatches(line, attempt, references));
  const peers = entry.attempts.filter((other) => other.seed === attempt.seed && other.provider === attempt.provider).sort((a, b) => a.n - b.n);
  if (lines.length !== peers.length) return undefined;
  const model = lines[peers.indexOf(attempt)]?.model;
  return typeof model === 'string' ? model : undefined;
}

/** The number of the attempt filed at `out`: the one `queue accept` names, else the last that passed. */
function filedAttempt(entry: QueueEntry): number | undefined {
  if (entry.status !== 'passed') return undefined;
  const accepted = /^accepted attempt (\d+)/.exec(entry.note ?? '');
  if (accepted) return Number(accepted[1]);
  return entry.attempts.filter((attempt) => attempt.verdict === 'pass').at(-1)?.n;
}

/** The shot's clip item: the one filed at the shot's asset, else `clip:<shot>`, else the first clip item judged for it. */
function clipEntry(items: QueueEntry[], shot: ResolvedShot): QueueEntry | undefined {
  const own = items.filter((entry) => entry.kind === 'clip' && entry.review?.shot === shot.id);
  return own.find((entry) => shot.asset !== undefined && entry.out === shot.asset) ?? own.find((entry) => entry.id === `clip:${shot.id}`) ?? own[0];
}

async function shotClip(projectDir: string, shot: ResolvedShot): Promise<NonNullable<Extract<ShotDetail, { status: 'ok' }>['clip']>> {
  let items: QueueEntry[] = [];
  let queueError: string | undefined;
  try {
    items = loadQueue(projectPaths(projectDir).assets).items;
  } catch (error) {
    queueError = asErrorMessage(error);
  }
  const entry = clipEntry(items, shot);
  const filedPath = shot.asset ?? entry?.out;
  const filed = filedPath ? await fileStamp(projectDir, filedPath) : undefined;
  const manifest = entry?.attempts.length ? await manifestLines(projectDir) : [];
  const filedN = entry ? filedAttempt(entry) : undefined;
  const attempts = await Promise.all(
    [...(entry?.attempts ?? [])]
      .sort((a, b) => a.n - b.n)
      .map(async (attempt): Promise<ShotAttempt> => {
        const file = await fileStamp(projectDir, attempt.file);
        const model = attemptModel(attempt, entry!, manifest);
        return {
          n: attempt.n,
          ...(file ? { file } : {}),
          ...(attempt.verdict ? { verdict: attempt.verdict } : {}),
          ...(attempt.score !== undefined ? { score: attempt.score } : {}),
          ...(attempt.provider ? { provider: attempt.provider } : {}),
          ...(model ? { model } : {}),
          filed: attempt.n === filedN,
        };
      }),
  );
  return { ...(filed ? { filed } : {}), attempts, ...(queueError ? { queueError } : {}) };
}

/** GET /api/production/projects/<slug>/contact-sheet/<shot>: one shot's details for the contact sheet's modal. */
export async function shotDetail(projectDir: string, shotId: string): Promise<ShotDetail> {
  const source = await sheetSource(projectDir);
  if (source.status !== 'ok') return source;
  const shot = source.shots.find((candidate) => candidate.id === shotId);
  if (!shot) return { status: 'unknown', shot: shotId };
  const card = await shotCard(projectDir, shot, source.config, source.models);
  const prompts = {
    ...(shot.prompts?.keyframe ? { keyframe: shot.prompts.keyframe } : {}),
    ...(shot.prompts?.video ? { video: shot.prompts.video } : {}),
  };
  const generates = shot.source === 'ai-clip' || shot.source === 'mixed';
  let notes: ShotNote[] = [];
  let notesError: string | undefined;
  try {
    notes = notesOfShot(await loadShotNotes(projectDir), shot.id);
  } catch (error) {
    notesError = asErrorMessage(error);
  }
  return {
    status: 'ok',
    card,
    prompts,
    ...(generates ? { clip: await shotClip(projectDir, shot) } : {}),
    notes,
    ...(notesError ? { notesError } : {}),
    catalog: modelCatalog(source.models).purposes,
  };
}
