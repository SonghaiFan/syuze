import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, createItem, screenToWorld, zoomAt, rectIntersects, selectedBounds, validateDocument, History, createStack, unstackItems, translateItems, normalizeStacks, stackScatterLayout } from '../../src/spatial/model.js';

test('zoom preserves the world point under the pointer, including limits', () => {
  const viewport = { x: 120, y: -80, scale: 0.5 }, pointer = { x: 360, y: 220 };
  for (const scale of [0.01, 0.75, 8]) {
    const next = zoomAt(viewport, pointer, scale);
    assert.deepEqual(screenToWorld(pointer, next), screenToWorld(pointer, viewport));
    assert.ok(next.scale >= 0.15 && next.scale <= 3);
  }
});

test('selection bounds include rotated objects and intersection handles negative positions', () => {
  assert.equal(selectedBounds([]), null);
  const bounds = selectedBounds([{ x: 0, y: 0, width: 100, height: 200, rotation: 90 }]);
  for (const [key, value] of Object.entries({ x: -50, y: 50, width: 200, height: 100 })) assert.ok(Math.abs(bounds[key] - value) < 1e-8);
  assert.ok(rectIntersects({ x: -20, y: -20, width: 30, height: 30 }, { x: 0, y: 0, width: 10, height: 10 }));
  assert.equal(rectIntersects({ x: -20, y: -20, width: 5, height: 5 }, { x: 0, y: 0, width: 10, height: 10 }), false);
});

test('import roundtrip preserves nested folders but strips unknown fields', () => {
  const doc = createDocument(), folder = createItem('folder', 0, 0);
  doc.items.push(folder, createItem('sticky', 30, 30, { folderId: folder.id, text: '<script>plain text</script>', arbitraryHTML: '<iframe />' }));
  const restored = validateDocument(JSON.parse(JSON.stringify(doc)));
  assert.equal(restored.items[1].text, '<script>plain text</script>');
  assert.equal(restored.items[1].arbitraryHTML, undefined);
  restored.items[0].title = 'Edited';
  assert.notEqual(doc.items[0].title, 'Edited');
});

test('import rejects invalid references, cycles, geometry and duplicate IDs', () => {
  for (const mutate of [
    d => { d.items[0].x = Infinity; },
    d => { d.items[0].width = -1; },
    d => { d.items[0].canvasId = 'missing'; },
    d => { d.items[0].folderId = d.items[0].id; },
    d => { d.items.push({ ...d.items[0] }); },
    d => { d.items[0].folderId = 'missing'; },
    d => { const second = createItem('folder', 0, 0, { folderId: d.items[0].id }); d.items[0].folderId = second.id; d.items.push(second); },
  ]) {
    const doc = createDocument(); doc.items.push(createItem('folder', 0, 0)); mutate(doc);
    assert.throws(() => validateDocument(doc), /Invalid document/);
  }
});

test('corner style survives export roundtrip and defaults to soft for older documents', () => {
  const doc = createDocument();
  doc.items = [createItem('note', 0, 0), createItem('image', 0, 0, { radiusKind: 0 })];
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(doc))).items.map(item => item.radiusKind), [1, 0]);
  delete doc.items[0].radiusKind;
  assert.equal(validateDocument(doc).items[0].radiusKind, 1);
  doc.items[0].radiusKind = 2;
  assert.throws(() => validateDocument(doc), /corner style/);
});

test('import rejects executable URLs and accepts limited local media', () => {
  for (const src of ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', '/assets/../secret.png', 'https://example.com/a.png']) {
    const doc = createDocument(); doc.items.push(createItem('image', 0, 0, { src }));
    assert.throws(() => validateDocument(doc), /media source/);
  }
  for (const src of ['/assets/photo.png', 'data:image/png;base64,AAAA']) {
    const doc = createDocument(); doc.items.push(createItem('image', 0, 0, { src }));
    assert.equal(validateDocument(doc).items[0].src, src);
  }
  const doc = createDocument(); doc.items.push(createItem('webclip', 0, 0, { url: 'javascript:alert(1)' }));
  assert.throws(() => validateDocument(doc), /web URL/);
  doc.items[0].url = 'https://example.com/'; assert.equal(validateDocument(doc).items[0].url, 'https://example.com/');
});

test('history snapshots survive edits, redo and branch changes with bounded depth', () => {
  const history = new History(), doc = createDocument();
  history.push(doc); doc.items.push(createItem('note', 0, 0));
  const previous = history.undo(doc); assert.equal(previous.items.length, 0);
  const restored = history.redo(previous); assert.equal(restored.items.length, 1);
  history.undo(restored); history.push(previous); assert.equal(history.redo(previous), null);
  for (let i = 0; i < 100; i++) history.push(doc);
  assert.equal(history.past.length, 60);
});


test('legacy version 1 items load with no stack membership', () => {
  const doc = createDocument(); doc.items = [createItem('note', 12, 34)];
  delete doc.items[0].parentStack;
  const loaded = validateDocument(JSON.parse(JSON.stringify(doc)));
  assert.equal(loaded.items[0].parentStack, null);
  assert.equal(loaded.items[0].x, 12);
});

