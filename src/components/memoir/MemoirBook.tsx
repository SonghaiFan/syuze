"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { CaptureAsset } from "@/domain/capture/types";
import type { StoryNode, StoryRevision } from "@/domain/story/types";
import { readMemoir } from "@/domain/story/memoir";
import { CloseButton } from "@/components/ui/Panel";
import { useT } from "@/lib/i18n/LocaleProvider";
import { springFrames } from "@/spatial/spring.js";
import { presentationSpring } from "@/spatial/presentation-motion.js";
import { loadRatios, paginate, type Block, type MediaSpec, type PageData } from "./paginate";

/** gather: chapters fly into a book once · open: the bound book opens · none: already open. */
export type MemoirEntrance = "gather" | "open" | "none";
type Phase = "gather" | "closed" | "reading";
type Values = Record<string, number>;
type Layout = { spread: boolean; rail: boolean; W: number; H: number };
type Track = { el: HTMLElement; paint: (v: Values) => Keyframe };

const EASE = "cubic-bezier(0.22, 0.61, 0.36, 1)";
// Paper turns on a critically damped spring so a leaf lands without bouncing; boards are heavier.
const PAPER = { stiffness: 150, mass: 0.5, damping: 2 * Math.sqrt(150 * 0.5) };
const BOARD = { stiffness: 80, mass: 0.85, damping: 2 * Math.sqrt(80 * 0.85) };
const SHADE = 0.26;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad = (n: number) => String(n).padStart(2, "0");
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pageInset = (W: number) => clamp(W * 0.1, 26, 44);

function measureLayout(): Layout {
  const vw = innerWidth, vh = innerHeight;
  let H = clamp(vh - 190, 420, 660), W = H * 0.72;
  const spread = vw >= 900 && vw >= 2 * W + 64;
  if (!spread) { W = Math.min(W, vw - 28); H = W / 0.72; }
  return { spread, rail: spread && vw >= 2 * W + 2 * 296, W: Math.round(W), H: Math.round(H) };
}

/** Sample one spring and replay it on several elements, so transform and shading never drift apart. */
function play(tracks: Track[], from: Values, to: Values, velocity: Values, spring: object, delay = 0) {
  const samples = springFrames(from, to, velocity, spring) as unknown as { time: number; values: Values }[];
  const duration = samples[samples.length - 1].time * 1000;
  return tracks.map(({ el, paint }) => el.animate(samples.map(s => ({ ...paint(s.values), offset: duration ? s.time * 1000 / duration : 1 })), { duration, delay, easing: "linear", fill: "both" }));
}
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const settled = (anims: Animation[]) => Promise.all(anims.map(a => a.finished.catch(() => {})));

/** Words printed on the cover; the host decides them (the guest demo names its fictional family). */
export type MemoirCover = { eyebrow?: string; subtitle?: string; note?: string };

