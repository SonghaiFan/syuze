import { el, button } from "./dom.js";

/** Own panel presentation; board navigation stays with the runtime callbacks. */
export function createBoardPanels({
  panel,
  getItems,
  getVisible,
  getPhases,
  getPhase,
  getTitle,
  onSelect,
  onPhase,
}) {
  let panelKind = null;
  function close() {
    panelKind = null;
    panel.hidden = true;
  }
  function togglePanel(kind) {
    if (panelKind === kind) return close();
    panelKind = kind;
    renderPanel();
  }
  function renderPanel() {
    const query = panel.querySelector("input")?.value || "";
    panel.replaceChildren();
    panel.hidden = false;
    const header = el("header");
    header.append(
      el(
        "span",
        {},
        panelKind === "spaces"
          ? "Phases"
          : panelKind === "search"
            ? "Find something"
            : "On this canvas",
      ),
      button("Close panel", "close", () => togglePanel(panelKind)),
    );
    panel.append(header);
    if (panelKind === "search") {
      const input = el("input", {
        type: "search",
        placeholder: "Search notes and folders…",
        "aria-label": "Search the board",
      });
      input.value = query;
      panel.append(input);
      const results = el("div");
      panel.append(results);
      const search = () => {
        results.replaceChildren();
        const term = input.value.trim().toLowerCase();
        const matches = term
          ? getItems()
              .filter((i) =>
                (i.title + " " + i.text).toLowerCase().includes(term),
              )
              .slice(0, 100)
          : [];
        for (const item of matches) results.append(itemRow(item, true));
        if (!matches.length)
          results.append(
            el(
              "p",
              { class: "panel-empty" },
              term
                ? "No matching notes or objects."
                : "A title, a sentence, a half-remembered thought.",
            ),
          );
      };
      input.oninput = search;
      search();
      return;
    }
    if (panelKind === "spaces") {
      for (const phase of getPhases()) {
        const b = button(phase.label, "spaces", () => {
          togglePanel("spaces");
          onPhase(phase.id);
        });
        b.className = `row ${phase.id === getPhase() ? "active" : ""}`;
        b.append(el("span", { class: "row-title" }, phase.label));
        panel.append(b);
      }
      panel.append(el("p", { class: "panel-foot" }, getTitle()));
    } else {
      for (const item of getVisible().sort((a, b) => b.zIndex - a.zIndex))
        panel.append(itemRow(item));
      if (!getVisible().length)
        panel.append(
          el(
            "p",
            { class: "panel-empty" },
            "Nothing here yet. Add your first thought.",
          ),
        );
    }
  }
  function itemRow(item, search = false) {
    const label = item.title || item.text.slice(0, 48) || item.type;
    const row = button(label, item.type, () => onSelect(item, search));
    row.className = "row";
    row.append(el("span", { class: "row-title" }, label));
    return row;
  }
  return {
    get kind() {
      return panelKind;
    },
    toggle: togglePanel,
    close,
    refresh() {
      if (panelKind) renderPanel();
    },
  };
}
