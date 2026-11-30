// Maintained syuze canvas markup, originally imported from the Spatial learning canvas.
export default `
  <main id="viewport" tabindex="0" aria-label="Infinite canvas. Drag objects. Space and drag to pan. Pinch or Control scroll to zoom."><div id="world"></div><div id="marquee" hidden></div></main>
  <header class="topbar">
    <button id="folder-drawer" class="round glass" title="Folders" aria-label="Folders"></button><button id="back" class="round glass" title="Back" aria-label="Back"></button>
    <nav class="pill glass" aria-label="Panels"><button data-panel="spaces" title="Phases" aria-label="Phases"></button><button data-panel="search" title="Search /" aria-label="Search"></button><button data-panel="layers" title="Layers" aria-label="Layers"></button></nav>
    <button id="breadcrumb" class="crumb" title="Rename space">My space</button>
  </header>
  <div id="save-state" role="status">Saved</div>
  <aside id="panel" class="glass" hidden></aside>
  <div class="bottom-left"><button id="settings" class="round glass" title="Settings & files" aria-label="Settings and files"></button><span id="hint">Add a card with +</span></div>
  <nav id="tools" class="toolbar" aria-label="Canvas tools">
    <button data-tool="select" title="Select (V)" aria-label="Select" class="active"></button>
    <button data-tool="hand" title="Pan (H)" aria-label="Pan"></button><i></i>
    </nav>
  <div class="bottom-right"><div class="pill glass"><button id="zoom-out" aria-label="Zoom out" title="Zoom out">−</button><button id="zoom-level" title="Fit all (0)" aria-label="Fit all">100%</button><button id="zoom-in" aria-label="Zoom in" title="Zoom in">+</button></div><button id="add" class="round glass" title="Add to canvas" aria-label="Add to canvas">+</button></div>
  <div id="selection-tools" class="glass" hidden></div>
  <div id="menu" class="glass popup" hidden></div>
  <dialog id="editor"><form method="dialog" class="editor-shell"><header><span id="editor-kind">Note</span><button id="close-editor" type="button" aria-label="Close editor without saving" title="Discard changes and close">×</button></header><textarea id="edit-title" rows="1" aria-label="Title" placeholder="Untitled"></textarea><textarea id="edit-text" aria-label="Note text" placeholder="Start writing…" spellcheck="true"></textarea><div id="rich-editor" contenteditable="true" role="textbox" aria-label="Document text" aria-multiline="true" spellcheck="true" hidden></div><footer><span>Done saves · Esc discards · ⌘ Enter to save</span><button id="save-editor" type="button">Done</button></footer></form></dialog>
  <dialog id="accent-settings" aria-label="Accent color"><form method="dialog"><header><h2>Accent color</h2><button aria-label="Close accent settings">×</button></header><div class="accent-fields"><input id="accent-picker" type="color" value="#002fa7" aria-label="Accent color picker"><input id="accent-hex" value="#002FA7" aria-label="Accent hex color" pattern="#[0-9a-fA-F]{6}" maxlength="7" spellcheck="false"></div><button id="accent-reset" type="button">Reset to Klein blue</button></form></dialog>
  <dialog id="help"><form method="dialog"><header><h2>A little room for the story.</h2><button aria-label="Close help">×</button></header><p>Each asset card is a folder. Open it to see what you have gathered; drop notes and photos onto it to keep them there.</p><dl><dt>Move around</dt><dd>Space + drag, hand tool, or two-finger scroll</dd><dt>Zoom</dt><dd>Pinch / Ctrl + scroll · + / − · 0 to fit</dd><dt>Open a card</dt><dd>Click it · Esc or click away to close</dd><dt>File something</dt><dd>Drag a note or photo onto a card</dd><dt>Select several</dt><dd>Drag on the background · Shift + click</dd><dt>Stack / unstack</dt><dd>⌘ S · ⌘ Shift S</dd><dt>Duplicate / delete</dt><dd>Selection toolbar · Backspace</dd><dt>Undo / redo</dt><dd>⌘ Z · ⌘ Shift Z</dd><dt>New note</dt><dd>Use + at the bottom right</dd></dl><button class="primary">Got it</button></form></dialog>
  <input id="media-input" type="file" accept=".md,.txt" multiple hidden>
  <input id="document-input" type="file" accept="application/json,.json" hidden>
  <div id="toast" role="status" hidden></div>
  `;