test('stack roundtrip retains membership and original geometry for unstack', () => {
  const doc = createDocument();
  doc.items = [createItem('note', -30, 15, { rotation: 12 }), createItem('image', 400, 200, { rotation: -5 })];
  const before = doc.items.map(({ x, y, rotation }) => ({ x, y, rotation }));
  assert.equal(createStack(doc.items, 'test-stack'), 'test-stack');
  const restored = validateDocument(JSON.parse(JSON.stringify(doc)));
  assert.deepEqual(restored.items.map(item => item.parentStack), ['test-stack', 'test-stack']);
  unstackItems(restored.items);
  assert.deepEqual(restored.items.map(({ x, y, rotation }) => ({ x, y, rotation })), before);
  assert.ok(restored.items.every(item => item.parentStack === null && !('stackRestore' in item)));
});

test('deleting all but one stack member clears membership without moving the survivor', () => {
  const items = [createItem('note', 0, 0), createItem('note', 300, 0)];
  createStack(items);
  const survivor = items[0], x = survivor.x;
  normalizeStacks([survivor]);
  assert.equal(survivor.parentStack, null); assert.equal(survivor.stackRestore, undefined); assert.equal(survivor.x, x);
});

test('stacks reject cross-container groups and nonfinite restore geometry', () => {
  const doc = createDocument();
  const folder = createItem('folder', 0, 0);
  doc.items = [folder, createItem('note', 0, 0), createItem('note', 0, 0, { folderId: folder.id })];
  assert.throws(() => createStack(doc.items.slice(1)), /container/);
  doc.items[1].parentStack = doc.items[2].parentStack = 'same-stack';
  assert.throws(() => validateDocument(doc), /stack container/);
  doc.items[2].folderId = null;
  doc.items[1].stackRestore = { x: Infinity, y: 0, rotation: 0 };
  assert.throws(() => validateDocument(doc), /stack restore geometry/);
  doc.items[1].stackRestore.x = 0;
  doc.canvases.push({ ...doc.canvases[0], id: 'second' }); doc.items[2].canvasId = 'second';
  assert.throws(() => validateDocument(doc), /stack container/);
});

test('moving a pile translates the restored layout and restacking preserves originals', () => {
  const items = [createItem('note', 10, 20), createItem('note', 400, 50)];
  createStack(items, 'first'); translateItems(items, 70, -20); createStack(items, 'second');
  unstackItems(items);
  assert.deepEqual(items.map(({ x, y }) => ({ x, y })), [{ x: 80, y: 0 }, { x: 470, y: 30 }]);
});

test('scatter layout is nonmutating, unrotated and separates variable sized cards', () => {
  const items = [createItem('note', 0, 0), createItem('image', 500, 0), createItem('sticky', 0, 500)];
  createStack(items);
  const before = structuredClone(items), layout = stackScatterLayout(items);
  assert.deepEqual(items, before); assert.equal(layout.size, 3);
  const cards = [...layout.values()];
  assert.ok(cards.every(card => card.rotation === 0));
  assert.ok(cards.every(card => Math.abs(card.y + card.height - cards[0].y - cards[0].height) < 1e-8));
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) assert.equal(rectIntersects(cards[i], cards[j]), false);
});

test('filing is atomic, rejects mixed folders and preserves stack restore coordinates',async()=>{
 const {canFileItems,fileItems}=await import('../../src/spatial/model.js');
 const folder=createItem('folder',500,300),a=createItem('note',30,40),b=createItem('image',70,80),nested=createItem('folder',0,0);
 createStack([a,b]);const prior=structuredClone([a,b]);
 assert.equal(canFileItems([a,nested],folder),false);assert.equal(fileItems([a,nested],folder),false);assert.deepEqual(a,prior[0]);
 assert.equal(fileItems([a,b],folder),true);assert.equal(a.folderId,folder.id);assert.equal(a.parentStack,b.parentStack);assert.equal(a.x,prior[0].x-500);assert.equal(a.stackRestore.x,prior[0].stackRestore.x-500);
 assert.equal(fileItems([a,b],folder),false);assert.equal(canFileItems([nested],folder),false);assert.equal(canFileItems([createItem('note',0,0)],{...folder,folderId:'legacy-parent'}),false);
});

test('native folder acquisition combines complete frame hit and strict offset radius',async()=>{
 const {nativeFolderDropContains:hit}=await import('../../src/spatial/model.js');
 const f={x:0,y:0,width:240,height:200};
 assert.equal(hit({x:120,y:88},f),true);
 assert.equal(hit({x:5,y:88},f),true); // Previously rejected by the invented 18% inset.
 assert.equal(hit({x:120,y:199},f),true);
 assert.equal(hit({x:0,y:0},f),false); // Frame corner lies outside radius.
 assert.equal(hit({x:240,y:88},f),false); // CGRect excludes max edge.
 assert.equal(hit({x:120,y:-1},f),false); // Circle does not expand frame hit.
 const large={x:0,y:0,width:400,height:400};
 assert.equal(hit({x:328,y:188},large),false);
 assert.equal(hit({x:327.99,y:188},large),true);
});

test('native folder motion gate uses strict vector speed and snap-guide kind',async()=>{
 const {nativeFolderDropMotionAllows:allows}=await import('../../src/spatial/model.js');
 assert.equal(allows({x:199.99,y:0}),true);
 assert.equal(allows({x:200,y:0}),false);
 assert.equal(allows({x:120,y:160}),false);
 assert.equal(allows({x:2000,y:0},1),true);
 assert.equal(allows({x:0,y:0},0),false);
 assert.equal(allows({x:0,y:0},2),false);
});
