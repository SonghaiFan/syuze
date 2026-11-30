import {
  fitBoardCamera,
  frameBoardCamera,
  phaseBoardCamera,
  centerCameraOnItem,
} from "./camera-layout.js";
import { createBoardPanels } from "./board-panels.js";
import { createContextMenu } from "./context-menu.js";
// Maintained syuze canvas runtime. Upstream imports are staged for manual review.
import { el, svg, button } from "./dom.js";
import { snapTranslation } from "./alignment.js";
import { releaseFolderContents } from "./folder-actions.js";
import { createItemCard } from "./card-content.js";
import { folderContentsLayout } from "./folder-container.js";
import {
  renderFolderAppearance,
  sideFolderPocket,
} from "./folder-appearance.js";
import { createDemoPointer } from "./demo-selection.js";
import { renderDevelopmentTable } from "./development-table.js";
import { createVoiceControls } from "./voice-item.js";
import { createAssetPreview } from "./asset-preview.js";
import { hubOf, radialStackLayout } from "./stack-radial.js";
import {
  beginPhasePan,
  playPhasePan,
  arriveInPhase,
  endPhasePan,
  isForward,
  thingKey,
} from "./phase-transition.js";
import { createDocumentView } from "./document-view.js";
import {
  resizeCard,
  DOCUMENT_SIZE,
  createDocument,
  createItem,
  screenToWorld,
  zoomAt,
  selectedBounds,
  rectIntersects,
  validateDocument,
  History,
  createStack,
  unstackItems,
  translateItems,
  normalizeStacks,
  stackScatterLayout,
  canFileItems,
  fileItems,
  nativeFolderDropContains,
  nativeFolderDropMotionAllows,
} from "./model.js";
import {
  captureRects,
  animateLayout,
  animateCamera,
  animateFolderLid,
  createVelocityTracker,
} from "./motion.js";

import {
  nativeMotionSpring,
  nativePullShouldDetach,
  springFrames,
} from "./spring.js";

