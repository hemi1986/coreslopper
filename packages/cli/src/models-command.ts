import {
  ValidationError,
  loadModelsConfig,
  loadProject,
  modelCatalog,
  operationTable,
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

export function formatOperationTable(rows: OperationRow[]): string[] {
  const width = Math.max(...rows.map((row) => row.operation.length));
  return rows.map((row) => {
    const name = row.operation.padEnd(width);
    if (!row.resolution) return `  ✖ ${name}  ${row.problem}`;
    const { provider, model, entry, source } = row.resolution;
    return `  ${name}  ${provider} · ${model.label} (${entry.model}) · ${WHY[source]}`;
  });
}

export async function printProjectModels(projectDir: string, shotId?: string): Promise<void> {
  const project = await loadProject(projectDir);
  const shot = shotId ? project.storyboard?.shots.find((candidate) => candidate.id === shotId) : undefined;
  if (shotId && !shot) throw new ValidationError(`${shotId} is not in the storyboard.`);
  const catalog = modelCatalog(await loadModelsConfig());
  const rows = operationTable(catalog, project.config, shot ? { id: shot.id, choice: shot.model_choice } : undefined);
  console.log(`${project.config.title}${shot ? ` · ${shot.id}` : ''}: the model of every operation`);
  for (const line of formatOperationTable(rows)) console.log(line);
}
