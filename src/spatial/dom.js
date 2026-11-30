const icons = {
  back: '<path d="m13 6-6 6 6 6M7 12h12"/>',
  select: '<path d="m5 3 14 9-7 1-3 7Z"/>',
  hand: '<path d="M8 12V5a2 2 0 0 1 4 0v7-8a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 4-3 6-7 6-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2l2 2Z"/>',
  sticky: '<path d="M5 3h14v12l-6 6H5Z"/><path d="M13 21v-6h6"/>',
  note: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m3 17 6-5 4 3 4-5 4 5"/>',
  video:
    '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3Z"/>',
  webclip:
    '<path d="m10 14 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(2 0) scale(.85 1)"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3Z"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  spaces:
    '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 4v16M4 9h5"/>',
  settings:
    '<path d="M4 7h6m4 0h6M4 17h10m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  duplicate:
    '<rect x="8" y="3" width="12" height="15" rx="2"/><path d="M16 18v3H4V6h4"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 17v4h16v-4"/>',
  undo: '<path d="m8 5-5 5 5 5M3 10h10a6 6 0 0 1 0 12"/>',
  redo: '<path d="m16 5 5 5-5 5m5-5H11a6 6 0 0 0 0 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3v.1"/>',
  corners: '<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
  up: '<path d="M12 19V5m-5 5 5-5 5 5"/>',
  edit: '<path d="m4 16 12-12 4 4L8 20H4ZM13 7l4 4"/>',
  external: '<path d="M14 3h7v7m0-7L10 14M10 4H4v16h16v-6"/>',
};
icons.stack = '<path d="m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>';
icons.unstack =
  '<path d="M3 6h9v6H3zM12 12h9v6h-9zM16 4l4 4m0-4-4 4M4 17l4 4m0-4-4 4"/>';
icons.grid =
  '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/>';
icons.phone =
  '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>';
icons.feed = '<path d="M4 6h16M4 12h16M4 18h10"/>';
icons.library =
  '<rect x="3" y="4" width="6" height="16" rx="1"/><rect x="11" y="4" width="4" height="16" rx="1"/><path d="m17 6 3.5 13"/>';
export const svg = (name) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.note}</svg>`;
export const el = (tag, attrs = {}, text) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
};
export const button = (label, icon, handler) => {
  const b = el("button", { "aria-label": label, title: label });
  b.innerHTML = svg(icon);
  b.onclick = handler;
  return b;
};
