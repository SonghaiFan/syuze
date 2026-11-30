import { el, button } from "./dom.js";

export function createContextMenu(menu) {
  function hideMenu() {
    menu.hidden = true;
  }
  function showMenu(x, y, entries) {
    menu.replaceChildren();
    for (const entry of entries) {
      if (!entry) {
        menu.append(el("hr"));
        continue;
      }
      const [label, icon, action] = entry;
      const b = button(label, icon, () => {
        hideMenu();
        action();
      });
      b.append(el("span", {}, label));
      menu.append(b);
    }
    menu.hidden = false;
    menu.style.left = `${Math.max(12, Math.min(x, innerWidth - menu.offsetWidth - 12))}px`;
    menu.style.top = `${Math.max(12, Math.min(y, innerHeight - menu.offsetHeight - 12))}px`;
  }
  return { show: showMenu, hide: hideMenu };
}
