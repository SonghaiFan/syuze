import type { StoryNode } from "./types";

interface EditingFolder { id: string; stage: string; step_key: string; position: number }
export interface EditingColumn { key: string; index: number; plots: StoryNode[] }

/**
 * Chapters follow the Editing board's columns (its nine Reader steps): every column that holds
 * Plots is one chapter, in Reader order. Inside a column Plots read level by level, then top to bottom.
 */
export function editingColumns(nodes: StoryNode[], folders: EditingFolder[]): EditingColumn[] {
  const columns = new Map<number, EditingColumn & { ranked: { plot: StoryNode; level: number }[] }>();
  for (const plot of nodes) {
    if (plot.kind !== "plot" || !plot.adopted_revision_id) continue;
    const folder = folders.find(f => f.id === plot.folder_id && f.stage === "editing");
    if (!folder) continue;
    const index = folder.position % 9;
    const column = columns.get(index) ?? { key: folder.step_key, index, plots: [], ranked: [] };
    column.ranked.push({ plot, level: Math.floor(folder.position / 9) });
    columns.set(index, column);
  }
  return [...columns.values()].sort((a, b) => a.index - b.index).map(({ key, index, ranked }) => ({
    key, index,
    plots: ranked.sort((a, b) => a.level - b.level || a.plot.y - b.plot.y || a.plot.x - b.plot.x).map(r => r.plot),
  }));
}