/** The same book for every project: it reads the memoir node, its chapter snapshots and their originals. */
export default function MemoirBook({ state, memoirId, entrance, leaving, cover, onClose, onEdit }: {
  state: { nodes: StoryNode[]; revisions: StoryRevision[]; captures: CaptureAsset[] };
  memoirId: string;
  entrance: MemoirEntrance;
  leaving: boolean;
  cover?: MemoirCover;
  onClose: () => void;
  /** Open the memoir as an editable document instead (history, sources, revisions). */
  onEdit: () => void;
}) {
  const { t } = useT();
  const memoir = readMemoir(state, memoirId);
  const revision = memoir?.revision, chapters = memoir?.chapters ?? [];
  const title = memoir?.node.title || "";

  const [phase, setPhase] = useState<Phase>(entrance === "none" ? "reading" : entrance === "gather" ? "gather" : "closed");
  const [layout, setLayout] = useState<Layout>();
  const [pages, setPages] = useState<PageData[]>([]);
  const [turned, setTurned] = useState(entrance === "none" ? 1 : 0); // leaves turned; 0 = closed
  const [used, setUsed] = useState(false);
  // Binding: the book arrives with its cover already open while pages fly in, then the cover closes. A real book has far more
  // pages than anyone waits for, so only a few stand for them; the sheets are fixed when binding starts, whatever chapters arrive later.
  const [gatherSheets] = useState(() => Array.from({ length: Math.max(4, chapters.length) }, (_, i) => chapters[i] ? { n: i + 1, title: chapters[i].node?.title } : null));
  const root = useRef<HTMLElement>(null), book = useRef<HTMLDivElement>(null), measure = useRef<HTMLDivElement>(null);
  const S = useRef(turned), busy = useRef(new Set<number>()), started = useRef(false), jump = useRef(0);
  const spread = layout?.spread ?? true;
  // Leaf 0 is the cover board; the rest carry two pages each (one in a narrow, single-page layout).
  const leafCount = pages.length ? (spread ? pages.length / 2 : pages.length) + 1 : 0;
  const last = leafCount - 1;
  // Imperative motion code reads this ref, never render-time closures, so one copy serves every handler.
  const ready = pages.length > 0;
  const live = useRef({ layout, pages, phase, last });
  live.current = { layout, pages, phase, last };
  const leafPages = (i: number): [number, number] => spread ? [2 * i - 2, 2 * i - 1] : [i - 1, -1];
  const leafEl = (i: number) => root.current?.querySelector<HTMLElement>(`.memoir-leaf[data-i="${i}"]`) ?? null;
  const shiftOf = (angle: number) => live.current.layout?.spread ? -live.current.layout.W / 2 * (1 + angle / 180) : 0;
  const shades = (leaf: HTMLElement) => [...leaf.querySelectorAll<HTMLElement>(".memoir-shade")];

  /** Resting pose for every leaf: turned leaves lie on the left, the rest stack on the right. */
  const rest = () => {
    const { last, layout } = live.current;
    for (let i = 0; i <= last; i++) {
      const leaf = leafEl(i); if (!leaf || busy.current.has(i)) continue;
      const flipped = i < S.current;
      leaf.style.transform = flipped ? "rotateY(-180deg)" : "none";
      leaf.style.zIndex = String(flipped ? i + 1 : last + 2 - i);
      shades(leaf).forEach(el => { el.style.opacity = ""; });
    }
    if (book.current) book.current.style.transform = S.current === 0 && layout?.spread ? `translateX(${shiftOf(0)}px)` : "none";
  };

  const pose = (i: number, angle: number) => {
    const leaf = leafEl(i); if (!leaf) return;
    leaf.style.zIndex = "1000";
    leaf.style.transform = `rotateY(${angle}deg)`;
    shades(leaf).forEach(el => { el.style.opacity = String(Math.sin(Math.abs(angle) * Math.PI / 180) * SHADE); });
    if (i === 0 && book.current) book.current.style.transform = `translateX(${shiftOf(angle)}px)`;
  };

  /** Spring leaf `i` from `from` to a resting angle (0 = right, -180 = left), carrying release speed. */
  const settle = async (i: number, from: number, to: number, velocity = 0) => {
    const leaf = leafEl(i); if (!leaf) return;
    busy.current.add(i);
    leaf.style.zIndex = "1000";
    if (!reduced() && Math.abs(from - to) > 0.01) {
      const tracks: Track[] = [{ el: leaf, paint: v => ({ transform: `rotateY(${v.a}deg)` }) }, ...shades(leaf).map(el => ({ el, paint: (v: Values) => ({ opacity: Math.sin(Math.abs(v.a) * Math.PI / 180) * SHADE }) }))];
      if (i === 0 && book.current) tracks.push({ el: book.current, paint: v => ({ transform: `translateX(${shiftOf(v.a)}px)` }) });
      const anims = play(tracks, { a: from }, { a: to }, { a: velocity }, i === 0 ? BOARD : PAPER);
      await settled(anims);
      // Commit the resting pose first, then drop the animations.
      leaf.style.transform = to === 0 ? "none" : "rotateY(-180deg)";
      if (i === 0 && book.current) book.current.style.transform = to === 0 && live.current.layout?.spread ? `translateX(${shiftOf(0)}px)` : "none";
      anims.forEach(a => a.cancel());
    }
    busy.current.delete(i);
    rest();
  };

  const step = (dir: 1 | -1, user = true) => {
    const s = S.current, i = dir > 0 ? s : s - 1;
    if (i < 0 || i > live.current.last || busy.current.has(i)) return false;
    S.current = s + dir; setTurned(S.current); if (user) setUsed(true);
    void settle(i, dir > 0 ? 0 : -180, dir > 0 ? -180 : 0);
    return true;
  };
  const goTo = async (target: number) => {
    const token = ++jump.current;
    while (S.current !== target && token === jump.current) {
      if (!step(target > S.current ? 1 : -1)) break;
      await wait(reduced() ? 0 : 80);
    }
  };

  // Lay the pages out for this viewport: real measured text and photos, flowed into fixed-height pages.
  const run = useRef(0);
  const relayout = async () => {
    const el = root.current, box = measure.current; if (!el || !box) return;
    const token = ++run.current;
    const next = measureLayout(), px = pageInset(next.W);
    el.style.setProperty("--page-w", `${next.W}px`);
    el.style.setProperty("--page-h", `${next.H}px`);
    el.style.setProperty("--page-px", `${px}px`);
    box.style.width = `${next.W - 2 * px}px`;
    const found = chapters.map(c => c.media);
    const ratio = await loadRatios(found.flat().filter(m => m.kind === "image").map(m => m.url));
    if (token !== run.current || !root.current) return;
    const text = chapters.map(({ node, revision }, i) => ({
      title: node?.title || "", body: (revision?.body || "").replace(/^# .+\n+/, ""),
      media: found[i].map((m): MediaSpec => ({ ...m, caption: m.caption || t(m.kind === "image" ? "Photo" : "Voice note"), ratio: ratio(m.url) })),
    }));
    const flowed = paginate(box, next.H - 100, text, next.spread, n => t("CHAPTER {n}", { n }));
    setLayout(next); setPages(flowed);
  };
  const again = useRef(relayout);
  again.current = relayout; // handlers installed once must still see the latest chapters and locale
  useLayoutEffect(() => {
    void again.current();
    let timer = 0;
    const onResize = () => { clearTimeout(timer); timer = window.setTimeout(() => void again.current(), 160); };
    addEventListener("resize", onResize);
    void document.fonts?.ready.then(() => { if (root.current) void again.current(); });
    return () => { clearTimeout(timer); run.current++; removeEventListener("resize", onResize); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Chapters that land while the book is being read are added to it: flow the pages again.
  const chapterKey = chapters.map(c => c.revision?.id).join(",");
  const seenKey = useRef(chapterKey);
  useEffect(() => { if (seenKey.current === chapterKey) return; seenKey.current = chapterKey; void again.current(); }, [chapterKey]);

  useLayoutEffect(() => {
    if (!pages.length) return;
    S.current = Math.min(S.current, last + 1); setTurned(S.current);
    rest();
  }, [pages, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // Gather → bind → open. Started before paint so nothing flashes at its resting place.
  useLayoutEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const el = root.current!, q = (s: string) => el.querySelector<HTMLElement>(s)!;
    const veil = q(".memoir-veil"), leaves = q(".memoir-leaves"), bookEl = q(".memoir-book");
    const sheets = [...el.querySelectorAll<HTMLElement>(".memoir-sheet")];
    const anims: Animation[] = [];
    let alive = true;
    const track = (list: Animation[]) => { anims.push(...list); return settled(list); };
    // The whole memoir workspace comes in from the right on a spring; resolves to how long that takes (ms).
    const slideIn = () => {
      const [slide] = play([{ el, paint: v => ({ transform: `translateX(${v.x}px)` }) }], { x: innerWidth }, { x: 0 }, {}, { stiffness: 90, damping: 18, mass: 1 });
      void track([slide]);
      const duration = Number(slide.effect?.getTiming().duration) || 700;
      void wait(duration + 40).then(() => { if (alive) slide.cancel(); });
      return duration;
    };
    const fade = (node: HTMLElement, from: number, to: number, duration: number, delay = 0) => track([node.animate([{ opacity: from }, { opacity: to }], { duration, delay, easing: EASE, fill: "both" })]);
    if (entrance === "none" || reduced()) { S.current = 1; setTurned(1); rest(); setPhase("reading"); return; }
    void (async () => {
      if (entrance === "gather") {
        // The memoir is the fourth workspace, to the right of Editing: the canvas keeps travelling right
        // (the board drifts away on the host's side) and the empty book arrives. Then the chapters come in
        // from the left, the way they were left, and settle into the book's shell as one stack.
        // The cover is thrown open to the left before the book arrives.
        S.current = 1; setTurned(1); rest();
        const arrive = slideIn();
        void fade(veil, 1, 1, 1);
        const n = sheets.length, W = live.current.layout?.W ?? 400, startX = -(innerWidth / 2 + W + 60), lead = arrive * 0.45;
        const to = (i: number) => ({ x: (n - 1 - i) * 1.5, y: (n - 1 - i) * 1.5, r: 0, s: 1 });
        await Promise.all(sheets.map((sheet, i) => {
          const delay = lead + i * 90;
          void fade(sheet, 0, 1, 1, delay);
          return track(play([{ el: sheet, paint: v => ({ transform: `translate(${v.x}px,${v.y}px) rotate(${v.r}deg) scale(${v.s})` }) }],
            { x: startX - i * 36, y: 24 + (i - (n - 1) / 2) * 18, r: -9 + i * 2, s: 0.6 }, to(i), {}, presentationSpring(true), delay));
        }));
        if (!alive) return;
        // Bind: the cloth cover swings shut over the pages (the book slides to the middle with it) and the loose sheets
        // sink behind it.
        sheets.forEach(sheet => void fade(sheet, 1, 0, 150, 200));
        S.current = 0; setTurned(0);
        await settle(0, -180, 0);
        if (!alive) return;
        setPhase("closed");
        await wait(240);
      } else {
        const arrive = slideIn();
        void fade(veil, 1, 1, 1);
        const rest = bookEl.style.transform || "none";
        const pop = bookEl.animate([{ opacity: 0, transform: `${rest} translateY(4px) scale(0.985)` }, { opacity: 1, transform: rest }], { duration: 220, easing: EASE, fill: "both" });
        void track([pop]);
        await wait(Math.max(320, arrive));
        pop.cancel(); // a held fill would pin the book at its closed position

      }
      if (!alive) return;
      await wait(160);
      if (!alive) return;
      step(1, false);  // the cover turns on its spine and the book slides to centre
      await wait(900);
      if (!alive) return;
      setPhase("reading");
    })();
    return () => { alive = false; anims.forEach(a => a.cancel()); };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Turning pages: click either page, drag it with the pointer, or use the arrow keys.
  const drag = useRef<{ i: number; forward: boolean; x: number; moved: boolean; angle: number; trail: { x: number; t: number }[] } | null>(null);
  const reach = () => (live.current.layout?.W ?? 400) * (spread ? 1.4 : 1);
  const onDown = (event: ReactPointerEvent) => {
    if (live.current.phase !== "reading" || (event.target as HTMLElement).closest("a,button")) return;
    const rect = book.current!.getBoundingClientRect(), { W, spread: two } = live.current.layout!;
    const forward = two ? event.clientX >= rect.left + rect.width / 2 : event.clientX >= rect.left + W * 0.35;
    const i = forward ? S.current : S.current - 1;
    if (i < 0 || i > live.current.last || busy.current.has(i)) return;
    drag.current = { i, forward, x: event.clientX, moved: false, angle: forward ? 0 : -180, trail: [{ x: event.clientX, t: performance.now() }] };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onMove = (event: ReactPointerEvent) => {
    const d = drag.current; if (!d) return;
    const dx = event.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 6) return;
    d.moved = true;
    d.angle = clamp((d.forward ? 0 : -180) + 180 * dx / reach(), -180, 0);
    d.trail.push({ x: event.clientX, t: performance.now() });
    if (d.trail.length > 5) d.trail.shift();
    pose(d.i, d.angle);
  };
  const onUp = () => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (!d.moved) { step(d.forward ? 1 : -1); return; }
    const a = d.trail[0], b = d.trail[d.trail.length - 1];
    const velocity = b.t > a.t ? 180 * ((b.x - a.x) / (b.t - a.t) * 1000) / reach() : 0; // deg/s
    const flipped = d.angle + velocity * 0.12 < -90;
    if (d.forward === flipped) { S.current += d.forward ? 1 : -1; setTurned(S.current); setUsed(true); }
    void settle(d.i, d.angle, flipped ? -180 : 0, velocity);
  };
  const api = useRef({ step });
  api.current = { step };
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target as Element | null)?.closest?.("input,textarea,select,[contenteditable]")) { event.preventDefault(); close.current(); return; }
      if (live.current.phase !== "reading" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") api.current.step(1);
      else if (event.key === "ArrowLeft" || event.key === "PageUp") api.current.step(-1);
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const spreadOf = (index: number) => spread ? index / 2 + 1 : index + 1;
  const chapterStart = (ci: number) => pages.findIndex(p => p.kind === "text" && p.chapter === ci && p.head);
  const open = (ci: number) => (event: MouseEvent) => { event.preventDefault(); void goTo(spreadOf(chapterStart(ci))); };
  const visible = turned < 1 ? [] : spread ? [2 * turned - 3, 2 * turned - 2] : [turned - 1];
  const active = clamp(Math.max(-1, ...visible.map(i => { const p = pages[i]; return p?.kind === "text" ? p.chapter : -1; })), -1, chapters.length - 1);
  const download = () => { if (!revision) return; const url = URL.createObjectURL(new Blob([revision.body], { type: "text/markdown;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = `${title || "memoir"}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };

  const block = (b: Block, key: number, active: boolean): ReactNode => b.kind === "p"
    ? <p key={key} className={b.cont ? "cont" : undefined}>{b.text}</p>
    : b.kind === "image"
      ? <figure key={key} className="memoir-figure"><img src={b.url} alt={b.caption} draggable={false} style={{ width: b.w, height: b.h }} /><figcaption>{b.caption}</figcaption></figure>
      : <MemoirAudio key={key} url={b.url} caption={b.caption} active={active} />;
  const folio = (index: number, body: ReactNode) => <>
    {body}
    <small className={`memoir-folio ${index % 2 === 0 ? "right" : "left"}`}>{pages[index]?.kind === "text" ? index + 1 : ""}</small>
  </>;
  const face = (index: number): ReactNode => {
    const page = pages[index];
    if (!page || page.kind === "blank") return null;
    if (page.kind === "note") return cover?.note ? <div className="memoir-note"><p>{title}</p><small>{cover.note}</small></div> : null;
    if (page.kind === "toc") return <div className="memoir-toc">
      <header><h2>{title}</h2><small>{t("{n} chapters", { n: chapters.length })}</small></header>
      <ol>{chapters.map(({ node }, i) => <li key={node?.id ?? i} style={{ "--i": i } as CSSProperties}><a href={`#memoir-chapter-${i}`} onClick={open(i)}><small>{pad(i + 1)}</small><span>{node?.title}</span></a></li>)}</ol>
      <footer><button className="btn btn-outline" onClick={download}>{t("Download Markdown")}</button><button className="btn" onClick={onEdit}>{t("Edit as document")}</button></footer>
    </div>;
    const chapter = chapters[page.chapter]?.node;
    return folio(index, <div className="memoir-text">
      {!page.head && <small className="memoir-running">{index % 2 === 0 ? chapter?.title : title}</small>}
      {page.head && <div className="memoir-chap-head"><small>{t("CHAPTER {n}", { n: page.chapter + 1 })}</small><h2>{chapter?.title}</h2></div>}
      {page.blocks.map((b, j) => block(b, j, visible.includes(index)))}
    </div>);
  };

  const edgeR = clamp((last - turned + 1) * 0.8, 0, 4), edgeL = clamp(Math.max(0, turned - 1) * 0.8, 0, 4);
  const coverArt = <div className="memoir-cover">
    <span className="memoir-groove" />
    <small>{cover?.eyebrow ?? t("Memoir")}</small>
    <div><div className="memoir-cover-title font-serif-display">{title}</div>{cover?.subtitle && <p className="memoir-cover-sub">{cover.subtitle}</p>}</div>
    <small>{cover?.note ?? ""}</small>
  </div>;

  return <main ref={root} className={`memoir${entrance === "none" ? " animate-fade" : ""}`} data-phase={phase} data-mode={spread ? "spread" : "single"} data-rail={layout?.rail || undefined} data-opened={turned > 0 || undefined} data-leaving={leaving || undefined} aria-label={t("Finished memoir")}
    style={{ "--p": leafCount > 1 ? turned / leafCount : 0, "--edge-r": `${edgeR}px`, "--edge-l": `${edgeL}px` } as CSSProperties}>
    <div className="memoir-veil" />
    <div className="memoir-progress" aria-hidden="true" />
    <h1 className="sr-only">{title}</h1>
    <div className="memoir-close floating animate-pop"><CloseButton label={t("Close memoir")} onClick={onClose} autoFocus /></div>
    <div className="memoir-text memoir-measure" ref={measure} aria-hidden="true" />
    <div className="memoir-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={book} className="memoir-book">
        <div className="memoir-gather" aria-hidden="true">{phase === "gather" && gatherSheets.map((sheet, i) => <article key={i} className={`memoir-sheet${sheet ? "" : " blank"}`}>{sheet && <><small>{t("CHAPTER {n}", { n: sheet.n })}</small><h2>{sheet.title}</h2><span>{title}</span></>}</article>)}</div>
        <span className="memoir-ground right" /><span className="memoir-ground left" data-on={turned > 0 || undefined} />
        <span className="memoir-board memoir-cloth"><span className="memoir-endpaper" /></span>
        <span className="memoir-edge right" /><span className="memoir-edge left" />
        <div className="memoir-leaves">
          {pages.length > 0 && Array.from({ length: leafCount }, (_, i) => {
            const [front, back] = leafPages(i);
            return <div key={i} className="memoir-leaf" data-i={i}>
              <div className="memoir-face front">{i === 0 ? <div className="memoir-cloth memoir-fill">{coverArt}</div> : face(front)}<span className="memoir-shade" /></div>
              <div className="memoir-face back">{i === 0 ? <div className="memoir-cloth memoir-fill"><span className="memoir-endpaper" /></div> : back >= 0 ? face(back) : null}<span className="memoir-shade" /></div>
            </div>;
          })}
        </div>
      </div>
    </div>
    {phase === "reading" && <nav className="memoir-rail floating animate-pop" aria-label={t("Chapter list")}>
      <span className="memoir-rail-thumb" aria-hidden="true" style={{ "--i": Math.max(active, 0), opacity: active < 0 ? 0 : 1 } as CSSProperties} />
      {chapters.map(({ node }, i) => <a key={node?.id ?? i} href={`#memoir-chapter-${i}`} onClick={open(i)} aria-current={active === i ? "location" : undefined}><small>{pad(i + 1)}</small><span>{node?.title}</span></a>)}
    </nav>}
    {phase === "reading" && <div className="memoir-turn floating animate-pop" role="group" aria-label={t("Turn pages")}>
      <button type="button" className="fb-icon-btn" aria-label={t("Previous page")} title={t("Previous page")} disabled={turned <= 0} onClick={() => step(-1)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" /></svg></button>
      <span role="status" aria-live="polite">{turned > 0 ? `${turned} / ${last + 1}` : "–"}</span>
      <button type="button" className="fb-icon-btn" aria-label={t("Next page")} title={t("Next page")} disabled={turned > last} onClick={() => step(1)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg></button>
    </div>}
    {phase === "reading" && !used && <p className="memoir-hint" role="note">{t("Click a page, drag its corner, or press ← →")}</p>}
  </main>;
}

/** A voice note set into the page: play or pause, a hairline of progress, elapsed time. */
function MemoirAudio({ url, caption, active }: { url: string; caption: string; active: boolean }) {
  const { t } = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false), [time, setTime] = useState(0), [total, setTotal] = useState(0);
  useEffect(() => { if (!active) audio.current?.pause(); }, [active]); // a note stops when its page is turned away
  useEffect(() => () => audio.current?.pause(), []);
  const label = playing ? t("Pause voice note") : t("Play voice note");
  return <div className="memoir-audio">
    <button type="button" className="memoir-audio-play" aria-label={label} title={label} aria-pressed={playing} onClick={() => { const a = audio.current!; if (a.paused) void a.play(); else a.pause(); }}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">{playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13l10.5-6.5z" />}</svg>
    </button>
    <span className="memoir-audio-body"><span>{caption}</span><i style={{ "--p": total ? time / total : 0 } as CSSProperties} /></span>
    <small>{total ? clock(playing || time ? time : total) : ""}</small>
    <audio ref={audio} src={url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setTime(0); }}
      onTimeUpdate={e => setTime(e.currentTarget.currentTime)} onLoadedMetadata={e => setTotal(e.currentTarget.duration)} />
  </div>;
}
