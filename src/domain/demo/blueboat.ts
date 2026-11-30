import pack from "./blueboat.json";
import type { StoryKind } from "@/domain/story/types";
export { pack };
export async function demoId(projectId: string, key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${pack.id}:${projectId}:${key}`));
  const h = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
const plots = [...pack.plots, ...pack.plotVariants];
const chapters = [...pack.chapters, ...pack.chapterVariants];
const prose = (body: string) => body.replace(/^# [^\n]*\n+/, "");
export async function preparedDraft(projectId: string, kind: StoryKind, sourceIds: string[], nodes: {id:string;title:string}[] = []) {
  const upstream = kind === "plot" ? pack.fragments : kind === "chapter" ? plots : chapters;
  if (kind !== "fragment") {
    sourceIds = await Promise.all(sourceIds.map(async id => {
      const node = nodes.find(n => n.id === id);
      const item = upstream.find(r => r.title === node?.title);
      return item ? demoId(projectId,item.key) : id;
    }));
  }
  const rows = kind === "fragment" ? pack.fragments : kind === "plot" ? plots : kind === "chapter" ? chapters : [pack.memoir];
  for (const row of rows) {
    const ids = await Promise.all(row.sources.map(k => demoId(projectId, k + (kind === "fragment" ? ":capture" : ""))));
    if (ids.length === sourceIds.length && ids.every((id,i) => kind === "chapter" || kind === "memoir" ? id === sourceIds[i] : sourceIds.includes(id))) return row;
  }
  // A partial book during binding uses the same finished chapter copy as the final book.
  // Rearranged known Plots likewise use their prepared chapter prose, never raw Fragment text.
  if ((kind === "chapter" || kind === "memoir") && sourceIds.length) {
    const prepared = await Promise.all(sourceIds.map(async id => {
      for (const chapter of chapters) {
        const key = kind === "memoir" ? chapter.key : chapter.sources.length === 1 ? chapter.sources[0] : null;
        if (key && await demoId(projectId, key) === id) return chapter;
      }
      return null;
    }));
    if (prepared.every(chapter => chapter !== null)) {
      const title = kind === "memoir" ? pack.memoir.title : prepared.map(chapter => chapter.title.replace(/^第[一二三四五六七八九十]+章：/, "")).join(" · ");
      return { title, body: `# ${title}\n\n` + prepared.map(chapter => kind === "memoir" ? `## ${chapter.title}\n\n${prose(chapter.body)}` : prose(chapter.body)).join("\n\n") };
    }
  }
  return null;
}