export function mount(root, bridge) {
  const listeners = [];
  const listen = (t, e, f, o) => {
    t.addEventListener(e, f, o);
    listeners.push(() => t.removeEventListener(e, f, o));
  };
  const $ = (selector) => root.querySelector(selector);
  root.querySelectorAll("#help dd").forEach((node) => {
    if (node.textContent === "⌘ S · ⌘ Shift S")
      node.textContent = "⌥ S · ⌥ Shift S";
  });
  const colors = {
    neutral: "#f7f9f9",
    yellow: "#f9edab",
    pink: "#f5d8df",
    blue: "#d5eafa",
    mint: "#c7f1e8",
  };
  const viewport = $("#viewport"),
    world = $("#world"),
    history = new History();
  let doc = createDocument(),
    folderId = null,
    selection = new Set(),
    mode = "select",
    space = false,
    gesture = null,
    editId = null,
    saveTimer = null,
    toastTimer = null,
    renderFrame = null,
    dirty = false,
    revision = 0;
  const nodes = new Map(),
    parkedNodes = new Map(),
    audioPlayers = new Set();
  const folderGroups = new Map();
  let folderFlight = null,
    folderFlightToken = 0;
  const filing = new Map(),
    folderPocketStyles = new Map();
  let stackCamera = null,
    expandedStack = null,
    scatter = new Map(),
    dropCandidate = null,
    dropSince = 0,
    previewState = null;
  const stackMembers = (id) => doc.items.filter((i) => i.parentStack === id);
  const displayItem = (item) =>
    scatter.has(item.id)
      ? { ...item, ...scatter.get(item.id) }
      : folderFlight?.layout.has(item.id)
        ? { ...item, ...folderFlight.layout.get(item.id) }
        : item;
  const selectionWithStacks = () => {
    const ids = new Set(selection);
    for (const item of selected())
      if (item.parentStack && item.parentStack !== expandedStack)
        stackMembers(item.parentStack).forEach((i) => ids.add(i.id));
    return doc.items.filter((i) => ids.has(i.id) && !i.fixed);
  };
  const currentCanvas = () =>
    doc.canvases.find((c) => c.id === doc.currentCanvas);
  const currentFolder = () => doc.items.find((i) => i.id === folderId);
  const camera = () =>
    folderId
      ? (currentFolder().viewport ||= { x: 100, y: 100, scale: 1 })
      : currentCanvas().viewport;
  const visible = () =>
    doc.items.filter(
      (i) =>
        i.canvasId === doc.currentCanvas &&
        (i.folderId === folderId ||
          (folderFlight && i.folderId === folderFlight.id) ||
          filing.has(i.id)),
    );
  const selected = () => doc.items.filter((i) => selection.has(i.id));
  const worldPoint = (e) =>
    screenToWorld({ x: e.clientX, y: e.clientY }, camera());
  const center = () =>
    screenToWorld({ x: innerWidth / 2, y: innerHeight / 2 }, camera());
  function toast(text) {
    $("#toast").textContent = text;
    $("#toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($("#toast").hidden = true), 3200);
  }
  function checkpoint() {
    history.push(doc);
  }
  function save(delay = 180) {
    revision++;
    dirty = true;
    $("#save-state").textContent = bridge.ephemeral
      ? "体验中 · 不保存"
      : "Saving…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, delay);
  }
  async function persist() {
    if (gesture) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persist, 180);
      return;
    }
    try {
      const savingRevision = revision;
      await bridge.save(doc);
      if (savingRevision === revision) {
        dirty = false;
        $("#save-state").textContent = bridge.ephemeral
          ? "体验中 · 不保存"
          : "Saved";
      }
    } catch (error) {
      dirty = true;
      console.error(error);
      $("#save-state").textContent = "Not saved";
      toast("Could not save your changes.");
    }
  }
  function applyCamera() {
    const c = camera();
    world.style.transform = `translate(${c.x}px,${c.y}px) scale(${c.scale})`;
    $("#zoom-level").textContent = `${Math.round(c.scale * 100)}%`;
  }
  function setCamera(next) {
    Object.assign(camera(), next);
    applyCamera();
    save();
  }
  const viewportSize = () => ({ width: innerWidth, height: innerHeight });
  function fit(persistIt = true) {
    const from = getComputedStyle(world).transform;
    const bounds = selectedBounds(visible().map(displayItem));
    Object.assign(camera(), fitBoardCamera(bounds, viewportSize()));
    applyCamera();
    if (persistIt) {
      animateCamera(world, from, world.style.transform);
      save();
    }
  }
  function voiceBar(item) {
    return createVoiceControls(item, audioPlayers);
  }
  function applyItemAppearance(node, item) {
    node.classList.add(item.type);
    node.classList.toggle("soft", item.radiusKind !== 0);
    node.classList.toggle(
      "voice-item",
      item.noteType === "voice" || !!item.audioUrl,
    );
    if (item.type === "sticky" || item.type === "note")
      node.querySelector(".surface").style.background =
        item.type === "note" ? "#fff" : colors[item.color] || colors.neutral;
  }
  function makeItem(item) {
    const node = createItemCard(item, {
      el,
      svg,
      voiceBar,
      getDocument: () => doc,
      checkpoint,
      save,
      render,
      enterFolder,
    });
    node.addEventListener("pointerleave", () =>
      node.classList.remove("resize-dismissed"),
    );
    node.addEventListener(
      "pointerdown",
      (e) => {
        if (!e.target.closest(".handle"))
          node.classList.add("resize-dismissed");
      },
      true,
    );
    node.addEventListener("dblclick", (e) => {
      clearTimeout(folderClickTimer);
      if (e.target.closest("input,label,.voice-bar")) return;
      e.stopPropagation();
      const current = doc.items.find((i) => i.id === item.id);
      if (current?.type === "folder") return;
      openItem(current);
    });
    node.addEventListener("focus", () => {
      if (!gesture && !selection.has(item.id)) {
        selection = new Set([item.id]);
        updateSelection();
      }
    });
    applyItemAppearance(node, item);
    return node;
  }
  function positionNode(item, node) {
    // Other staggered groups may render while this node is still filing.
    if (filing.has(item.id)) return;
    const display = displayItem(item);
    node.style.setProperty("--paper-scale", String(item.width / 280));
    if (node._document && !node._document.content.dataset.open) {
      const width = Math.min(760, innerWidth - 44),
        pad = (item.width * 26) / 280,
        scale = (display.width - pad * 2) / width;
      const view = node._document,
        titleChanged =
          view.content.style.width !== width + "px" ||
          view.layoutTitle !== view.title.value;
      view.content.style.width = width + "px";
      view.content.style.transform = `translate(${pad}px,${(item.height * 29) / 280}px) scale(${scale})`;
      if (titleChanged) {
        view.title.style.height = "auto";
        view.title.style.height = view.title.scrollHeight + "px";
        view.layoutTitle = view.title.value;
      }
    }
    node.style.left = "0";
    node.style.top = "0";
    node.style.width = `${display.width}px`;
    node.style.height = `${display.height}px`;
    node.style.transform = `translate3d(${display.x}px,${display.y}px,0) rotate(${display.rotation}deg)`;
    const refolding =
        folderFlight?.closing && item.folderId === folderFlight.id,
      refoldOwner = refolding
        ? doc.items.find((i) => i.id === folderFlight.id)
        : null;
    if (refolding)
      node.style.transform = folderPocket(
        item,
        refoldOwner,
        !pocketMembers(refoldOwner).some((i) => i.id === item.id),
      );
    node.classList.toggle("folder-refolding", !!refolding);
    const pocketOwner =
      item.folderId &&
      item.folderId !== folderId &&
      item.folderId !== folderFlight?.id &&
      !filing.has(item.id)
        ? doc.items.find((i) => i.id === item.folderId)
        : null;
    node.classList.toggle("folder-pocket", !!pocketOwner);
    node.tabIndex = pocketOwner || refolding ? -1 : 0;
    if (pocketOwner || refolding) node.setAttribute("aria-hidden", "true");
    else node.removeAttribute("aria-hidden");
    if (pocketOwner) {
      node.style.transform = folderPocket(item, pocketOwner);
      node.style.pointerEvents = "none";
    } else if (!filing.has(item.id)) node.style.pointerEvents = "";
    let layer = (node._paintOrder || 0) * 10;
    if (pocketOwner)
      layer = [...filing.values()].some((f) => f.id === pocketOwner.id)
        ? 200000
        : (nodes.get(pocketOwner.id)?._paintOrder || 0) * 10 +
          1 +
          pocketMembers(pocketOwner).findIndex((i) => i.id === item.id);
    if (expandedStack && item.parentStack === expandedStack)
      layer = 700000 + (node._paintOrder || 0);
    if (
      folderFlight &&
      item.folderId === folderFlight.id &&
      !node.classList.contains("folder-exit-preview")
    )
      layer = refolding
        ? 200000 + pocketMembers(refoldOwner).findIndex((i) => i.id === item.id)
        : layer + 200000;
    if (folderFlight?.id === item.id) layer = 300000;
    if (filing.has(item.id)) layer = 400000;
    if ([...filing.values()].some((f) => f.id === item.id)) layer = 500000;
    if (item.type === "folder" && layer < 100000) layer += 9;
    node.style.zIndex = String(layer);
    if (node._folderBack) {
      if (!node._folderBack.isConnected) world.append(node._folderBack);
      Object.assign(node._folderBack.style, {
        width: node.style.width,
        height: node.style.height,
        transform: node.style.transform,
        zIndex: String(layer >= 100000 ? 199990 : layer - 9),
        opacity:
          folderFlight && !folderFlight.closing && item.id !== folderFlight.id
            ? ".12"
            : "1",
      });
    }
  }
  function render(animate = true) {
    renderDevelopmentTable(world, doc.developmentTable, {
      canAdd: bridge.canAddCharacter(),
      addCharacter: bridge.addCharacter,
    });
    for (const id of folderPocketStyles.keys())
      if (!doc.items.some((i) => i.id === id && i.type === "folder"))
        folderPocketStyles.delete(id);
    let normalized = false;
    for (const item of doc.items)
      if (item.type === "note") {
        if (
          item.width !== DOCUMENT_SIZE.width ||
          item.height !== DOCUMENT_SIZE.height ||
          item.rotation !== 0
        ) {
          Object.assign(item, DOCUMENT_SIZE, { rotation: 0 });
          normalized = true;
        }
        if (item.color !== "neutral" || item.radiusKind !== 1) {
          item.color = "neutral";
          item.radiusKind = 1;
          normalized = true;
        }
        if (item.stackRestore && item.stackRestore.rotation !== 0) {
          item.stackRestore.rotation = 0;
          normalized = true;
        }
      }
    if (normalized) save();
    const before = captureRects(nodes);
    normalizeStacks(doc.items);
    if (
      folderFlight &&
      !doc.items.some(
        (i) =>
          i.id === folderFlight.id &&
          i.folderId === folderId &&
          i.canvasId === doc.currentCanvas,
      )
    ) {
      folderFlight = null;
      folderFlightToken++;
      $("#folder-controls")?.remove();
    }
    // The last card left an open stack: it closes by itself, the camera gliding back to where it was.
    if (expandedStack && !stackMembers(expandedStack).length) {
      emptiedStackFrom = getComputedStyle(world).transform;
      resetStackView(true);
    }
    scatter = expandedStack
      ? (() => {
          // Sizes come from the items themselves (a card can grow while its stack is open); only positions come from where they are shown.
          const members = stackMembers(expandedStack).map((item) => ({
            ...displayItem(item),
            width: item.width,
            height: item.height,
          }));
          return hubOf(members) && members.length > 1
            ? radialStackLayout(members)
            : stackScatterLayout(members);
        })()
      : new Map();
    const shown = visible(),
      folderOwners = new Set(
        shown
          .filter((i) => i.type === "folder" && i.id !== folderFlight?.id)
          .map((i) => i.id),
      ),
      pocketChildren = [];
    for (const id of folderOwners)
      pocketChildren.push(...pocketMembers(doc.items.find((i) => i.id === id)));
    const current = [
        ...shown,
        ...pocketChildren.filter((i) => !shown.some((s) => s.id === i.id)),
      ],
      ids = new Set(current.map((i) => i.id));
    for (const [id, node] of nodes) {
      if (!ids.has(id)) {
        nodes.delete(id);
        node.querySelector("audio")?.pause();
        node.remove();
        node._folderBack?.remove();
        if (doc.items.some((i) => i.id === id)) parkedNodes.set(id, node);
        else {
          node._document?.editor.destroy();
          node._sticky?.editor.destroy();
          node.querySelector(".voice-bar")?.dispose();
        }
      }
    }
    for (const [id, node] of parkedNodes)
      if (!doc.items.some((i) => i.id === id)) {
        node._document?.editor.destroy();
        node._sticky?.editor.destroy();
        parkedNodes.delete(id);
      }
    const paintOrder = new Map(
      [...current]
        .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id))
        .map((item, index) => [item.id, index + 1]),
    );
    const tops = new Map();
    for (const item of current)
      if (item.parentStack) {
        const top = tops.get(item.parentStack);
        if (!top || item.zIndex > top.zIndex) tops.set(item.parentStack, item);
      }
    for (const item of current) {
      let node = nodes.get(item.id) || parkedNodes.get(item.id);
      if (node && !nodes.has(item.id)) {
        parkedNodes.delete(item.id);
        nodes.set(item.id, node);
        world.append(node);
      }
      const signature = JSON.stringify([
        item.type,
        item.title,
        item.type === "image" ? null : item.text,
        item.src,
        item.url,
        item.audioUrl,
        item.noteType,
        item.transcript,
        item.type === "folder"
          ? doc.items.filter((i) => i.folderId === item.id).length
          : 0,
      ]);
      if (!node) {
        node = makeItem(item);
        nodes.set(item.id, node);
        world.append(node);
      } else if (node._signature !== signature && item.type === "note") {
        if (!($("#editor").open && editId === item.id)) {
          node._document.title.value = item.title;
          if (node._document.text !== item.text) {
            node._document.editor.load(item.text);
            node._document.text = item.text;
          }
        }
      } else if (node._signature !== signature && item.type === "sticky") {
        {
          const bar = node.querySelector(".voice-bar");
          bar?.update(item);
          if (bar) {
            let words = node.querySelector(".voice-transcript");
            if (item.transcript) {
              if (!words) {
                words = el("p", { class: "voice-transcript" });
                bar.after(words);
              }
              words.textContent = item.transcript;
            } else words?.remove();
          }
        }
        if (!node._stickyEditing) {
          node._sticky.title.textContent = item.title;
          if (node._sticky.text !== item.text) {
            node._sticky.editor.load(item.text);
            node._sticky.text = item.text;
          }
        }
      } else if (
        node._signature !== signature &&
        item.type === "image" &&
        item.captureId
      ) {
        const replacement = makeItem(item),
          cover = node.querySelector(".surface > img"),
          next = replacement.querySelector(".surface > img");
        if (cover && next) {
          cover.src = next.src;
          cover.alt = next.alt;
          next.replaceWith(cover);
        }
        node
          .querySelector(".surface")
          .replaceWith(replacement.querySelector(".surface"));
      } else if (node._signature !== signature) {
        const replacement = makeItem(item);
        if (item.type === "folder") {
          const lid = node.querySelector(".folder-lid");
          if (lid) replacement.querySelector(".folder-lid").replaceWith(lid);
        }
        node
          .querySelector(".surface")
          .replaceWith(replacement.querySelector(".surface"));
      }
      node._paintOrder = paintOrder.get(item.id);
      node._signature = signature;
      node.setAttribute(
        "aria-label",
        `${item.type}: ${item.title || "Untitled"}`,
      );
      node.dataset.developmentCell = String(!!item.developmentCell);
      node.className = `item ${item.type} ${item.radiusKind === 0 ? "" : "soft"} ${item.parentStack ? "stack-member" : ""} ${expandedStack && item.parentStack === expandedStack ? "stack-scattered" : ""} ${expandedStack && item.parentStack !== expandedStack ? "stack-muted" : ""}`;
      node.classList.toggle(
        "editing-source",
        $("#editor").open && editId === item.id,
      );
      node.classList.toggle(
        "folder-unfolded",
        folderFlight?.id === item.id && !folderFlight.closing,
      );
      node.classList.toggle(
        "folder-child",
        !!folderFlight && item.folderId === folderFlight.id,
      );
      node.classList.toggle(
        "folder-muted",
        !!folderFlight &&
          !folderFlight.closing &&
          item.folderId !== folderFlight.id &&
          item.id !== folderFlight.id,
      );
      node.dataset.stack = item.parentStack || "";
      node.dataset.stageFolder = item.domainFolderId ? "true" : "false";
      renderFolderAppearance(node, item);
      applyItemAppearance(node, item);
      node.querySelector(".stack-badge")?.remove();
      node.querySelector(".drafting-badge")?.remove();
      if (
        item.drafting &&
        item.parentStack &&
        tops.get(item.parentStack) === item
      ) {
        const badge = el("span", {
          class: "drafting-badge",
          role: "status",
          "aria-label": "Writing the Fragment",
          title: "Writing the Fragment",
        });
        for (let dot = 0; dot < 3; dot++) badge.append(el("i"));
        node.append(badge);
      }
      if (
        item.parentStack &&
        tops.get(item.parentStack) === item &&
        item.parentStack !== expandedStack
      ) {
        const badge = el(
          "span",
          { class: "stack-badge" },
          String(stackMembers(item.parentStack).length),
        );
        badge.innerHTML = svg("stack") + badge.textContent;
        node.append(badge);
      }
      positionNode(item, node);
    }
    syncFolderGroups();
    $("#breadcrumb").textContent = folderId
      ? `${currentCanvas().title} / ${currentFolder().title}`
      : currentCanvas().title;
    root.classList.toggle("in-folder", !!folderId);
    root.classList.toggle("stack-open", !!expandedStack);
    $(".empty-space")?.remove();
    if (
      !current.some(
        (i) => !i.locked || i.captureId || i.storyId || i.domainFolderId,
      )
    ) {
      const empty = el("div", { class: "empty-space" });
      empty.innerHTML = svg("spaces");
      empty.append(
        el("p", {}, "Capture a memory on your phone, or add a note with +"),
      );
      viewport.append(empty);
    }
    applyCamera();
    updateSelection();
    panels.refresh();
    if (animate) animateLayout(nodes, before);
    if (emptiedStackFrom) {
      const from = emptiedStackFrom;
      emptiedStackFrom = null;
      animateCamera(world, from, world.style.transform);
    }
    updateStackModal();
    closeEmptyFolder();
  }
  let emptiedStackFrom = null,
    emptyFolderTimer = 0;
  // The last card left an open folder: it closes by itself (once nothing is being dragged), refolding as usual.
  function closeEmptyFolder() {
    if (
      !folderFlight ||
      folderFlight.closing ||
      expandedStack ||
      doc.items.some((i) => i.folderId === folderFlight.id)
    )
      return;
    const id = folderFlight.id;
    let tries = 0;
    clearTimeout(emptyFolderTimer);
    const check = () => {
      if (
        !folderFlight ||
        folderFlight.id !== id ||
        folderFlight.closing ||
        expandedStack ||
        doc.items.some((i) => i.folderId === id)
      )
        return;
      if (gesture && tries++ < 40) {
        emptyFolderTimer = setTimeout(check, 150);
        return;
      }
      toggleFolder(id);
    };
    emptyFolderTimer = setTimeout(check, 120);
  }
  // An open stack is a modal: a blurred veil over the board, and neighbours give way to it with a spring, nearest first.
  let stackScrim = null;
  function updateStackModal() {
    if (!stackScrim)
      stackScrim = el("div", { class: "stack-scrim", "aria-hidden": "true" });
    if (stackScrim.parentNode !== world) world.append(stackScrim);
    // One veil for every focus level: an open folder lays it under its contents, an open stack lays it over the folder as well.
    stackScrim.classList.toggle(
      "on",
      !!expandedStack || !!(folderFlight && !folderFlight.closing),
    );
    stackScrim.style.zIndex = expandedStack ? "699999" : "199999";
    // render() rewrites each node's classes, so the transition classes are restored before the offset is released: the return glides instead of snapping.
    const release = (node) => {
      if (!node._pushed) return;
      node._pushed = false;
      node.classList.add("stack-pushed", "stack-releasing");
      node.style.setProperty("--push-delay", "0ms");
      node.style.translate = "0px 0px";
      clearTimeout(node._pushTimer);
      node._pushTimer = setTimeout(() => {
        if (!node._pushed) {
          node.classList.remove("stack-pushed", "stack-releasing");
          node.style.removeProperty("translate");
        }
      }, 800);
    };
    const focusedFolder =
      folderFlight && !folderFlight.closing ? folderFlight.id : null;
    if (!expandedStack && !focusedFolder) {
      for (const node of [...nodes.values(), ...folderGroups.values()])
        release(node);
      return;
    }
    const members = expandedStack
        ? stackMembers(expandedStack)
        : doc.items.filter(
            (i) => i.id === focusedFolder || i.folderId === focusedFolder,
          ),
      ids = new Set(members.map((i) => i.id)),
      bounds = selectedBounds(members.map(displayItem));
    if (!bounds) return;
    const cx = bounds.x + bounds.width / 2,
      cy = bounds.y + bounds.height / 2,
      reach = Math.hypot(bounds.width, bounds.height) / 2;
    for (const [id, element] of nodes) {
      const item = doc.items.find((i) => i.id === id);
      if (!item) continue;
      const node = folderGroups.get(id) || element;
      if (ids.has(id) || (item.folderId && folderGroups.has(item.folderId))) {
        release(node);
        continue;
      }
      if (node !== element) release(element);
      const shown = displayItem(item),
        dx = shown.x + shown.width / 2 - cx,
        dy = shown.y + shown.height / 2 - cy,
        dist = Math.hypot(dx, dy) || 1;
      const falloff = Math.max(
          0,
          1 - Math.max(0, dist - reach) / (reach * 2.4),
        ),
        push = 56 * falloff * falloff;
      if (push < 2) {
        release(node);
        continue;
      }
      clearTimeout(node._pushTimer);
      node._pushed = true;
      node.classList.add("stack-pushed");
      node.classList.remove("stack-releasing");
      node.style.setProperty(
        "--push-delay",
        Math.round(Math.min(120, Math.max(0, dist - reach) * 0.12)) + "ms",
      );
      node.style.translate = `${((dx / dist) * push).toFixed(1)}px ${((dy / dist) * push).toFixed(1)}px`;
    }
  }
  // Composite the shell and its contents before dimming the closed folder.
  function syncFolderGroups() {
    const owners = new Set(
      [...nodes]
        .filter(
          ([id]) =>
            doc.items.find((i) => i.id === id)?.type === "folder" &&
            (folderFlight?.id !== id || folderFlight.closing),
        )
        .map(([id]) => id),
    );
    for (const [id, group] of folderGroups)
      if (!owners.has(id)) {
        for (const node of [...group.children]) world.append(node);
        group.remove();
        folderGroups.delete(id);
      }
    for (const id of owners) {
      const owner = nodes.get(id);
      let group = folderGroups.get(id);
      if (!group) {
        group = el("div", { class: "folder-group", "data-folder-group": id });
        folderGroups.set(id, group);
        world.append(group);
      }
      group.classList.toggle("muted", owner.classList.contains("folder-muted"));
      group.style.zIndex = owner.style.zIndex;
      const children = [...nodes]
        .filter(
          ([key, node]) =>
            doc.items.find((i) => i.id === key)?.folderId === id &&
            (node.classList.contains("folder-pocket") ||
              node.classList.contains("folder-refolding")),
        )
        .map(([, node]) => node);
      for (const node of [owner._folderBack, ...children, owner].filter(
        Boolean,
      ))
        if (node.parentNode !== group) group.append(node);
    }
  }
  function toggleStack(id) {
    const closing = expandedStack === id;
    const from = getComputedStyle(world).transform;
    if (!closing && !expandedStack) stackCamera = { ...camera() };
    expandedStack = closing ? null : id;
    selection.clear();
    render();
    if (closing && stackCamera) {
      Object.assign(camera(), stackCamera);
      stackCamera = null;
    } else if (expandedStack) {
      const bounds = selectedBounds(stackMembers(id).map(displayItem));
      const c = camera(),
        scale = Math.min(
          c.scale,
          (innerWidth - 100) / bounds.width,
          (innerHeight - 180) / bounds.height,
        );
      const left = bounds.x * scale + c.x,
        top = bounds.y * scale + c.y;
      const x =
        left < 50 || left + bounds.width * scale > innerWidth - 50
          ? (innerWidth - bounds.width * scale) / 2 - bounds.x * scale
          : c.x;
      const y =
        top < 75 || top + bounds.height * scale > innerHeight - 105
          ? (innerHeight - 30 - bounds.height * scale) / 2 - bounds.y * scale
          : c.y;
      Object.assign(c, { x, y, scale: Math.max(0.15, scale) });
    }
    applyCamera();
    animateCamera(world, from, world.style.transform);
    save();
  }
  function reactFolderShell(id, opening) {
    const node = nodes.get(id),
      lid = node?.querySelector(".folder-lid");
    if (!lid) return Promise.resolve();
    clearTimeout(node._lidTimer);
    node._lidResolve?.();
    node._lidResolve = null;
    const run = () =>
      animateFolderLid(lid, opening, {
        spring: nativeMotionSpring(opening ? "lidOpen" : "lidClose"),
        preserveVelocity: false,
      });
    if (opening || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return run();
    return new Promise((resolve) => {
      node._lidResolve = resolve;
      node._lidTimer = setTimeout(() => {
        node._lidTimer = null;
        node._lidResolve = null;
        resolve(run());
      }, 100);
    });
  }
  function pocketMembers(folder) {
    return doc.items
      .filter((i) => i.folderId === folder.id && !filing.has(i.id))
      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id))
      .slice(-4);
  }
  function pocketStyle(item, folder) {
    let styles = folderPocketStyles.get(folder.id);
    if (!styles) {
      styles = new Map();
      folderPocketStyles.set(folder.id, styles);
    }
    if (!styles.has(item.id))
      styles.set(item.id, {
        angle: (Math.random() - 0.5) * 7,
        x: (Math.random() - 0.5) * 6,
        lift: 8 + Math.random() * 5,
      });
    return styles.get(item.id);
  }
  function folderPocket(item, folder, hidden = false) {
    if (folder.editingCell)
      return sideFolderPocket(item, folder, pocketStyle(item, folder), hidden);
    const scale = Math.min(
        (folder.width * 0.88) / item.width,
        (hidden ? Math.max(20, folder.height - 48) : folder.height * 0.82) /
          item.height,
      ),
      style = pocketStyle(item, folder);
    return `translate(${folder.x + folder.width / 2 + style.x - item.width / 2}px,${folder.y + (hidden ? 32 : 22 - style.lift) + (item.height * scale) / 2 - item.height / 2}px) rotate(${style.angle}deg) scale(${scale})`;
  }
  function folderLayout(folder) {
    return folderContentsLayout(
      folder,
      doc.items.filter((i) => i.folderId === folder.id),
    );
  }
  function toggleFolder(id, { restoreCamera = true } = {}) {
    const folder = doc.items.find((i) => i.id === id);
    if (!folder) return;
    if (
      !(folderFlight?.id === id && !folderFlight.closing) &&
      !doc.items.some((item) => item.folderId === id && !filing.has(item.id))
    )
      return;
    if (expandedStack) {
      resetStackView(true);
      render(false);
    }
    const token = ++folderFlightToken,
      closing = folderFlight?.id === id && !folderFlight.closing;
    const from = getComputedStyle(world).transform;
    if (closing) {
      folderFlight.closing = true;
      updateStackModal();
      selection.clear();
      folderPocketStyles.delete(id);
      // Release focus chrome immediately; do not wait for the refold springs to settle.
      $("#folder-controls")?.remove();
      updateSelection();
      for (const node of nodes.values()) {
        node.classList.remove("folder-muted", "folder-child");
        if (node._folderBack) node._folderBack.style.opacity = "1";
      }
      for (const [key, group] of folderGroups) group.classList.remove("muted");
      const children = new Map(
          [...nodes].filter(
            ([key]) => doc.items.find((i) => i.id === key)?.folderId === id,
          ),
        ),
        before = captureRects(children);
      const previews = pocketMembers(folder);
      for (const [key, node] of children) {
        const rank = previews.findIndex((i) => i.id === key);
        node.style.transform = folderPocket(
          doc.items.find((i) => i.id === key),
          folder,
          rank < 0,
        );
        node.style.zIndex = String(200000 + rank);
        node.classList.add("folder-refolding");
        node.tabIndex = -1;
        node.setAttribute("aria-hidden", "true");
        node.style.pointerEvents = "none";
      }
      nodes.get(id)?.classList.remove("folder-unfolded");
      const lidClosing = reactFolderShell(id, false);
      root
        .querySelectorAll(".folder-muted")
        .forEach((n) => n.classList.remove("folder-muted"));
      if (restoreCamera) Object.assign(camera(), folderFlight.camera);
      applyCamera();
      const cameraClosing = restoreCamera
        ? animateCamera(world, from, world.style.transform)
        : Promise.resolve();
      Promise.all([
        lidClosing,
        cameraClosing,
        animateLayout(children, before, {
          spring: () => nativeMotionSpring("refold"),
          preserveVelocity: false,
        }),
      ]).then(() => {
        if (token !== folderFlightToken) return;
        for (const node of children.values())
          node.style.removeProperty("translate");
        folderFlight = null;
        $("#folder-controls")?.remove();
        render(false);
        save();
      });
      return;
    }
    const previous = folderFlight,
      children = doc.items.filter((i) => i.folderId === id);
    folderFlight = {
      id,
      layout: folderLayout(folder),
      camera: previous?.id === id ? previous.camera : { ...camera() },
      closing: false,
    };
    const before = captureRects(nodes);
    selection.clear();
    render(false);
    for (const item of children) {
      const node = nodes.get(item.id);
      node.style.pointerEvents = "";
      if (!before.has(item.id)) {
        const final = node.style.transform;
        node.style.transform = folderPocket(item, folder);
        before.set(
          item.id,
          captureRects(new Map([[item.id, node]])).get(item.id),
        );
        node.style.transform = final;
      }
    }
    const bounds = selectedBounds([folder, ...children.map(displayItem)]),
      c = camera();
    if (bounds) {
      const scale = Math.max(
        0.15,
        Math.min(
          c.scale,
          (innerWidth - 100) / bounds.width,
          (innerHeight - 170) / bounds.height,
        ),
      );
      const left = bounds.x * scale + c.x,
        top = bounds.y * scale + c.y;
      Object.assign(c, {
        scale,
        x:
          left < 50 || left + bounds.width * scale > innerWidth - 50
            ? innerWidth / 2 - (bounds.x + bounds.width / 2) * scale
            : c.x,
        y:
          top < 65 || top + bounds.height * scale > innerHeight - 105
            ? (innerHeight - 30) / 2 - (bounds.y + bounds.height / 2) * scale
            : c.y,
      });
    }
    applyCamera();
    animateLayout(nodes, before, {
      spring: (key) =>
        children.some((i) => i.id === key)
          ? nativeMotionSpring("unfold")
          : { stiffness: 400, damping: 38 },
      preserveVelocity: false,
    });
    animateCamera(world, from, world.style.transform);
    reactFolderShell(id, true);
    $("#folder-controls")?.remove();
    const controls = el("div", { id: "folder-controls" });
    controls.append(
      button("Close folder", "back", () => {
        if (!folderFlight?.closing) toggleFolder(id);
      }),
    );
    if (bridge.phase() === "development")
      controls.append(
        button("汇总 Cell 中的 Fragments", "note", () =>
          bridge.createPlot?.(
            doc.items.find((i) => i.id === id)?.domainFolderId,
          ),
        ),
      );
    root.append(controls);
    save();
  }
  function resetStackView(restoreCamera = false) {
    if (restoreCamera && stackCamera) Object.assign(camera(), stackCamera);
    expandedStack = null;
    stackCamera = null;
    scatter = new Map();
  }
  function detachDisplayed(items) {
    for (const item of items) {
      if (scatter.has(item.id)) Object.assign(item, scatter.get(item.id));
    }
    unstackItems(items, false);
    normalizeStacks(doc.items);
  }
  function sampledItem(item) {
    const node = nodes.get(item.id),
      result = structuredClone(displayItem(item));
    if (node?.getAnimations().length) {
      const style = getComputedStyle(node),
        matrix = new DOMMatrix(style.transform);
      Object.assign(result, {
        x: matrix.e,
        y: matrix.f,
        width: parseFloat(style.width),
        height: parseFloat(style.height),
        rotation: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
      });
    }
    return result;
  }
  function makeStack() {
    const items = selectionWithStacks();
    if (items.some((i) => i.storyId || i.domainFolderId))
      return toast("Select Assets to stack.");
    if (items.length < 2) return;
    if (items.some((i) => i.folderId !== items[0].folderId))
      return toast("Select items from the same folder.");
    checkpoint();
    if (folderFlight)
      for (const item of items) Object.assign(item, displayItem(item));
    resetStackView();
    const id = createStack(items);
    selection = new Set(items.map((i) => i.id));
    render();
    save();
    toast("Stack created · Switch to Development to create its Fragment");
  }
  async function fragmentFromStack() {
    const items = selectionWithStacks(),
      stack = items[0]?.parentStack;
    if (!stack || !items.every((i) => i.parentStack === stack))
      return toast("Create one stack first.");
    if (items.some((i) => !i.captureId))
      return toast(
        "Fragment summaries currently use captured originals. Keep desktop working notes beside the stack.",
      );
    await persist();
    if ($("#save-state").textContent === "Not saved") return;
    const groups = new Map();
    for (const item of stackMembers(stack)) {
      const keys = groups.get(item.captureId) || [];
      keys.push(item.itemKey);
      groups.set(item.captureId, keys);
    }
    bridge.createFragment(
      [...groups.keys()],
      stack,
      [...groups].map(([id, itemKeys]) => ({ id, itemKeys })),
    );
  }
  function unstack() {
    if (selectionWithStacks().some((i) => i.attachmentGroup)) return;
    const groupIds = new Set(
      selected()
        .map((i) => i.parentStack)
        .filter(Boolean),
    );
    if (expandedStack) groupIds.add(expandedStack);
    if (!groupIds.size) return;
    checkpoint();
    const members = doc.items.filter((i) => groupIds.has(i.parentStack));
    for (const item of members) {
      if (scatter.has(item.id)) Object.assign(item, scatter.get(item.id));
    }
    unstackItems(members, !expandedStack);
    resetStackView();
    selection = new Set(members.map((i) => i.id));
    render();
    save();
  }
  function arrangeGrid() {
    const items = selectionWithStacks();
    if (items.some((i) => i.storyId || i.domainFolderId)) return;
    if (items.length < 2) return;
    checkpoint();
    const layout = stackScatterLayout(items);
    unstackItems(items, false);
    for (const item of items) Object.assign(item, layout.get(item.id));
    resetStackView();
    selection = new Set(items.map((i) => i.id));
    render();
    save();
  }
  function updateSelection() {
    for (const [id, node] of nodes) {
      const active = selection.has(id),
        item = doc.items.find((i) => i.id === id);
      node.classList.toggle("selected", active);
      node
        .querySelectorAll(".handle,.rotate-handle")
        .forEach((n) => n.remove());
      if (
        !item?.captureId &&
        !item?.domainFolderId &&
        !item?.parentStack &&
        ["sticky", "image"].includes(item?.type)
      ) {
        const directions =
          item.type === "image"
            ? ["nw", "ne", "sw", "se"]
            : ["nw", "ne", "sw", "se", "n", "s", "w", "e"];
        for (const direction of directions)
          node.append(
            el("div", {
              class: `handle resize-${direction}`,
              "data-resize": direction,
              "aria-label": `Resize ${direction}`,
            }),
          );
      }
      if (
        active &&
        selection.size === 1 &&
        !item?.captureId &&
        !item?.parentStack &&
        item?.type === "image"
      )
        node.append(
          el("div", { class: "rotate-handle", "aria-label": "Rotate object" }),
        );
    }
    root.classList.toggle("has-selection", selection.size > 0);
    const bar = $("#selection-tools");
    bar.hidden = selection.size === 0 && !expandedStack;
    bar.replaceChildren();
    if (!selection.size && !expandedStack) return;
    if (expandedStack)
      bar.append(
        button("Close stack", "close", () => toggleStack(expandedStack)),
      );
    if (selected().some((i) => i.parentStack) || expandedStack)
      bar.append(button("Unstack (⌥⇧S)", "unstack", unstack));
    if (!selection.size) return;
    if (selected().some((i) => i.captureId || i.storyId || i.domainFolderId)) {
      if (selected().every((i) => i.captureId)) {
        if (selection.size > 1)
          bar.append(
            button("Create Stack (⌥S)", "stack", makeStack),
            button("Arrange in grid (⌘G)", "grid", arrangeGrid),
          );
      }
      if (selection.size === 1) {
        const item = selected()[0];
        bar.append(
          button("Open asset or folder", "external", () => openItem(item)),
        );
        if (item.domainFolderId && bridge.phase() === "assets")
          bar.append(
            button("Enter folder canvas", "spaces", () => enterFolder(item)),
          );
        if (item.domainFolderId && bridge.phase() === "development")
          bar.append(
            button("汇总 Cell 中的 Fragments", "note", () =>
              bridge.createPlot?.(item.domainFolderId),
            ),
          );
      }
      if (
        (folderId || folderFlight) &&
        selected().some((i) => i.folderId === (folderId || folderFlight?.id))
      )
        bar.append(button("Move to parent space", "up", () => moveOut()));
      return;
    }
    if (selection.size > 1) {
      bar.append(
        button("Create Stack (⌥S)", "stack", makeStack),
        button("Arrange in grid (⌘G)", "grid", arrangeGrid),
      );
    }
    const hasNotes = selected().some((i) => i.type === "sticky");
    if (hasNotes)
      for (const [key, color] of Object.entries(colors)) {
        const b = button(`Color ${key}`, "", () => {
          checkpoint();
          selected()
            .filter((i) => i.type === "sticky")
            .forEach((i) => (i.color = key));
          render();
          save();
        });
        b.replaceChildren();
        b.className = `swatch ${
          selected()
            .filter((i) => i.type === "sticky")
            .every((i) => i.color === key)
            ? "active"
            : ""
        }`;
        b.style.background = color;
        bar.append(b);
      }
    if (hasNotes) bar.append(el("span", { class: "separator" }));
    if (selection.size === 1)
      bar.append(
        button(
          selected()[0]?.type === "image" ? "Edit note" : "Edit object",
          "edit",
          () => editItem(selected()[0]),
        ),
      );
    bar.append(button("Duplicate", "duplicate", duplicate));
    if (selected().some((i) => i.type !== "note"))
      bar.append(
        button("Round / sharp corners", "corners", () => {
          checkpoint();
          selected()
            .filter((i) => i.type !== "note")
            .forEach((i) => (i.radiusKind = i.radiusKind === 0 ? 1 : 0));
          render();
          save();
        }),
      );

    if (
      folderId ||
      (folderFlight && selected().some((i) => i.folderId === folderFlight.id))
    )
      bar.append(button("Move to parent space", "up", () => moveOut()));
    bar.append(button("Delete", "trash", remove));
  }
  function refreshPositions() {
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = null;
      for (const [id, node] of nodes) {
        const item = doc.items.find((i) => i.id === id);
        if (
          item &&
          !filing.has(id) &&
          !(folderFlight?.draggingClosure && item.folderId === folderFlight.id)
        )
          positionNode(item, node);
      }
      applyCamera();
    });
  }
  function addItem(type, point = center()) {
    if (!bridge.canEdit()) return;
    if (type === "note" && bridge.phase() === "assets") type = "sticky";
    if (bridge.phase() !== "assets")
      return toast(
        "Create Fragments from Assets first; Plot organization follows in the next stage.",
      );
    if (type === "folder" && folderId)
      return toast("Folders cannot contain other folders.");
    if (doc.items.length >= 2000) {
      toast("This canvas supports up to 2,000 objects.");
      return;
    }
    if (type === "webclip") {
      const url = prompt("Website URL", "https://");
      if (!url) return;
      let parsed;
      try {
        parsed = new URL(url);
        if (
          !["http:", "https:"].includes(parsed.protocol) ||
          parsed.username ||
          parsed.password
        )
          throw Error();
      } catch {
        toast("Enter a valid http or https URL.");
        return;
      }
      checkpoint();
      const item = createItem(type, point.x - 140, point.y - 160, {
        canvasId: doc.currentCanvas,
        folderId,
        url: parsed.href,
        title: parsed.hostname,
      });
      doc.items.push(item);
      selection = new Set([item.id]);
      render();
      save();
      return;
    }
    checkpoint();
    const item = createItem(type, point.x - 110, point.y - 100, {
      canvasId: doc.currentCanvas,
      folderId,
      title: type === "note" ? "Untitled" : "",
      text: "",
    });
    if (type === "sticky") {
      const captureId = crypto.randomUUID();
      Object.assign(item, {
        id: `capture:${captureId}:note`,
        captureId,
        itemKey: "note",
        noteAsset: true,
        noteVersion: 0,
        captureVersion: 0,
        editable: true,
      });
    }
    doc.items.push(item);
    selection = new Set([item.id]);
    render();
    save();
    if (type !== "folder") editItem(item);
  }
  const assetPreview = createAssetPreview({
    owner: root,
    form: $("#editor form"),
    prepareSource: positionNode,
    onClosed: () => viewport.focus({ preventScroll: true }),
    sheet: {
      voiceBar,
      getDocument: () => doc,
      checkpoint,
      save,
      render,
      transcribe: bridge.transcribe,
    },
  });
  const documentView = createDocumentView({
    sheet: {
      voiceBar,
      getDocument: () => ({ items: [] }),
      checkpoint() {},
      save() {},
      render() {},
      transcribe: bridge.transcribe,
    },
    onCaption: bridge.saveCaption
      ? (item, text) => {
          const current = doc.items.find((i) => i.id === item.id);
          if (current) current.caption = text;
          item.caption = text;
          return bridge
            .saveCaption(item.captureId, item.itemKey, text)
            .catch(() => toast("Caption not saved."));
        }
      : undefined,
    createSource: makeItem,
    prepareReference: positionNode,
    documents: bridge.documents,
    dialog: $("#editor"),
    sourceFor: (id) => nodes.get(id),
    prepareSource: (item, node) => positionNode(item, node),
    onClosed: () => {
      previewState = null;
      render(false);
      viewport.focus({ preventScroll: true });
    },
    onSave: (id, { text, title }, first) => {
      const item = doc.items.find((i) => i.id === id);
      if (!item) return;
      if (first) checkpoint();
      Object.assign(item, { text, title });
      if (nodes.get(id)?._document) nodes.get(id)._document.text = text;
      save(1000);
    },
  });
  function showDocument(item, { focusBody = false } = {}) {
    if (previewState) {
      if (previewState.id === item.id && focusBody) documentView.focusBody();
      return;
    }
    previewState = { id: item.id, type: "document" };
    documentView.open(item, { focusBody });
  }
  function fitEditorTitle() {
    const title = $("#edit-title");
    title.style.height = "auto";
    title.style.height = `${title.scrollHeight}px`;
  }
  const legacyTitle = $("#edit-title");
  legacyTitle.addEventListener("input", fitEditorTitle);
  listen(window, "resize", () => {
    if ($("#editor").open && !documentView.isOpen) fitEditorTitle();
  });
  // Sticky notes share the document Markdown editor without changing layout.
  function editSticky(item) {
    if (
      item.storyReference ||
      item.editable === false ||
      (item.captureId && !item.noteAsset) ||
      item.noteType === "voice" ||
      item.audioUrl
    )
      return;
    const node = nodes.get(item.id);
    if (!node || node._stickyEditing) return;
    node._stickyEditing = true;
    node._stickyCheckpoint = false;
    for (const [selector, label] of [
      [".item-title", "Sticky title"],
      [".item-body", "Sticky text"],
    ]) {
      const field = node.querySelector(selector);
      if (selector === ".item-body") node._sticky.editor.setEditable(true);
      else field.contentEditable = "plaintext-only";
      field.setAttribute("role", "textbox");
      field.setAttribute("aria-label", label);
      field.tabIndex = 0;
    }
    node._sticky.editor.focus();
  }
  function showCaptureNote(item) {
    assetPreview.open(item, nodes.get(item.id));
  }
  function editItem(item) {
    if (item?.noteAsset && !item.storyReference) {
      editSticky(item);
      return;
    }
    if (item?.storyId) {
      showDocument(item);
      return;
    }
    if (item?.noteType === "voice" || item?.audioUrl) {
      assetPreview.open(item, nodes.get(item.id));
      return;
    }
    if (item?.captureId) {
      if (item.type === "note" || (item.type === "image" && item.src))
        showDocument(item);
      else if (item.type === "sticky") showCaptureNote(item);
      else toast("Original asset is protected.");
      return;
    }
    if (item?.domainFolderId) {
      toggleFolder(item.id);
      return;
    }
    if (!item || $("#editor").open) return;
    if (item.type === "sticky") {
      editSticky(item);
      return;
    }
    if (["note", "image"].includes(item.type)) {
      showDocument(item, { focusBody: true });
      return;
    }
    editId = item.id;
    $("#edit-title").readOnly = false;
    $("#edit-text").readOnly = false;
    $("#editor").classList.remove(
      "document-view",
      "document-editor",
      "image-dialog",
    );
    $("#editor").setAttribute("aria-label", "Edit " + item.type);
    $("#editor footer span").textContent =
      "Done saves · Esc discards · ⌘ Enter to save";
    $("#save-editor").textContent = "Done";
    $("#close-editor").setAttribute(
      "aria-label",
      "Close editor without saving",
    );
    $("#close-editor").title = "Discard changes and close";
    $("#edit-title").value = item.title;
    $("#edit-text").value =
      item.type === "webclip" ? item.url || "" : item.text;
    $("#edit-text").hidden = ["folder", "video"].includes(item.type);
    $("#rich-editor").hidden = true;
    $("#editor-kind").textContent =
      item.type === "webclip"
        ? "Web link · URL"
        : item.type === "folder"
          ? "Folder"
          : "Caption";
    nodes.get(item.id)?.classList.add("editing-source");
    $("#editor").showModal();
    animateEditorFromItem(item.id);
    $("#edit-title").focus({ preventScroll: true });
    fitEditorTitle();
  }
  function editorOrigin(id) {
    const source = nodes.get(id)?.getBoundingClientRect(),
      target = $("#editor").getBoundingClientRect();
    if (!source) return "none";
    return `translate(${source.x + source.width / 2 - target.x - target.width / 2}px,${source.y + source.height / 2 - target.y - target.height / 2}px) scale(${source.width / target.width},${source.height / target.height})`;
  }
  function animateEditorFromItem(id) {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      $("#editor").animate(
        [
          { transform: editorOrigin(id), opacity: 0.7 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 380, easing: "cubic-bezier(.22,.8,.25,1)" },
      );
  }
  function closeEditor() {
    if (documentView.isOpen) return documentView.close();
    const editor = $("#editor"),
      id = editId;
    if (!editor.open || editor.dataset.closing) return;
    editor.dataset.closing = "true";
    const complete = () => {
      editor.close();
      delete editor.dataset.closing;
      nodes.get(id)?.classList.remove("editing-source");
      viewport.focus({ preventScroll: true });
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) complete();
    else {
      const current = getComputedStyle(editor).transform;
      editor.getAnimations().forEach((a) => a.cancel());
      editor
        .animate(
          [
            { transform: current, opacity: 1 },
            { transform: editorOrigin(id), opacity: 0 },
          ],
          { duration: 260, easing: "cubic-bezier(.4,0,.8,1)" },
        )
        .finished.then(complete, complete);
    }
  }
  function saveEditor() {
    if (doc.items.find((i) => i.id === editId)?.captureId) return closeEditor();
    if (documentView.isOpen) return documentView.close();
    if ($("#editor").dataset.closing) return;
    const item = doc.items.find((i) => i.id === editId);
    if (!item) return;
    let url;
    if (item.type === "webclip") {
      try {
        url = new URL($("#edit-text").value);
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          throw Error();
      } catch {
        toast("Enter a valid http or https URL.");
        return;
      }
    }
    checkpoint();
    item.title = $("#edit-title").value.slice(0, 1000);
    if (url) item.url = url.href;
    else item.text = $("#edit-text").value.slice(0, 100000);
    closeEditor();
    render();
    save();
  }
  function openItem(item) {
    if (!item) return;
    if (item.storyId) {
      showDocument(item);
      return;
    }
    if (item.parentStack && item.parentStack !== expandedStack) {
      toggleStack(item.parentStack);
      return;
    }
    if (item.noteType === "voice" || item.audioUrl) {
      assetPreview.open(item, nodes.get(item.id));
      return;
    }
    if (item.type === "sticky" && item.captureId && !item.storyReference) {
      assetPreview.open(item, nodes.get(item.id));
      return;
    }
    if (item.type === "folder") {
      if (folderFlight?.id !== item.id || folderFlight.closing)
        toggleFolder(item.id);
      return;
    }
    if (item.type === "webclip") {
      if (item.url) window.open(item.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (item.type === "image" || item.type === "video") {
      showMedia(item);
      return;
    }
    editItem(item);
  }
  function showMedia(item, { editNote = false } = {}) {
    if (item.type === "image") {
      showDocument(item, { focusBody: editNote });
      return;
    }
    if (previewState) return;
    const node = nodes.get(item.id);
    if (!node) return;
    const before = captureRects(new Map([[item.id, node]]));
    previewState = { id: item.id, type: "video" };
    root.classList.add("preview-active");
    const shade = el("div", { id: "preview-shade" });
    shade.onclick = closePreview;
    viewport.insertBefore(shade, world);
    const controls = el("div", { id: "preview-controls" });
    const close = button("Close preview", "back", closePreview);
    close.className = "round glass";
    controls.append(close);
    root.append(controls);
    node.classList.add("previewing");
    const ratio = item.width / item.height,
      w = Math.min(innerWidth - 96, (innerHeight - 130) * ratio),
      h = w / ratio,
      c = camera();
    Object.assign(node.style, {
      width: `${w / c.scale}px`,
      height: `${h / c.scale}px`,
      transform: `translate3d(${((innerWidth - w) / 2 - c.x) / c.scale}px,${((innerHeight - h) / 2 - c.y) / c.scale}px,0) rotate(0deg)`,
    });
    if (item.type === "video") {
      const video = node.querySelector("video");
      video.controls = true;
      video.play().catch(() => {});
    }
    animateLayout(new Map([[item.id, node]]), before, { duration: 440 });
  }
  async function closePreview() {
    if (!previewState || previewState.closing) return;
    if (previewState.type === "document") {
      previewState.closing = true;
      return documentView.close();
    }
    previewState.closing = true;
    const id = previewState.id,
      node = nodes.get(id),
      item = doc.items.find((i) => i.id === id);
    if (!node || !item) {
      previewState = null;
      root.classList.remove("preview-active");
      $("#preview-shade")?.remove();
      $("#preview-controls")?.remove();
      return;
    }
    const before = captureRects(new Map([[id, node]]));
    positionNode(item, node);
    const video = node.querySelector("video");
    if (video) {
      video.pause();
      video.controls = false;
    }
    $("#preview-controls")?.remove();
    await animateLayout(new Map([[id, node]]), before, { duration: 360 });
    node.classList.remove("previewing");
    $("#preview-shade")?.remove();
    root.classList.remove("preview-active");
    previewState = null;
  }
  function descendants(ids) {
    const result = new Set(ids);
    let changed = true;
    while (changed) {
      changed = false;
      for (const i of doc.items)
        if (i.folderId && result.has(i.folderId) && !result.has(i.id)) {
          result.add(i.id);
          changed = true;
        }
    }
    return result;
  }
  function remove() {
    if (!selection.size) return;
    if (
      selected().length === 1 &&
      selected()[0].domainFolderId &&
      bridge.phase() === "assets"
    ) {
      void emptyThemeFolder(selected()[0].id, true).catch((error) =>
        toast(error.message),
      );
      return;
    }
    const ids = descendants(selectionWithStacks().map((i) => i.id));
    for (const i of doc.items) if (i.locked) ids.delete(i.id);
    if (!ids.size) return;
    checkpoint();
    doc.items = doc.items.filter((i) => !ids.has(i.id));
    normalizeStacks(doc.items);
    selection.clear();
    render();
    save();
  }
  function duplicate() {
    if (!selection.size) return;
    const ids = new Set(
      selectionWithStacks()
        .filter(
          (i) =>
            (i.type === "sticky" || i.type === "note") &&
            !i.captureId &&
            !i.storyId &&
            !i.audioUrl &&
            i.noteType !== "voice",
        )
        .map((i) => i.id),
    );
    if (!ids.size)
      return toast("Photos, voice notes and cards cannot be duplicated.");
    checkpoint();
    const copies = doc.items
      .filter((i) => ids.has(i.id))
      .map((i) => ({
        ...structuredClone(displayItem(i)),
        id: crypto.randomUUID(),
      }));
    const original = doc.items.filter((i) => ids.has(i.id)),
      mapping = new Map(original.map((i, n) => [i.id, copies[n].id]));
    const stackCopies = new Map();
    copies.forEach((i) => {
      if (i.parentStack && !stackCopies.has(i.parentStack))
        stackCopies.set(i.parentStack, crypto.randomUUID());
    });
    copies.forEach((i, n) => {
      if (i.parentStack) i.parentStack = stackCopies.get(i.parentStack);
      i.folderId = mapping.get(i.folderId) || i.folderId;
      if (selection.has(original[n].id)) {
        translateItems([i], 26, 26);
      }
      i.zIndex = Date.now() + n;
    });
    if (doc.items.length + copies.length > 2000) {
      toast("Too many objects to duplicate.");
      return;
    }
    doc.items.push(...copies);
    selection = new Set(
      [...selection].map((id) => mapping.get(id)).filter(Boolean),
    );
    render();
    save();
  }
  function group() {
    if (!selection.size) return;
    if (folderId || selectionWithStacks().some((i) => i.type === "folder"))
      return toast("Folders cannot contain other folders.");
    if (doc.items.length >= 2000) return toast("Object limit reached.");
    checkpoint();
    const items = selectionWithStacks(),
      ids = new Set(items.map((i) => i.id));
    const partial = items.filter(
      (i) =>
        i.parentStack &&
        stackMembers(i.parentStack).some((other) => !ids.has(other.id)),
    );
    detachDisplayed(partial);
    const bounds = selectedBounds(items.map(displayItem));
    for (const item of items)
      if (folderFlight?.layout.has(item.id))
        Object.assign(item, displayItem(item));
    resetStackView();
    const folder = createItem("folder", 0, 0, {
      title: "Untitled",
      canvasId: doc.currentCanvas,
      folderId,
    });
    folder.x = bounds.x + (bounds.width - folder.width) / 2;
    folder.y = bounds.y + (bounds.height - folder.height) / 2;
    items.forEach((i) => {
      i.folderId = folder.id;
    });
    translateItems(items, -folder.x, -folder.y);
    doc.items.push(folder);
    selection = new Set([folder.id]);
    render();
    save();
  }
  let emptyingFolder = false;
  async function emptyThemeFolder(id, remove = false) {
    if (
      !bridge.canEdit() ||
      bridge.phase() !== "assets" ||
      emptyingFolder ||
      demoOrganizing ||
      filing.size
    )
      throw Error("Please wait for the current move to finish.");
    emptyingFolder = true;
    try {
      await releaseFolderContents(id, remove, {
        getDocument: () => doc,
        itemsIn: (id) => doc.items.filter((i) => i.folderId === id),
        eject: (folder, items) => {
          const positions = folderLayout(folder),
            before = captureRects(nodes);
          for (const item of items) {
            const p = positions.get(item.id);
            if (item.stackRestore)
              item.stackRestore = {
                ...item.stackRestore,
                x: item.stackRestore.x + p.x - item.x,
                y: item.stackRestore.y + p.y - item.y,
              };
            Object.assign(item, {
              folderId: null,
              x: p.x,
              y: p.y,
              rotation: p.rotation ?? item.rotation,
            });
          }
          folderId = null;
          folderFlight = null;
          folderFlightToken++;
          $("#folder-controls")?.remove();
          resetStackView();
          selection.clear();
          render(false);
          const moving = new Map(
            items
              .map((item) => [item.id, nodes.get(item.id)])
              .filter(([, node]) => node),
          );
          for (const item of items) {
            const node = moving.get(item.id);
            if (!node || before.has(item.id)) continue;
            const final = node.style.transform;
            node.style.transform = folderPocket(item, folder);
            before.set(
              item.id,
              captureRects(new Map([[item.id, node]])).get(item.id),
            );
            node.style.transform = final;
          }
          const flight = animateLayout(moving, before, {
            spring: nativeMotionSpring("unfold"),
            preserveVelocity: false,
          });
          const shell = folderGroups.get(folder.id);
          let recoil = Promise.resolve();
          if (
            shell &&
            !matchMedia("(prefers-reduced-motion: reduce)").matches
          ) {
            const duration =
              parseFloat(
                getComputedStyle(root).getPropertyValue("--fb-dur-slow"),
              ) || 500;
            recoil = shell
              .animate(
                [
                  { transform: "translateY(0)" },
                  { transform: "translateY(8px)", offset: 0.18 },
                  { transform: "translateY(0)" },
                ],
                { duration, easing: "ease-out" },
              )
              .finished.catch(() => {});
          }
          revision++;
          dirty = true;
          return Promise.all([
            flight,
            recoil,
            reactFolderShell(folder.id, false),
          ]);
        },
        save: async () => {
          await bridge.save(doc);
          dirty = false;
        },
        deleteFolder: (id) => bridge.deleteFolder(id),
      });
    } finally {
      emptyingFolder = false;
    }
  }
  function moveOut(all = false) {
    const container = folderId || folderFlight?.id;
    if (!container) return;
    const folder = doc.items.find((i) => i.id === container),
      moving = all
        ? doc.items.filter((i) => i.folderId === container)
        : selectionWithStacks().filter((i) => i.folderId === container);
    if (!moving.length) return;
    checkpoint();
    resetStackView();
    unstackItems(moving, false);
    moving.forEach((i, index) => {
      i.folderId = folder.folderId;
      i.x = folder.x + folder.width + 30 + index * 28;
      i.y = folder.y + index * 28;
    });
    folderId = folder.folderId;
    folderFlight = null;
    folderFlightToken++;
    $("#folder-controls")?.remove();
    selection = new Set(moving.map((i) => i.id));
    render();
    save();
  }
  function restore(direction) {
    const peek =
      direction === "undo"
        ? history.past[history.past.length - 1]
        : history.future[history.future.length - 1];
    if (!peek) return;
    const same =
      peek.items.length === doc.items.length &&
      peek.items.every((i) => doc.items.some((j) => j.id === i.id));
    if (!same) {
      history.past = [];
      history.future = [];
      toast("Adding or deleting cannot be undone.");
      return;
    }
    const next = history[direction](doc);
    if (!next) return;
    for (const id of filing.keys()) {
      const node = nodes.get(id);
      node?.getAnimations().forEach((a) => a.cancel());
      if (node) node.style.pointerEvents = "";
    }
    filing.clear();
    doc = next;
    folderFlight = null;
    folderFlightToken++;
    $("#folder-controls")?.remove();
    resetStackView();
    if (folderId && !doc.items.some((i) => i.id === folderId)) folderId = null;
    selection.clear();
    render();
    save();
  }
  let folderClickTimer;
  function enterFolder(item) {
    if (!item || item.type !== "folder") return;
    stopCameraMotion();
    for (const id of filing.keys()) {
      const node = nodes.get(id);
      node?.getAnimations().forEach((a) => a.cancel());
      if (node) node.style.pointerEvents = "";
    }
    filing.clear();
    resetStackView();
    folderFlight = null;
    folderFlightToken++;
    $("#folder-controls")?.remove();
    for (const node of nodes.values()) {
      clearTimeout(node._lidTimer);
      node._lidTimer = null;
      node.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    }
    const hadViewport = !!item.viewport;
    folderId = item.id;
    selection.clear();
    render(false);
    if (!hadViewport) {
      item.viewport = { x: 100, y: 100, scale: 1 };
      fit(false);
    } else applyCamera();
    sessionStorage.setItem(
      "fabula-folder-view:" + bridge.projectTitle(),
      folderId,
    );
  }
  function goBack() {
    if (expandedStack) {
      toggleStack(expandedStack);
      return;
    }
    if (folderFlight) {
      if (!folderFlight.closing) toggleFolder(folderFlight.id);
      return;
    }
    if (folderId) {
      folderId = currentFolder().folderId;
      sessionStorage.removeItem("fabula-folder-view:" + bridge.projectTitle());
      selection.clear();
      render();
    } else togglePanel("spaces");
  }

  const pointers = new Map();
  let cameraFrame = null;
  function stopCameraMotion() {
    if (cameraFrame) {
      cancelAnimationFrame(cameraFrame);
      cameraFrame = null;
    }
    if (world.getAnimations().length) {
      const matrix = new DOMMatrix(getComputedStyle(world).transform);
      Object.assign(camera(), { x: matrix.e, y: matrix.f, scale: matrix.a });
      world.getAnimations().forEach((a) => a.cancel());
      applyCamera();
    }
  }
  function clearDrop() {
    const old = doc.items.find((i) => i.id === dropCandidate);
    dropCandidate = null;
    dropSince = 0;
    root.querySelectorAll(".folder-hover-preview").forEach((n) => {
      n.classList.remove("folder-hover-preview");
      n.style.removeProperty("--folder-preview-scale");
    });
    root
      .querySelectorAll(".stack-drop-target,.folder-drop-target")
      .forEach((n) =>
        n.classList.remove("stack-drop-target", "folder-drop-target"),
      );
    $("#drop-hint")?.remove();
    if (old?.type === "folder" && folderFlight?.id !== old.id)
      reactFolderShell(old.id, false);
  }
  function trackDrop(point, excluded) {
    const moving = doc.items.filter((i) =>
      gesture?.items.some((g) => g.id === i.id),
    );
    const target = visible()
      .filter(
        (i) =>
          !excluded.has(i.id) &&
          !filing.has(i.id) &&
          (i.type !== "folder" ||
            (canFileItems(moving, i) &&
              (i.domainFolderId || moving.every((m) => !m.captureId)) &&
              (i.developmentCell ||
                i.id === dropCandidate ||
                nativeFolderDropMotionAllows(
                  gesture?.screenVelocity?.sample(performance.now()) || {
                    x: 0,
                    y: 0,
                  },
                )))),
      )
      .sort(
        (a, b) =>
          (b.type === "folder") - (a.type === "folder") || b.zIndex - a.zIndex,
      )
      .find((i) => {
        const r = displayItem(i);
        if (i.type === "folder") {
          const frame = selectedBounds([r]);
          if (i.developmentCell)
            return (
              point.x >= frame.x &&
              point.x <= frame.x + frame.width &&
              point.y >= frame.y &&
              point.y <= frame.y + frame.height
            );
          return (
            nativeFolderDropContains(
              { x: point.x, y: -point.y },
              { ...frame, y: -frame.y - frame.height },
            ) ||
            (point.x > frame.x + 12 &&
              point.x < frame.x + frame.width - 12 &&
              point.y >= frame.y - Math.max(30, frame.height * 0.22) &&
              point.y < frame.y + frame.height * 0.45)
          );
        }
        return (
          point.x > r.x + r.width * 0.18 &&
          point.x < r.x + r.width * 0.82 &&
          point.y > r.y + r.height * 0.18 &&
          point.y < r.y + r.height * 0.82
        );
      });
    if (
      target?.storyId ||
      (target?.type !== "folder" &&
        moving.some((i) => i.storyId || i.domainFolderId))
    ) {
      clearDrop();
      return;
    }
    if (target?.id === dropCandidate) return;
    clearDrop();
    if (!target) return;
    dropCandidate = target.id;
    dropSince = performance.now();
    nodes
      .get(target.id)
      ?.classList.add(
        target.type === "folder" ? "folder-drop-target" : "stack-drop-target",
      );
    if (target.type === "folder") previewFolderDrop(moving, target);
    if (target.type !== "folder") {
      const hint = el("div", { id: "drop-hint" }, "Release to stack");
      root.append(hint);
    }
  }
  function fileIntoFolder(items, folder) {
    if (items.some((i) => i.captureId || i.storyId) && !folder.domainFolderId)
      return false;
    if (!canFileItems(items, folder)) return false;
    const moving = new Map(
        items.map((i) => [i.id, nodes.get(i.id)]).filter(([, n]) => n),
      ),
      owner = doc;
    for (const node of moving.values())
      if (node.classList.contains("folder-hover-preview")) {
        const surface = node.querySelector(".surface"),
          scale = new DOMMatrix(getComputedStyle(surface).transform).a;
        node.style.transform += ` scale(${scale})`;
        surface.style.transition = "none";
        node.classList.remove("folder-hover-preview");
        surface.style.transform = "none";
        requestAnimationFrame(() => {
          surface.style.removeProperty("transition");
          surface.style.removeProperty("transform");
        });
      }
    const before = captureRects(moving);
    if (folder.editingCell) reactFolderShell(folder.id, true);
    for (const item of items) {
      Object.assign(item, displayItem(item));
      folderFlight?.layout.delete(item.id);
      filing.set(item.id, folder);
    }
    let nextLayer = Math.max(...doc.items.map((i) => i.zIndex)) + 1;
    for (const item of [...items].sort(
      (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
    ))
      item.zIndex = nextLayer++;
    fileItems(items, folder);
    resetStackView();
    selection.clear();
    render(false);
    // Native root/inner-layer transforms are represented by a single CSS transform.
    // AppKit's upward Y and scalar spring velocity use the browser mappings recorded in the report.
    const gathered = [...moving].map(([id, node]) => {
      const item = doc.items.find((i) => i.id === id),
        one = new Map([[id, node]]),
        gather = nativeMotionSpring("dropGather");
      const fit =
        Math.round(
          Math.min(
            0.96,
            (folder.height - 48) / item.height,
            (folder.width - 24) / item.width,
          ) * 50,
        ) / 50;
      const scale = 0.72 * fit,
        rotation = item.rotation;
      node.style.transform = folder.editingCell
        ? `translate(${folder.x + folder.width + 96 - item.width / 2}px,${folder.y + folder.height / 2 - item.height / 2}px) rotate(${rotation}deg) scale(${scale})`
        : `translate(${folder.x + folder.width / 2 - item.width / 2}px,${folder.y - 96 - item.height / 2}px) rotate(${rotation}deg) scale(${scale})`;
      node.style.pointerEvents = "none";
      node.style.zIndex = "600000";
      node.dataset.filingPhase = "gather";
      animateLayout(one, before, { spring: gather, preserveVelocity: false });
      return { id, node, item, one, scale, rotation, gather };
    });
    // Native's shared counter waits for every first-phase perceptual callback.
    // Local CASpringAnimation probes confirm this duration at all mass-range endpoints.
    const delay = Math.max(
      ...gathered.map(
        ({ gather }) =>
          2 * Math.PI * Math.sqrt(gather.mass / gather.stiffness) * 1000,
      ),
    );
    const ready = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? Promise.resolve()
      : new Promise((resolve) => setTimeout(resolve, delay));
    ready
      .then(() =>
        Promise.all(
          gathered.map(async ({ id, node, item, one, scale, rotation }) => {
            if (
              doc !== owner ||
              filing.get(id) !== folder ||
              !doc.items.includes(folder)
            )
              return;
            const current = captureRects(one);
            node.dataset.filingPhase = "sink";
            node.style.zIndex = "400000";
            node.style.transform = folderPocket(item, folder);
            await animateLayout(one, current, {
              spring: nativeMotionSpring("dropSink"),
              preserveVelocity: false,
              progressVelocity: 2,
            });
          }),
        ),
      )
      .then(async () => {
        if (
          folder.editingCell &&
          folderFlight?.id !== folder.id &&
          ![...filing].some(
            ([id, target]) => target === folder && !moving.has(id),
          )
        )
          await reactFolderShell(folder.id, false);
        for (const [id, node] of moving) {
          if (filing.get(id) === folder) {
            filing.delete(id);
            node.style.pointerEvents = "";
            delete node.dataset.filingPhase;
          }
        }
        if (doc !== owner) return;
        if (folderFlight?.id === folder.id && !folderFlight.closing)
          folderFlight.layout = folderLayout(folder);
        render(false);
      });
    return true;
  }
  function alignDelta(items, dx, dy, disabled) {
    $("#snap-guides")?.remove();
    if (disabled) return { dx, dy };
    const excluded = new Set(items.map((item) => item.id));
    const targets = visible()
      .filter((item) => !excluded.has(item.id))
      .map(displayItem);
    const {
      dx: alignedX,
      dy: alignedY,
      vertical: sx,
      horizontal: sy,
    } = snapTranslation(items, targets, { dx, dy }, camera().scale);
    if (sx !== null || sy !== null) {
      const guides = el("div", { id: "snap-guides" });
      if (sx !== null) {
        const line = el("i", { class: "vertical" });
        line.style.left = `${sx * camera().scale + camera().x}px`;
        guides.append(line);
      }
      if (sy !== null) {
        const line = el("i", { class: "horizontal" });
        line.style.top = `${sy * camera().scale + camera().y}px`;
        guides.append(line);
      }
      viewport.append(guides);
    }
    return { dx: alignedX, dy: alignedY };
  }
  viewport.addEventListener("pointerdown", (e) => {
    if (
      e.button > 1 ||
      e.target.closest(
        'input,label,[contenteditable="plaintext-only"],[contenteditable="true"]',
      ) ||
      previewState ||
      filing.size ||
      emptyingFolder
    )
      return;
    e.preventDefault();
    hideMenu();
    stopCameraMotion();
    if (e.pointerType === "touch") {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        endGesture();
        const [a, b] = [...pointers.values()];
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        gesture = {
          kind: "pinch",
          distance: Math.hypot(a.x - b.x, a.y - b.y),
          anchor: screenToWorld(middle, camera()),
          scale: camera().scale,
        };
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
    }
    const start = { x: e.clientX, y: e.clientY },
      point = worldPoint(e),
      node = e.target.closest(".item"),
      item = node && doc.items.find((i) => i.id === node.dataset.id);
    if (
      space ||
      mode === "hand" ||
      e.button === 1 ||
      (e.pointerType === "touch" && !item)
    ) {
      gesture = {
        kind: "pan",
        start,
        camera: { ...camera() },
        last: start,
        time: performance.now(),
        velocity: { x: 0, y: 0 },
      };
      viewport.classList.add("panning");
    } else if (item) {
      // Back out one level at a time: an open stack closes before the folder around it does.
      if (
        folderFlight &&
        !folderFlight.closing &&
        expandedStack &&
        item.parentStack !== expandedStack
      ) {
        toggleStack(expandedStack);
        stopCameraMotion();
        return;
      }
      if (
        folderFlight &&
        !folderFlight.closing &&
        item.id !== folderFlight.id &&
        item.folderId !== folderFlight.id
      ) {
        toggleFolder(folderFlight.id);
        return;
      }
      if (expandedStack && item.parentStack !== expandedStack) {
        toggleStack(expandedStack);
        stopCameraMotion();
      }
      const clicked = item.attachmentGroup
        ? doc.items.filter((i) => i.attachmentGroup === item.attachmentGroup)
        : !!item.parentStack && item.parentStack !== expandedStack
          ? stackMembers(item.parentStack)
          : [item];
      if (e.shiftKey) {
        const remove = clicked.every((i) => selection.has(i.id));
        clicked.forEach((i) =>
          remove ? selection.delete(i.id) : selection.add(i.id),
        );
      } else if (!selection.has(item.id))
        selection = new Set(clicked.map((i) => i.id));
      const kind =
        e.target.classList.contains("handle") &&
        ["sticky", "image"].includes(item.type)
          ? "resize"
          : e.target.classList.contains("rotate-handle") &&
              item.type === "image"
            ? "rotate"
            : "move";
      updateSelection();
      if (!selection.has(item.id)) return;
      const items = selectionWithStacks().map(sampledItem);
      gesture = {
        kind,
        resizeDirection: e.target.dataset.resize || "se",
        start,
        point,
        items,
        changed: false,
        folderClick: item.type === "folder" ? item.id : null,
        openStack:
          item.parentStack && item.parentStack !== expandedStack
            ? item.parentStack
            : null,
        pullOut:
          !!expandedStack ||
          (!!folderFlight && item.folderId === folderFlight.id),
        pullFromFolder:
          folderFlight && item.folderId === folderFlight.id
            ? folderFlight.id
            : null,
        startedAt: performance.now(),
        velocity: createVelocityTracker(),
        screenVelocity: createVelocityTracker(),
      };
      if (gesture.pullFromFolder) {
        gesture.folderBounds = selectedBounds([
          ...folderFlight.layout.values(),
          displayItem(doc.items.find((i) => i.id === folderFlight.id)),
        ]);
      }
      gesture.velocity.add(point.x, point.y, performance.now());
      gesture.screenVelocity.add(e.clientX, e.clientY, performance.now());
    } else {
      if (expandedStack) {
        toggleStack(expandedStack);
        return;
      }
      if (folderFlight && !folderFlight.closing) {
        toggleFolder(folderFlight.id);
        return;
      }
      if (!e.shiftKey) selection.clear();
      gesture = { kind: "marquee", start, point, initial: new Set(selection) };
      updateSelection();
    }
    try {
      (node || viewport).setPointerCapture(e.pointerId);
    } catch {}
  });
  viewport.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId))
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!gesture) return;
    const dx = e.clientX - gesture.start?.x,
      dy = e.clientY - gesture.start?.y,
      g = gesture;
    if (g.kind === "pinch") {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()],
        middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const scale = Math.max(
        0.15,
        Math.min(
          3,
          (g.scale * Math.hypot(a.x - b.x, a.y - b.y)) /
            Math.max(1, g.distance),
        ),
      );
      Object.assign(camera(), {
        scale,
        x: middle.x - g.anchor.x * scale,
        y: middle.y - g.anchor.y * scale,
      });
      applyCamera();
      return;
    }
    if (g.kind === "pan") {
      const now = performance.now(),
        dt = Math.max(8, now - g.time);
      g.velocity = {
        x: (e.clientX - g.last.x) / dt,
        y: (e.clientY - g.last.y) / dt,
      };
      g.time = now;
      g.last = { x: e.clientX, y: e.clientY };
      Object.assign(camera(), { x: g.camera.x + dx, y: g.camera.y + dy });
      refreshPositions();
      return;
    }
    if (
      g.folderClick &&
      doc.items.find((i) => i.id === g.folderClick)?.developmentCell
    )
      return;
    const p = worldPoint(e);
    g.screenVelocity?.add(e.clientX, e.clientY, performance.now());
    if (g.velocity) g.velocity.add(p.x, p.y, performance.now());
    if (g.kind === "marquee") {
      const box = {
        x: Math.min(g.point.x, p.x),
        y: Math.min(g.point.y, p.y),
        width: Math.abs(p.x - g.point.x),
        height: Math.abs(p.y - g.point.y),
      };
      selection = new Set(g.initial);
      for (const item of visible())
        if (rectIntersects(selectedBounds([displayItem(item)]), box)) {
          selection.add(item.id);
          if (item.parentStack)
            stackMembers(item.parentStack).forEach((i) => selection.add(i.id));
        }
      const m = $("#marquee");
      m.hidden = false;
      Object.assign(m.style, {
        left: `${Math.min(g.start.x, e.clientX)}px`,
        top: `${Math.min(g.start.y, e.clientY)}px`,
        width: `${Math.abs(dx)}px`,
        height: `${Math.abs(dy)}px`,
      });
      updateSelection();
      return;
    }
    if (
      g.pullFromFolder &&
      g.kind === "move" &&
      folderFlight?.id === g.pullFromFolder &&
      !folderFlight.closing
    ) {
      if (!g.changed) {
        if (Math.hypot(dx, dy) < 4) return;
        checkpoint();
        g.changed = true;
        for (const old of g.items)
          nodes
            .get(old.id)
            ?.getAnimations()
            .forEach((a) => a.cancel());
      }
      const bounds = g.folderBounds,
        margin = 40 / camera().scale;
      const anchor = g.items[0],
        cx = anchor.x + anchor.width / 2 + dx / camera().scale,
        cy = anchor.y + anchor.height / 2 + dy / camera().scale;
      g.folderExit =
        cx < bounds.x - margin ||
        cx > bounds.x + bounds.width + margin ||
        cy < bounds.y - margin ||
        cy > bounds.y + bounds.height + margin;
      for (const old of g.items) {
        folderFlight.layout.set(old.id, {
          ...old,
          x: old.x + dx / camera().scale,
          y: old.y + dy / camera().scale,
        });
        nodes
          .get(old.id)
          ?.classList.toggle("folder-exit-preview", g.folderExit);
      }
      refreshPositions();
      return;
    }
    if (!g.changed) {
      const distance = Math.hypot(dx, dy);
      if (distance < 4) return;
      if (g.pullOut && g.kind === "move") {
        if (!g.tethered) {
          g.tethered = true;
          g.pullStartedAt = performance.now();
          for (const old of g.items) {
            const placeholder = el("div", { class: "pull-placeholder" });
            Object.assign(placeholder.style, {
              left: `${old.x}px`,
              top: `${old.y}px`,
              width: `${old.width}px`,
              height: `${old.height}px`,
            });
            world.append(placeholder);
            nodes.get(old.id)?.classList.add("pull-tether");
          }
        }
        if (
          !nativePullShouldDetach(
            performance.now() - g.pullStartedAt,
            dx / camera().scale,
            dy / camera().scale,
            camera().scale,
          )
        ) {
          for (const old of g.items) {
            const node = nodes.get(old.id);
            node.getAnimations().forEach((a) => a.cancel());
            node.style.transform = `translate(${old.x + dx / camera().scale}px,${old.y + dy / camera().scale}px) rotate(${old.rotation}deg)`;
          }
          return;
        }
      }
      checkpoint();
      g.changed = true;
      if (
        g.kind === "move" &&
        folderFlight?.id === g.folderClick &&
        !folderFlight.closing
      ) {
        g.closingFolder = true;
        toggleFolder(g.folderClick, { restoreCamera: false });
        folderFlight.draggingClosure = true;
      }
      for (const old of g.items) {
        if (!g.pullOut)
          nodes
            .get(old.id)
            ?.getAnimations()
            .forEach((a) => a.cancel());
        if (g.pullOut) {
          const item = doc.items.find((i) => i.id === old.id);
          Object.assign(item, {
            x: old.x,
            y: old.y,
            rotation: old.rotation,
            parentStack: item.attachmentGroup ? item.parentStack : null,
          });
          if (g.pullFromFolder) item.folderId = folderId;
          delete item.stackRestore;
          scatter.delete(item.id);
          folderFlight?.layout.delete(item.id);
          if (!item.attachmentGroup) old.parentStack = null;
          delete old.stackRestore;
        }
      }
      if (g.pullOut) {
        normalizeStacks(doc.items);
        updateSelection();
      }
    }
    if (g.closingFolder && folderFlight?.closing) {
      for (const [id, node] of nodes)
        if (doc.items.find((i) => i.id === id)?.folderId === g.folderClick)
          node.style.translate = `${dx / camera().scale}px ${dy / camera().scale}px`;
    }
    const delta =
      g.kind === "move"
        ? alignDelta(
            g.items,
            dx / camera().scale,
            dy / camera().scale,
            e.altKey || g.openStack,
          )
        : null;
    for (const old of g.items) {
      const item = doc.items.find((i) => i.id === old.id);
      if (!item) continue;
      if (g.kind === "move") {
        item.x = old.x;
        item.y = old.y;
        if (old.stackRestore) item.stackRestore = { ...old.stackRestore };
        translateItems([item], delta.dx, delta.dy);
        if (e.shiftKey) {
          item.x = Math.round(item.x / 10) * 10;
          item.y = Math.round(item.y / 10) * 10;
        }
      } else if (
        g.kind === "resize" &&
        ["sticky", "image"].includes(item.type)
      ) {
        const rad = (old.rotation * Math.PI) / 180,
          localDx = (dx * Math.cos(rad) + dy * Math.sin(rad)) / camera().scale,
          localDy = (-dx * Math.sin(rad) + dy * Math.cos(rad)) / camera().scale;
        Object.assign(
          item,
          resizeCard(
            old,
            g.resizeDirection,
            localDx,
            localDy,
            item.type === "image" ||
              (e.shiftKey && g.resizeDirection.length === 2),
          ),
        );
      } else if (g.kind === "rotate" && item.type === "image") {
        const cx = old.x + old.width / 2,
          cy = old.y + old.height / 2;
        item.rotation =
          old.rotation +
          ((Math.atan2(p.y - cy, p.x - cx) -
            Math.atan2(g.point.y - cy, g.point.x - cx)) *
            180) /
            Math.PI;
        if (e.shiftKey) item.rotation = Math.round(item.rotation / 15) * 15;
      }
    }
    if (g.kind === "move")
      trackDrop(
        p,
        new Set([
          ...g.items.map((i) => i.id),
          ...visible()
            .filter(
              (i) =>
                i.folderId !==
                doc.items.find((j) => j.id === g.items[0].id)?.folderId,
            )
            .map((i) => i.id),
        ]),
      );
    refreshPositions();
  });
  function endGesture(e) {
    if (e) pointers.delete(e.pointerId);
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    if (
      g.pullFromFolder &&
      g.kind === "move" &&
      g.changed &&
      folderFlight?.id === g.pullFromFolder &&
      !folderFlight.closing
    ) {
      const moving = new Map(
          [...folderFlight.layout.keys()].map((id) => [id, nodes.get(id)]),
        ),
        before = captureRects(moving),
        folder = doc.items.find((i) => i.id === g.pullFromFolder);
      for (const old of g.items) {
        const item = doc.items.find((i) => i.id === old.id),
          pose = folderFlight.layout.get(old.id);
        nodes.get(old.id)?.classList.remove("folder-exit-preview");
        if (e?.type === "pointerup" && g.folderExit) {
          Object.assign(item, {
            x: pose.x,
            y: pose.y,
            rotation: pose.rotation,
            folderId: folder.folderId,
            parentStack: item.attachmentGroup ? item.parentStack : null,
          });
          delete item.stackRestore;
          folderFlight.layout.delete(old.id);
        } else folderFlight.layout.set(old.id, old);
      }
      if (e?.type === "pointerup" && g.folderExit)
        folderFlight.layout = folderLayout(folder);
      normalizeStacks(doc.items);
      render(false);
      animateLayout(moving, before, {
        spring: (id) =>
          nativeMotionSpring(
            g.items.some((i) => i.id === id) ? "pullReturn" : "unfold",
          ),
        preserveVelocity: false,
      });
      save();
      return;
    }
    if (
      e?.type === "pointerup" &&
      g.changed &&
      g.kind === "move" &&
      dropCandidate
    ) {
      const target = doc.items.find((i) => i.id === dropCandidate);
      if (target?.type === "folder") {
        fileIntoFolder(
          doc.items.filter((i) => g.items.some((old) => old.id === i.id)),
          target,
        );
      } else if (target && performance.now() - dropSince > 180) {
        const ids = new Set(g.items.map((i) => i.id));
        (target.parentStack
          ? stackMembers(target.parentStack)
          : [target]
        ).forEach((i) => ids.add(i.id));
        const members = doc.items.filter((i) => ids.has(i.id));
        if (
          members.every(
            (i) => !i.attachmentGroup && i.folderId === members[0].folderId,
          )
        ) {
          createStack(members, target.parentStack || undefined);
          resetStackView();
          selection = new Set(members.map((i) => i.id));
        }
      }
    }
    clearDrop();
    root.querySelectorAll(".pull-placeholder").forEach((n) => n.remove());
    root
      .querySelectorAll(".pull-tether")
      .forEach((n) => n.classList.remove("pull-tether"));
    $("#snap-guides")?.remove();
    viewport.classList.remove("panning");
    $("#marquee").hidden = true;
    if (g.changed) {
      normalizeStacks(doc.items);
      if (!filing.size && !(g.closingFolder && folderFlight?.closing)) render();
      save();
    } else if (g.tethered) {
      const returning = new Map(g.items.map((i) => [i.id, nodes.get(i.id)])),
        before = captureRects(returning);
      render(false);
      animateLayout(returning, before, {
        spring: () => nativeMotionSpring("pullReturn"),
        preserveVelocity: false,
      });
    } else if (
      e?.type === "pointerup" &&
      g.folderClick &&
      !e?.shiftKey &&
      e?.detail !== 2
    ) {
      clearTimeout(folderClickTimer);
      toggleFolder(g.folderClick);
    } else if (e?.type === "pointerup" && g.openStack && !e?.shiftKey)
      toggleStack(g.openStack);
    if (g.kind === "pan" || g.kind === "pinch") save();
  }
  viewport.addEventListener("pointerup", endGesture);
  viewport.addEventListener("pointercancel", (e) => {
    clearDrop();
    endGesture(e);
  });
  // Background double-click does not create content. Use the bottom-right Add control.
  viewport.addEventListener(
    "wheel",
    (e) => {
      if (previewState) return;
      e.preventDefault();
      stopCameraMotion();
      if (e.ctrlKey || e.metaKey)
        setCamera(
          zoomAt(
            camera(),
            { x: e.clientX, y: e.clientY },
            camera().scale * Math.exp(-e.deltaY * 0.008),
          ),
        );
      else
        setCamera({
          ...camera(),
          x: camera().x - e.deltaX,
          y: camera().y - e.deltaY,
        });
    },
    { passive: false },
  );
  function setMode(value) {
    mode = value;
    viewport.classList.toggle("hand", mode === "hand" || space);
    root
      .querySelectorAll("[data-tool]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tool === mode));
  }

  const { show: showMenu, hide: hideMenu } = createContextMenu($("#menu"));
  const addMenu = (x, y) =>
    showMenu(x, y, [
      ["Note", "sticky", () => addItem("sticky")],
      ["Folders", "folder", () => bridge.openFolders()],
    ]);
  viewport.oncontextmenu = (e) => {
    e.preventDefault();
    if (previewState) return;
    const node = e.target.closest(".item");
    if (node) {
      if (!selection.has(node.dataset.id)) {
        const item = doc.items.find((i) => i.id === node.dataset.id);
        selection = new Set(
          (item.parentStack && item.parentStack !== expandedStack
            ? stackMembers(item.parentStack)
            : [item]
          ).map((i) => i.id),
        );
      }
      updateSelection();
      if (
        selected().some((i) => i.captureId || i.storyId || i.domainFolderId)
      ) {
        showMenu(e.clientX, e.clientY, [
          ["Open", "external", () => openItem(selected()[0])],
          ...(selected().length === 1 &&
          selected()[0].domainFolderId &&
          bridge.phase() === "assets"
            ? [
                ["Open as space", "folder", () => enterFolder(selected()[0])],
                ...(bridge.canEdit()
                  ? [
                      [
                        "Empty folder",
                        "up",
                        () =>
                          void emptyThemeFolder(selected()[0].id).catch(
                            (error) => toast(error.message),
                          ),
                      ],
                      [
                        "Delete folder",
                        "trash",
                        () =>
                          void emptyThemeFolder(selected()[0].id, true).catch(
                            (error) => toast(error.message),
                          ),
                      ],
                    ]
                  : []),
              ]
            : []),
          ...(selected().every((i) => i.captureId)
            ? [
                ["Create Stack", "stack", makeStack],
                ["Unstack", "unstack", unstack],
                ["Arrange in grid", "grid", arrangeGrid],
              ]
            : []),
        ]);
        return;
      }
      showMenu(e.clientX, e.clientY, [
        ["Open", "external", () => openItem(selected()[0])],
        ["Edit", "edit", () => editItem(selected()[0])],
        ["Create Stack", "stack", makeStack],
        ["Unstack", "unstack", unstack],
        ["Arrange in grid", "grid", arrangeGrid],
        ["Duplicate", "duplicate", duplicate],
        [
          "Bring to front",
          "up",
          () => {
            checkpoint();
            selected().forEach((i) => (i.zIndex = Date.now()));
            render();
            save();
          },
        ],
        ["Delete", "trash", remove],
      ]);
    } else hideMenu();
  };
  listen(document, "pointerdown", (e) => {
    const active = document.activeElement,
      sticky = active?.closest(".item.sticky");
    if (sticky?._stickyEditing && !sticky.contains(e.target)) active.blur();
    if (!e.target.closest("#menu,#add,#settings")) hideMenu();
  });
  const panels = createBoardPanels({
    panel: $("#panel"),
    getItems: () => doc.items,
    getVisible: visible,
    getPhases: () => bridge.phases,
    getPhase: () => bridge.phase(),
    getTitle: () => bridge.projectTitle(),
    onSelect(item, search) {
      if (search) {
        resetStackView(true);
        folderId = null;
        if (item.folderId && folderFlight?.id !== item.folderId) {
          selection = new Set([item.id]);
          toggleFolder(item.folderId);
          return;
        }
      }
      selection = new Set([item.id]);
      const c = camera();
      Object.assign(c, centerCameraOnItem(item, c.scale, viewportSize()));
      render();
      nodes.get(item.id)?.classList.add("focused");
      save();
    },
    onPhase(phase) {
      if (!bridge.ephemeral) {
        folderId = null;
        folderFlight = null;
        folderFlightToken++;
        resetStackView();
        sessionStorage.removeItem(
          "fabula-folder-view:" + bridge.projectTitle(),
        );
      }
      bridge.actions.setPhase(phase);
    },
  });
  const togglePanel = panels.toggle;

  async function importMedia(files, point = center()) {
    const textOnly = (f) => /\.(txt|md)$/i.test(f.name);
    if (files.some((f) => !textOnly(f))) {
      toast("Photos and voice notes are added from your phone.");
      files = files.filter(textOnly);
      if (!files.length) return;
    }
    const loaded = [];
    let offset = 0;
    for (const file of files) {
      if (doc.items.length + loaded.length >= 2000) {
        toast("Object limit reached.");
        break;
      }
      if (file.size > 15 * 1024 * 1024) {
        toast(`${file.name}: use a file under 15 MB.`);
        continue;
      }
      const base = {
        canvasId: doc.currentCanvas,
        folderId,
        title: file.name.slice(0, 1000),
      };
      try {
        let item;
        if (/\.(txt|md)$/i.test(file.name)) {
          item = createItem("note", point.x + offset, point.y + offset, {
            ...base,
            text: (await file.text()).slice(0, 100000),
          });
        } else if (
          /^image\/(png|jpeg|gif|webp)$/.test(file.type) ||
          /^video\/(mp4|webm)$/.test(file.type)
        ) {
          const src = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const isImage = file.type.startsWith("image/");
          item = createItem(
            isImage ? "image" : "video",
            point.x + offset,
            point.y + offset,
            { ...base, src, radiusKind: 0 },
          );
          if (isImage) {
            const image = new Image();
            await new Promise((resolve, reject) => {
              image.onload = resolve;
              image.onerror = reject;
              image.src = src;
            });
            item.width = 320;
            item.height = Math.max(
              70,
              Math.min(2000, (320 * image.naturalHeight) / image.naturalWidth),
            );
          }
        } else {
          toast(`Unsupported format: ${file.name}`);
          continue;
        }
        loaded.push(item);
        offset += 35;
      } catch {
        toast(`Could not read ${file.name}`);
      }
    }
    if (loaded.length) {
      if (doc.items.length + loaded.length > 2000)
        return toast("Object limit reached.");
      if (
        !doc.canvases.some((c) => c.id === loaded[0].canvasId) ||
        (loaded[0].folderId &&
          !doc.items.some((i) => i.id === loaded[0].folderId))
      )
        return toast("Import destination changed. Please try again.");
      checkpoint();
      doc.items.push(...loaded);
      selection = new Set(loaded.map((i) => i.id));
      render();
      save();
      toast(`Added ${loaded.length} ${loaded.length === 1 ? "item" : "items"}`);
    }
  }
  viewport.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  viewport.addEventListener("drop", async (e) => {
    e.preventDefault();
    const theme = e.dataTransfer.getData("application/x-syuze-folder-theme");
    if (
      !theme ||
      bridge.phase() !== "assets" ||
      !bridge.canEdit() ||
      previewState ||
      folderId
    )
      return;
    const p = worldPoint(e);
    try {
      await bridge.createFolder?.(theme, p.x - 130, p.y - 100);
    } catch {
      toast("Could not update theme folders. Please retry.");
    }
  });
  // Paste remains available inside the inline note editor.
  function exportDocument() {
    return bridge.actions.exportBackup();
  }
  $("#document-input").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const next = validateDocument(JSON.parse(await file.text()));
      checkpoint();
      cancelFiling();
      doc = next;
      folderFlight = null;
      folderFlightToken++;
      $("#folder-controls")?.remove();
      resetStackView();
      folderId = null;
      selection.clear();
      render();
      save();
      toast("Canvas imported. Undo restores the previous canvas.");
    } catch (error) {
      toast(error.message || "Could not import this backup.");
    }
    e.target.value = "";
  };
  $("#media-input").onchange = (e) => {
    importMedia([...e.target.files]);
    e.target.value = "";
  };
  function editable(target) {
    return (
      target instanceof HTMLElement &&
      !!target.closest("input,textarea,[contenteditable]")
    );
  }
  listen(document, "keydown", (e) => {
    if (!root.getClientRects().length) return;
    if (demoOrganizing || emptyingFolder) {
      e.preventDefault();
      return;
    }
    if (e.key === "Escape") {
      if (previewState) {
        closePreview();
        return;
      }
      if ($("dialog[open]")) return;
      if (expandedStack) {
        toggleStack(expandedStack);
        return;
      }
      if (folderFlight) {
        if (!folderFlight.closing) toggleFolder(folderFlight.id);
        return;
      }
      hideMenu();
      if (!$("dialog[open]")) {
        selection.clear();
        updateSelection();
        panels.close();
      }
      return;
    }
    if (previewState) {
      if (previewState.type === "video") e.preventDefault();
      return;
    }
    if ($("dialog[open]")) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && $("#editor").open) {
        e.preventDefault();
        saveEditor();
      }
      return;
    }
    if (editable(e.target)) return;
    const mod = e.metaKey || e.ctrlKey,
      k = e.key.toLowerCase();
    if (e.altKey && !mod && e.code === "KeyS") {
      e.preventDefault();
      e.shiftKey ? unstack() : makeStack();
      return;
    }
    if (mod && ["z", "a", "d", "g", "n", "e"].includes(k)) {
      e.preventDefault();
      if (k === "z") restore(e.shiftKey ? "redo" : "undo");
      if (k === "a") {
        selection = new Set(visible().map((i) => i.id));
        updateSelection();
      }
      if (k === "d") {
        if (e.shiftKey && (folderId || folderFlight)) moveOut(true);
      }
      if (k === "g") arrangeGrid();
      if (k === "e" && e.shiftKey) exportDocument();
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      space = true;
      viewport.classList.add("hand");
      return;
    }
    if (["Backspace", "Delete"].includes(e.key)) {
      e.preventDefault();
      remove();
      return;
    }
    if (e.key === "Enter" && selection.size === 1) {
      openItem(selected()[0]);
      return;
    }
    if (e.key.startsWith("Arrow") && selection.size) {
      e.preventDefault();
      if (!e.repeat) checkpoint();
      const n = e.shiftKey ? 10 : 1,
        items = selectionWithStacks();
      if (expandedStack) detachDisplayed(items);
      if (folderFlight) {
        for (const item of items)
          if (item.folderId === folderFlight.id) {
            Object.assign(item, displayItem(item));
            item.folderId = folderId;
            folderFlight.layout.delete(item.id);
          }
        unstackItems(items, false);
      }
      translateItems(
        items,
        k === "arrowleft" ? -n : k === "arrowright" ? n : 0,
        k === "arrowup" ? -n : k === "arrowdown" ? n : 0,
      );
      render(false);
      save();
      return;
    }
    if (mod || e.altKey) return;
    if (k === "v" || k === "h") setMode(k === "v" ? "select" : "hand");
    else if (k === "0") fit();
    else if (k === "+" || k === "=") zoom(1.15);
    else if (k === "-") zoom(1 / 1.15);
    else if (k === "/") {
      e.preventDefault();
      if (panels.kind !== "search") togglePanel("search");
      $("#panel input")?.focus();
    } else if (k === "?") $("#help").showModal();
  });
  listen(document, "keyup", (e) => {
    if (e.code === "Space") {
      space = false;
      viewport.classList.toggle("hand", mode === "hand");
    }
  });
  listen(window, "blur", () => {
    space = false;
    endGesture();
    setMode(mode);
  });
  listen(window, "beforeunload", () => {
    if (dirty) persist();
  });
  let lastWidth = innerWidth,
    lastHeight = innerHeight;
  listen(window, "resize", () => {
    camera().x += (innerWidth - lastWidth) / 2;
    camera().y += (innerHeight - lastHeight) / 2;
    lastWidth = innerWidth;
    lastHeight = innerHeight;
    applyCamera();
    for (const [id, node] of nodes) {
      const item = doc.items.find((i) => i.id === id);
      if (item?.type === "note" && !node._document.content.dataset.open)
        positionNode(item, node);
    }
  });
  const zoom = (factor) => {
    const from = world.style.transform;
    setCamera(
      zoomAt(
        camera(),
        { x: innerWidth / 2, y: innerHeight / 2 },
        camera().scale * factor,
      ),
    );
    animateCamera(world, from, world.style.transform);
  };
  $("#zoom-in").onclick = () => zoom(1.2);
  $("#zoom-out").onclick = () => zoom(1 / 1.2);
  $("#zoom-level").onclick = () => fit();
  const switcher = $("#folder-drawer");
  switcher.className = "round glass";
  $(".bottom-right").insertBefore(switcher, $("#add"));
  $("#back").innerHTML = svg("back");
  $("#back").onclick = goBack;
  $("#folder-drawer").innerHTML = svg("folder");
  $("#folder-drawer").onclick = () => bridge.openFolders();
  $("#settings").innerHTML = svg("settings");
  $("#settings").onclick = () =>
    showMenu(22, innerHeight, [
      ["Undo", "undo", () => restore("undo")],
      ["Redo", "redo", () => restore("redo")],
      null,
      ["Connect phone", "phone", () => bridge.actions.qr()],
      ["Library", "library", () => bridge.actions.library()],
      ["Export board layout", "download", exportDocument],
      null,
      [
        "Light / dark",
        "sun",
        () => {
          root.classList.toggle("dark");
          try {
            localStorage.setItem(
              "fabula-board-theme",
              root.classList.contains("dark") ? "dark" : "light",
            );
          } catch {}
        },
      ],
      ["Keyboard shortcuts", "help", () => $("#help").showModal()],
      ["Sign out", "back", () => bridge.actions.signOut()],
    ]);
  $("#add").onclick = () => addMenu(innerWidth - 240, innerHeight - 285);

  $("#breadcrumb").onclick = () => {
    return;
    const target = currentFolder() || currentCanvas(),
      title = prompt("Rename", target.title);
    if (title === null) return;
    checkpoint();
    target.title = title.slice(0, 1000) || "Untitled";
    render();
    save();
  };
  $("#save-editor").onclick = saveEditor;
  $("#editor form").addEventListener("submit", (e) => {
    e.preventDefault();
    saveEditor();
  });
  $("#editor").addEventListener("cancel", (e) => {
    e.preventDefault();
    closeEditor();
  });
  $("#close-editor").onclick = (e) => {
    e.preventDefault();
    closeEditor();
  };
  let backdropTarget = null;
  const isBackdrop = (target) =>
    target === $("#editor") ||
    target?.matches(".document-scroll,.document-page");
  $("#editor").addEventListener("pointerdown", (e) => {
    backdropTarget = isBackdrop(e.target) ? e.target : null;
  });
  $("#editor").addEventListener("click", (e) => {
    if (e.target === backdropTarget && isBackdrop(e.target)) saveEditor();
    backdropTarget = null;
  });
  root.querySelectorAll("[data-panel]").forEach((b) => {
    b.innerHTML = svg(b.dataset.panel);
    b.onclick = () => togglePanel(b.dataset.panel);
  });
  root.querySelectorAll("[data-tool]").forEach((b) => {
    b.innerHTML = svg(b.dataset.tool);
    b.onclick = () => setMode(b.dataset.tool);
  });
  root.querySelectorAll("[data-add]").forEach((b) => {
    b.innerHTML = svg(b.dataset.add);
    b.onclick = () => addItem(b.dataset.add);
  });
  const defaultAccent = "#002fa7";
  function setAccent(value) {
    if (!/^#[0-9a-f]{6}$/i.test(value)) return;
    const color = value.toLowerCase();
    document.documentElement.style.setProperty("--accent", color);
    $("#accent-picker").value = color;
    $("#accent-hex").value = color.toUpperCase();
    try {
      localStorage.setItem("spatial-accent", color);
    } catch {}
  }
  $("#accent-picker").addEventListener("input", (e) =>
    setAccent(e.target.value),
  );
  $("#accent-hex").addEventListener("input", (e) => setAccent(e.target.value));
  $("#accent-hex").addEventListener("blur", () => {
    $("#accent-hex").value = $("#accent-picker").value.toUpperCase();
  });
  $("#accent-reset").onclick = () => setAccent(defaultAccent);
  try {
    setAccent(localStorage.getItem("spatial-accent") || defaultAccent);
  } catch {
    setAccent(defaultAccent);
  }
  try {
    if (localStorage.getItem("fabula-board-theme") === "dark")
      root.classList.add("dark");
  } catch {}
  let restoreFolderId = sessionStorage.getItem(
    "fabula-folder-view:" + bridge.projectTitle(),
  );
  // Where Development and Editing open: the pending area and the first few steps, large enough to read.
  function phaseCamera(phase) {
    return phaseBoardCamera(phase, doc.developmentTable || [], viewportSize());
  }

  function boot() {
    doc = bridge.read();
    fit(false);
    if (bridge.phase() !== "assets") {
      Object.assign(camera(), phaseCamera(bridge.phase()));
      applyCamera();
    }
    render(false);
    if (bridge.ephemeral) $("#save-state").textContent = "体验中 · 不保存";
    bridge.ready?.();
  }
  boot();

  let pendingAdopt = false,
    demoOrganizing = false,
    demoDisposed = false;
  // Sync may enqueue during motion, but must never cancel/restart Spatial's springs.
  // Include camera, lids and CSS transitions; document presentation is guarded below.
  const motionActive = () =>
    !!cameraFrame ||
    [...nodes.values()].some((n) => n._lidTimer) ||
    root
      .getAnimations({ subtree: true })
      .some(
        (a) =>
          (a.pending || a.playState === "running") &&
          a.effect?.getTiming().iterations !== Infinity,
      );
  const idle = () =>
    !emptyingFolder &&
    !demoOrganizing &&
    !gesture &&
    ![...nodes.values()].some((n) => n._stickyEditing) &&
    !filing.size &&
    !previewState &&
    !dirty &&
    !$("dialog[open]") &&
    !folderFlight?.closing &&
    !renderFrame &&
    !motionActive();
  let phaseSession = null;
  const flownKey = "fabula-flown:" + bridge.projectTitle(),
    flown = new Set(
      bridge.ephemeral
        ? []
        : (() => {
            try {
              return JSON.parse(localStorage.getItem(flownKey) || "[]");
            } catch {
              return [];
            }
          })(),
    );
  function markFlown(phase) {
    flown.add(phase);
    if (!bridge.ephemeral)
      try {
        localStorage.setItem(flownKey, JSON.stringify([...flown]));
      } catch {
        /* private mode */
      }
  }
  function adopt() {
    if (!idle()) {
      pendingAdopt = true;
      return;
    }
    pendingAdopt = false;
    const next = bridge.read(),
      previous = doc,
      arrived = next.items
        .filter(
          (i) =>
            !previous.items.some((j) => j.id === i.id) && i.folderId === null,
        )
        .map((i) => i.id);
    next.canvases[0].viewport = previous.canvases[0].viewport;
    for (const item of next.items) {
      const old = previous.items.find((i) => i.id === item.id);
      if (old?.viewport) item.viewport = old.viewport;
    }
    // Read even echoes to refresh bridge versions, but do not repaint unchanged data.
    if (JSON.stringify(next) === JSON.stringify(previous)) return;
    if (folderId && !next.items.some((i) => i.id === folderId)) folderId = null;
    const changedPhase = previous.phase !== next.phase;
    if (changedPhase) {
      endPhasePan(phaseSession);
      phaseSession = null;
    }
    // The first forward visit to a phase waits for its documents (AI, a placeholder for now) and flies the originals in.
    const first =
      changedPhase &&
      isForward(previous.phase, next.phase) &&
      !flown.has(next.phase);
    if (first) markFlown(next.phase);
    const phasePan = changedPhase
      ? beginPhasePan({ world, previous, next, camera: { ...camera() }, first })
      : null;
    if (phasePan) phaseSession = phasePan;
    doc = next;
    if (changedPhase) {
      $("#folder-controls")?.remove();
      folderId = null;
      folderFlight = null;
      resetStackView();
      selection.clear();
      if (next.phase !== "assets") {
        Object.assign(camera(), phaseCamera(next.phase));
        applyCamera();
      } else fit(false);
    }
    if (restoreFolderId && bridge.phase() === "assets") {
      const folder = doc.items.find(
        (i) => i.id === restoreFolderId && i.domainFolderId,
      );
      if (folder) {
        restoreFolderId = null;
        enterFolder(folder);
        return;
      }
    }
    if (
      !previous.items.some((i) => i.domainFolderId) &&
      next.items.some((i) => i.domainFolderId)
    ) {
      if (next.phase === "assets") fit(false);
      else {
        Object.assign(camera(), phaseCamera(next.phase));
        applyCamera();
      }
    }
    if (folderFlight) {
      const folder = doc.items.find((i) => i.id === folderFlight.id);
      if (folder) folderFlight.layout = folderLayout(folder);
    }
    if (selection.size)
      selection = new Set(
        [...selection].filter((id) => doc.items.some((i) => i.id === id)),
      );
    render(!changedPhase);
    playPhasePan(phasePan, { world, nodes, next });
    // The real cards of a stack that was waiting for its Fragment take over from the placeholders in place.
    const draftKeys = new Set(
      previous.items.filter((i) => i.drafting).map(thingKey),
    );
    const replacesDraft = (id) => {
      const item = next.items.find((i) => i.id === id);
      return !!item && draftKeys.has(thingKey(item));
    };
    const taken =
      !changedPhase && phaseSession
        ? arriveInPhase(phaseSession, {
            nodes,
            next,
            ids: next.items
              .filter((i) => !previous.items.some((j) => j.id === i.id))
              .map((i) => i.id),
          })
        : new Set();
    if (
      !changedPhase &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      for (const id of arrived.filter(
        (id) => !taken.has(id) && !replacesDraft(id),
      )) {
        const node = nodes.get(id);
        if (!node) continue;
        const t = node.style.transform;
        node.animate(
          [
            { opacity: 0, transform: `${t} scale(.9)` },
            { opacity: 1, transform: t },
          ],
          { duration: 380, easing: "cubic-bezier(.22,.8,.25,1)" },
        );
      }
  }
  const adoptTimer = setInterval(() => {
    if (pendingAdopt) adopt();
  }, 250);
  const unsubscribe = bridge.subscribe(() => {
    documentView.refreshStory();
    adopt();
  });
  function previewFolderDrop(items, folder) {
    for (const item of items) {
      const node = nodes.get(item.id);
      node?.style.setProperty(
        "--folder-preview-scale",
        String(
          Math.min(
            0.72,
            (folder.width * 0.82) / item.width,
            (folder.height * 0.85) / item.height,
          ),
        ),
      );
      node?.classList.add("folder-hover-preview");
    }
    nodes.get(folder.id)?.classList.add("folder-drop-target");
    const lid = nodes.get(folder.id)?.querySelector(".folder-lid");
    if (lid)
      animateFolderLid(lid, true, {
        angle: folder.editingCell ? 20 : 24,
        spring: { stiffness: 100, damping: 10, mass: 0.32 },
        preserveVelocity: false,
      });
  }
  async function organizeDemo(groups, onProgress, showPointer = false) {
    if (demoOrganizing) return;
    if (documentView.isOpen) await documentView.close();
    if ($("dialog[open]")) closeEditor();
    await persist();
    // Domain drafts can finish before React and the animated canvas have adopted every item.
    // Wait before taking the organization lock; adopt() deliberately pauses while it is held.
    const expected = new Set(
      groups.flatMap((group) => [group.folderId, ...group.ids]),
    );
    const deadline = performance.now() + 15000;
    while (
      [...expected].some(
        (id) => !doc.items.some((item) => item.id === id) || !nodes.has(id),
      )
    ) {
      if (demoDisposed) throw Error("Demo closed");
      if (performance.now() > deadline)
        throw Error("Document is syncing. Please try again.");
      adopt();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    demoOrganizing = true;
    const pointer = showPointer ? createDemoPointer(world) : null;
    try {
      if (folderFlight) {
        folderFlight = null;
        folderFlightToken++;
        $("#folder-controls")?.remove();
      }
      folderId = null;
      resetStackView();
      selection.clear();
      render(false);
      // Automatic filing shares one camera, so overlapping groups never fight for it.
      if (!pointer && groups.length) {
        const ids = new Set(groups.flatMap((g) => [...g.ids, g.folderId]));
        const bounds = selectedBounds(
          doc.items
            .filter((i) => ids.has(i.id))
            .map((i) => {
              const parent = doc.items.find((f) => f.id === i.folderId);
              return parent
                ? { ...i, x: i.x + parent.x, y: i.y + parent.y }
                : i;
            }),
        );
        const from = getComputedStyle(world).transform,
          scale = Math.max(
            0.12,
            Math.min(
              0.72,
              (innerWidth - 160) / bounds.width,
              (innerHeight - 230) / bounds.height,
            ),
          );
        Object.assign(camera(), {
          scale,
          x: (innerWidth - bounds.width * scale) / 2 - bounds.x * scale,
          y: 145 - bounds.y * scale,
        });
        applyCamera();
        await animateCamera(world, from, world.style.transform);
      }
      const organizeGroup = async (group, index) => {
        if (!pointer && !matchMedia("(prefers-reduced-motion: reduce)").matches)
          await new Promise((resolve) => setTimeout(resolve, index * 180));
        if (demoDisposed) throw Error("Demo closed");
        const folder = doc.items.find((i) => i.id === group.folderId);
        if (!folder) throw Error("Demo destination is unavailable");
        const ids = new Set(group.ids);
        for (const i of doc.items)
          if (i.storyReference && ids.has("story:" + i.ownerStoryId))
            ids.add(i.id);
        const items = doc.items.filter((i) => ids.has(i.id));
        if (group.ids.some((id) => !items.some((item) => item.id === id)))
          throw Error("Document is syncing. Please try again.");
        onProgress?.(`${index + 1} / ${groups.length} · ${group.label}`);
        // Keep the same nodes, lift them from their actual folder, then move together.
        const before = captureRects(nodes);
        for (const item of items) {
          const parent = doc.items.find((f) => f.id === item.folderId);
          if (parent) {
            item.x += parent.x;
            item.y += parent.y;
          }
          item.folderId = null;
          filing.delete(item.id);
        }
        render(false);
        await animateLayout(
          new Map(items.map((i) => [i.id, nodes.get(i.id)])),
          before,
          { spring: nativeMotionSpring("unfold"), preserveVelocity: false },
        );
        if (pointer) {
          const from = getComputedStyle(world).transform,
            c = camera(),
            bounds = selectedBounds([...items, folder]);
          const scale = Math.max(
            0.18,
            Math.min(
              0.72,
              (innerWidth - 160) / bounds.width,
              (innerHeight - 230) / bounds.height,
            ),
          );
          Object.assign(c, {
            scale,
            x: (innerWidth - bounds.width * scale) / 2 - bounds.x * scale,
            y: 145 - bounds.y * scale,
          });
          applyCamera();
          await animateCamera(world, from, world.style.transform);
        }
        if (pointer) {
          await pointer.select(selectedBounds(items), camera().scale);
          selection = new Set(items.map((i) => i.id));
          updateSelection();
        }
        if (group.stackId) {
          const beforeStack = captureRects(nodes);
          createStack(items, group.stackId);
          render(false);
          await animateLayout(
            new Map(items.map((i) => [i.id, nodes.get(i.id)])),
            beforeStack,
            {
              spring: nativeMotionSpring("dropGather"),
              preserveVelocity: false,
            },
          );
        }
        if (pointer) {
          pointer.label(group.stackId ? "拖入 Folder" : "拖入 Cell");
          await pointer.move(items[0].x + items[0].width / 2, items[0].y + 30);
        }
        const moving = new Map(items.map((i) => [i.id, nodes.get(i.id)])),
          rects = captureRects(moving);
        if (pointer) {
          // The held pointer and retained stack share one displacement and spring.
          const x = folder.x + folder.width / 2,
            y = folder.y + folder.height * 0.35;
          const dx = x - (items[0].x + items[0].width / 2),
            dy = y - (items[0].y + 30),
            spring = nativeMotionSpring("dropGather");
          pointer.press();
          items.forEach((item) => {
            item.x += dx;
            item.y += dy;
          });
          render(false);
          await Promise.all([
            animateLayout(moving, rects, { spring, preserveVelocity: false }),
            pointer.dragTo(x, y, spring),
          ]);
          if (demoDisposed) return;
          previewFolderDrop(items, folder);
          // Paint hover first, let its shrink finish, then hold before releasing.
          for (const node of moving.values())
            getComputedStyle(node.querySelector(".surface")).transform;
          await Promise.all(
            [...moving.values()].flatMap((node) =>
              node
                .querySelector(".surface")
                .getAnimations()
                .map((a) => a.finished.catch(() => {})),
            ),
          );
          if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
            await new Promise((resolve) =>
              setTimeout(
                resolve,
                parseFloat(
                  getComputedStyle(root).getPropertyValue("--fb-dur"),
                ) || 220,
              ),
            );
          if (demoDisposed) return;
          pointer.release();
        } else {
          items.forEach((item, j) => {
            item.x = folder.editingCell
              ? folder.x + folder.width + 90
              : folder.x - 290;
            item.y = folder.editingCell
              ? folder.y + folder.height / 2 - item.height / 2
              : folder.y + 45;
            item.rotation = ((j % 3) - 1) * 3;
          });
          render(false);
          await animateLayout(moving, rects, {
            spring: nativeMotionSpring("dropGather"),
            preserveVelocity: false,
          });
        }
        if (!fileIntoFolder(items, folder))
          throw Error("Arranging failed, please retry");
        nodes.get(folder.id)?.classList.remove("folder-drop-target");
        await new Promise((resolve) => {
          const check = () =>
            items.some((i) => filing.has(i.id)) && !demoDisposed
              ? requestAnimationFrame(check)
              : resolve();
          check();
        });
      };
      if (pointer) {
        for (let index = 0; index < groups.length; index++)
          await organizeGroup(groups[index], index);
      } else {
        const results = await Promise.allSettled(groups.map(organizeGroup));
        const failure = results.find((r) => r.status === "rejected");
        if (failure) throw failure.reason;
      }
      if (bridge.phase() === "editing") {
        const from = getComputedStyle(world).transform;
        Object.assign(camera(), phaseCamera("editing"));
        applyCamera();
        await animateCamera(world, from, world.style.transform);
      }
      await bridge.save(doc);
      dirty = false;
      $("#save-state").textContent = "体验中 · 不保存";
    } finally {
      pointer?.destroy();
      demoOrganizing = false;
    }
  }

  async function openStoryDocument(id) {
    const deadline = performance.now() + 6000;
    while (bridge.documents) {
      const data = bridge.documents.read(id);
      if (
        data &&
        data.history.some((r) => r.id === data.node.adopted_revision_id)
      )
        break;
      if (performance.now() > deadline) {
        toast("Document is syncing. Please try again.");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (demoDisposed) return;
    }
    if (documentView.isOpen) await documentView.close();
    adopt();
    let item = doc.items.find((i) => i.storyId === id && !i.storyReference);
    if (!item) {
      const data = bridge.documents?.read(id);
      if (!data) return;
      const revision = data.history.find(
          (r) => r.id === data.node.adopted_revision_id,
        ),
        c = camera();
      item = {
        id: "story:" + id,
        type: "note",
        storyId: id,
        title: data.node.title,
        text: revision?.body || "",
        width: 210,
        height: 297,
        x: (innerWidth / 2 - c.x) / c.scale - 105,
        y: (innerHeight / 2 - c.y) / c.scale - 148.5,
        rotation: 0,
        zIndex: 0,
        color: "neutral",
        radiusKind: 1,
        canvasId: doc.currentCanvas,
        folderId: null,
      };
      const node = makeItem(item);
      nodes.set(item.id, node);
      world.append(node);
      positionNode(item, node);
    }
    showDocument(item);
  }

  // The Memoir is the workspace right of Editing: while it is open the board stays one workspace to the left, out of sight.
  let driftAnimation = null;
  function driftBoard(toward) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      world.style.translate = toward ? `${-innerWidth}px 0px` : "";
      return;
    }
    const target = toward ? -innerWidth : 0,
      current = parseFloat(getComputedStyle(world).translate) || 0;
    driftAnimation?.cancel();
    const samples = springFrames(
        { x: current },
        { x: target },
        {},
        { stiffness: 90, damping: 18, mass: 1 },
      ),
      duration = samples.at(-1).time * 1000 || 1;
    world.style.translate = `${target}px 0px`;
    driftAnimation = world.animate(
      samples.map((s) => ({
        translate: `${s.values.x}px 0px`,
        offset: Math.min(1, (s.time * 1000) / duration),
      })),
      { duration, easing: "linear" },
    );
    if (!toward)
      driftAnimation.finished
        .then(() => {
          if (!world.style.translate.startsWith("-"))
            world.style.removeProperty("translate");
        })
        .catch(() => {});
  }
  const api = {
    emptyFolder: (id, remove = false) => emptyThemeFolder(id, remove),
    themeDropPoint: () => {
      const p = center();
      return { x: p.x - 130, y: p.y - 100 };
    },
    driftBoard,
    retrySave: persist,
    prepareNavigation: async () => {
      if (emptyingFolder)
        throw Error("Please wait for the current move to finish.");
      await assetPreview.close();
      if (documentView.isOpen) await documentView.close();
      if ($("dialog[open]")) closeEditor();
      await persist();
    },
    waitForPhase: (phase) =>
      new Promise((resolve, reject) => {
        const started = performance.now();
        const check = () => {
          if (demoDisposed) return reject(Error("Demo closed"));
          if (doc.phase === phase) return resolve();
          if (performance.now() - started > 10000)
            return reject(Error("Stage is still settling. Please retry."));
          adopt();
          requestAnimationFrame(check);
        };
        check();
      }),
    organizeDemo,
    openStory: openStoryDocument,
    adopt,
    toggleFolder: (id) => toggleFolder(id),
    openFolderFor: (id) => {
      const item = doc.items.find((i) => i.id === id);
      if (item?.type === "folder" && folderFlight?.id !== id) toggleFolder(id);
    },
    focusItem(id) {
      const item = doc.items.find((i) => i.id === id);
      if (!item) return;
      const c = camera();
      Object.assign(c, centerCameraOnItem(item, c.scale, viewportSize()));
      applyCamera();
    },
    fit: () => fit(),
    frame: (area, { animate = true } = {}) => {
      if (gesture || previewState || documentView.isOpen || $("dialog[open]"))
        return;
      const bounds = selectedBounds(visible().map(displayItem));
      const next = frameBoardCamera(bounds, area);
      if (!next) return;
      const from = getComputedStyle(world).transform;
      Object.assign(camera(), next);
      applyCamera();
      if (animate) animateCamera(world, from, world.style.transform);
    },
    reveal(id, { open = false } = {}) {
      adopt();
      const item = doc.items.find((i) => i.id === id);
      if (!item) return;
      if (open && item.type === "folder") {
        if (folderFlight?.id !== id || folderFlight.closing) toggleFolder(id);
        return;
      }
      const from = getComputedStyle(world).transform,
        c = camera(),
        s = c.scale;
      Object.assign(c, centerCameraOnItem(item, s, viewportSize()));
      applyCamera();
      animateCamera(world, from, world.style.transform);
    },
    destroy() {
      demoDisposed = true;
      clearTimeout(folderClickTimer);
      clearInterval(adoptTimer);
      unsubscribe();
      listeners.forEach((f) => f());
      audioPlayers.forEach((f) => f());
      assetPreview.destroy();
      documentView.destroy();
      for (const node of [...nodes.values(), ...parkedNodes.values()]) {
        node._document?.editor.destroy();
        node._sticky?.editor.destroy();
        node.querySelector(".voice-bar")?.dispose();
      }
      if (renderFrame) cancelAnimationFrame(renderFrame);
      if (cameraFrame) cancelAnimationFrame(cameraFrame);
      clearTimeout(saveTimer);
      clearTimeout(toastTimer);
      if (dirty) persist();
      root.replaceChildren();
    },
  };
  return api;
}
