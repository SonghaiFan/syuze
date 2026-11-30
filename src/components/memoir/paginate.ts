/** A block of a printed page: running text, a tipped-in photo, or a playable voice note. */
export type Block =
  | { kind: "p"; text: string; cont: boolean }
  | { kind: "image"; id: string; url: string; caption: string; w: number; h: number }
  | { kind: "audio"; id: string; url: string; caption: string };

/** A single printed page of the memoir. Chapters open on a right-hand page in a two-page spread. */
export type PageData =
  | { kind: "toc" }
  | { kind: "note" }
  | { kind: "blank" }
  | { kind: "text"; chapter: number; head: boolean; blocks: Block[] };

export type MediaSpec = { id: string; kind: "image" | "audio"; url: string; caption: string; ratio: number };
export type ChapterText = { title: string; body: string; media: MediaSpec[] };

const BREAKS = "。！？；”」』）.!?;";
/** A photo never takes more than this share of a page, so text always keeps company with it. */
const PHOTO_SHARE = 0.45;

/** Natural width / height of each photo, cached; unreadable images fall back to a 4:3 print. */
const ratios = new Map<string, number>();
export async function loadRatios(urls: string[]) {
  await Promise.all(urls.filter(url => !ratios.has(url)).map(url => new Promise<void>(resolve => {
    const img = new Image();
    img.onload = () => { ratios.set(url, img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 4 / 3); resolve(); };
    img.onerror = () => { ratios.set(url, 4 / 3); resolve(); };
    img.src = url;
  })));
  return (url: string) => ratios.get(url) ?? 4 / 3;
}

/** The exact markup React renders for a non-text block, so measured and printed heights agree. */
function blockNode(block: Block) {
  const el = document.createElement(block.kind === "image" ? "figure" : "div");
  if (block.kind === "image") {
    const img = document.createElement("img"), caption = document.createElement("figcaption");
    el.className = "memoir-figure";
    img.style.width = `${block.w}px`;
    img.style.height = `${block.h}px`;
    caption.textContent = block.caption;
    el.append(img, caption);
  } else if (block.kind === "audio") {
    const play = document.createElement("span"), body = document.createElement("span");
    el.className = "memoir-audio";
    play.className = "memoir-audio-play";
    body.className = "memoir-audio-body";
    body.textContent = block.caption;
    el.append(play, body);
  }
  return el;
}

/**
 * Flow chapters into fixed-height pages by measuring real text in `box` (a hidden `.memoir-text`
 * of the page's content width). Paragraphs split at the last sentence end that fits; photos and
 * voice notes are placed between paragraphs, evenly through the chapter, and never split.
 */
export function paginate(box: HTMLElement, limit: number, chapters: ChapterText[], spread: boolean, label: (n: number) => string): PageData[] {
  const pages: PageData[] = [{ kind: "toc" }];
  if (spread) pages.push({ kind: "note" });
  const width = box.clientWidth;

  const head = (n: number, title: string) => {
    const el = document.createElement("div");
    el.className = "memoir-chap-head";
    const small = document.createElement("small"), h2 = document.createElement("h2");
    small.textContent = label(n);
    h2.textContent = title;
    el.append(small, h2);
    return el;
  };
  const para = (text: string, cont: boolean) => {
    const p = document.createElement("p");
    if (cont) p.className = "cont";
    p.textContent = text;
    return p;
  };
  const fits = (node: HTMLElement) => {
    box.appendChild(node);
    const ok = box.offsetHeight <= limit;
    box.removeChild(node);
    return ok;
  };
  const print = (spec: MediaSpec): Block => {
    if (spec.kind === "audio") return { kind: "audio", id: spec.id, url: spec.url, caption: spec.caption };
    const h = Math.round(Math.min(width / spec.ratio, limit * PHOTO_SHARE));
    return { kind: "image", id: spec.id, url: spec.url, caption: spec.caption, w: Math.round(h * spec.ratio), h };
  };

  chapters.forEach((chapter, ci) => {
    if (spread && pages.length % 2 === 1) pages.push({ kind: "blank" });
    box.replaceChildren(head(ci + 1, chapter.title));
    let page: Extract<PageData, { kind: "text" }> = { kind: "text", chapter: ci, head: true, blocks: [] };
    // A photo that does not fit waits and is set at the top of the next page; the text flows on meanwhile.
    const held: Block[] = [];
    const set = (block: Block) => { box.appendChild(blockNode(block)); page.blocks.push(block); };
    const release = () => { while (held.length && (!page.blocks.length || fits(blockNode(held[0])))) set(held.shift()!); };
    const turn = () => {
      pages.push(page);
      page = { kind: "text", chapter: ci, head: false, blocks: [] };
      box.replaceChildren();
      release();
    };

    // Reading order: paragraphs, with media dropped in at even intervals (never before the first paragraph).
    const paragraphs = chapter.body.split(/\n\n+/).map(s => s.trim()).filter(Boolean);
    const sequence: ({ text: string } | { media: MediaSpec })[] = paragraphs.map(text => ({ text }));
    chapter.media.forEach((media, k) => {
      const at = Math.max(1, Math.round((k + 1) * paragraphs.length / (chapter.media.length + 1)));
      sequence.splice(Math.min(at, paragraphs.length) + k, 0, { media });
    });

    for (const entry of sequence) {
      if ("media" in entry) {
        const block = print(entry.media);
        if (!held.length && (!page.blocks.length || fits(blockNode(block)))) set(block); else held.push(block);
        continue;
      }
      let rest = entry.text, cont = false;
      while (rest) {
        const whole = para(rest, cont);
        if (fits(whole)) {
          box.appendChild(whole);
          page.blocks.push({ kind: "p", text: rest, cont });
          break;
        }
        // Largest prefix that fits, then back off to a sentence end when one is close.
        let lo = 0, hi = rest.length;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (fits(para(rest.slice(0, mid), cont))) lo = mid; else hi = mid - 1;
        }
        if (lo === 0) {
          if (page.blocks.length) { turn(); continue; }
          lo = 1;
        }
        let cut = lo;
        for (let i = lo - 1; i >= Math.max(1, lo - 28); i--) if (BREAKS.includes(rest[i - 1])) { cut = i; break; }
        const text = rest.slice(0, cut);
        box.appendChild(para(text, cont));
        page.blocks.push({ kind: "p", text, cont });
        rest = rest.slice(cut).replace(/^\s+/, "");
        cont = true;
        turn();
      }
    }
    while (held.length) turn();
    if (page.blocks.length || page.head) pages.push(page);
  });
  box.replaceChildren();
  if (spread && pages.length % 2 === 1) pages.push({ kind: "blank" });
  return pages;
}
