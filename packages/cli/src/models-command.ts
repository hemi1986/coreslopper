import {
  ValidationError,
  loadModelsConfig,
  loadProject,
  modelCatalog,
  effectiveShotChoice,
  operationTable,
  resolvedModel,
  shotPickReason,
  type OperationRow,
  type ResolutionSource,
} from '@coreslopper/core';

// `models <project>` (ADR 0062): what every operation of a project – or of one storyboard shot – runs on, and why.
// It is the table the board wizard shows under "Per operation", for the terminal and the agent.

const WHY: Record<ResolutionSource, string> = {
  shot: "the shot's model_choice",
  project: "the project's model_choice",
  override: 'the batch provider',
  default: "the provider's default",
  local: 'local: the provider has no model for it',
};

/**
 * One line per operation. `hard` names the groups a hard shot takes from the project's hard picks: a row of such a
 * group that the shot's choice decided says so instead of "the shot's model_choice".
 */
export function formatOperationTable(rows: OperationRow[], hard: ReadonlySet<string> = new Set()): string[] {
  const width = Math.max(...rows.map((row) => row.operation.length));
  return rows.map((row) => {
    const name = row.operation.padEnd(width);
    if (!row.resolution) return `  ✖ ${name}  ${row.problem}`;
    const { provider, model, entry, source } = row.resolution;
    const why = source === 'shot' && hard.has(row.group) ? `the project's hard pick (model_choice.${row.group}_hard)` : WHY[source];
    // A model with settings names its preset and what the run sets: speed or LoRA, megapixels, upscale.
    const resolved = resolvedModel(row.resolution);
    const set = model.settings
      ? ` · ${Object.keys(model.settings)
          .filter((key) => resolved.params[key] !== undefined)
          .map((key) => `${key} ${String(resolved.params[key])}`)
          .join(', ')}`
      : '';
    return `  ${name}  ${provider} · ${resolved.label} (${entry.model})${set} · ${why}`;
  });
}

export async function printProjectModels(projectDir: string, shotId?: string): Promise<void> {
  const project = await loadProject(projectDir);
  const shot = shotId ? project.storyboard?.shots.find((candidate) => candidate.id === shotId) : undefined;
  if (shotId && !shot) throw new ValidationError(`${shotId} is not in the storyboard.`);
  const catalog = modelCatalog(await loadModelsConfig());
  const choice = shot ? effectiveShotChoice(shot, project.config.model_choice) : undefined;
  const rows = operationTable(catalog, project.config, shot ? { id: shot.id, choice } : undefined);
  console.log(`${project.config.title}${shot ? ` · ${shot.id}` : ''}: the model of every operation`);
  // Which pick a shot's clips and lip-sync run on: basic or hard, and why.
  if (shot) for (const group of ['video', 'lipsync'] as const) console.log(`  ${shotPickReason(shot, project.config.model_choice, group)}`);
  const projectChoice = project.config.model_choice;
  const hard = new Set(
    shot?.hard ? (['video', 'lipsync'] as const).filter((group) => !shot.model_choice?.[group] && projectChoice?.[`${group}_hard`]) : [],
  );
  for (const line of formatOperationTable(rows, hard)) console.log(line);
}
