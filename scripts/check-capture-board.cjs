const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(relative) {
  const source = readFileSync(path.join(__dirname, "..", relative), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const module = { exports: {} };
  new Function("module", "exports", outputText)(module, module.exports);
  return module.exports;
}

const { reconcileCaptureLayouts, reconcileFolderLayouts } = load(
  "src/domain/capture/reconcile.ts",
);
const { createSerialQueue } = load("src/lib/sync/serialQueue.ts");
const { loadCaptureBoard } = load("src/lib/capture/loadCaptureBoard.ts");

const layout = (key, x) => ({
  capture_id: "capture",
  item_key: key,
  x,
  y: 0,
  version: 1,
  folder_id: null,
});

test("refresh preserves pending moves, including layouts absent from the server, and accepts unrelated updates", () => {
  const local = {
    id: "capture",
    layouts: [layout("moving", 100), layout("new", 200), layout("idle", 10)],
  };
  const remote = {
    id: "capture",
    note: "Remote edit",
    layouts: [layout("moving", 0), layout("idle", 20)],
  };
  const before = structuredClone([local, remote]);
  const [result] = reconcileCaptureLayouts(
    [remote],
    [local],
    new Map([
      ["capture:moving", true],
      ["capture:new", true],
    ]),
  );
  assert.equal(result.note, "Remote edit");
  assert.deepEqual(
    result.layouts.map((item) => [item.item_key, item.x]),
    [
      ["moving", 100],
      ["idle", 20],
      ["new", 200],
    ],
  );
  assert.deepEqual([local, remote], before);
  assert.deepEqual(reconcileCaptureLayouts([remote], [local], new Map()), [
    remote,
  ]);
});

test("folder refresh only retains folders with outstanding moves", () => {
  const local = [
    { id: "moving", x: 100 },
    { id: "idle", x: 10 },
  ];
  const remote = [
    { id: "moving", x: 0 },
    { id: "idle", x: 20 },
    { id: "new", x: 30 },
  ];
  assert.deepEqual(
    reconcileFolderLayouts(remote, local, new Map([["moving", true]])),
    [local[0], remote[1], remote[2]],
  );
});

test("commands execute serially and a rejected command does not poison the queue", async () => {
  const queue = createSerialQueue();
  const events = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const first = queue.enqueue(async () => {
    events.push("first");
    await gate;
    throw Error("offline");
  });
  const rejected = assert.rejects(first, /offline/);
  const second = queue.enqueue(async () => {
    events.push("second");
    return 42;
  });
  await Promise.resolve();
  assert.deepEqual(events, ["first"]);
  release();
  await rejected;
  assert.equal(await second, 42);
  assert.deepEqual(events, ["first", "second"]);
});

function fakeClient(tables, sign) {
  return {
    rpc: async () => ({ error: null }),
    from(table) {
      const query = {};
      for (const method of ["select", "eq", "is", "order", "not"])
        query[method] = () => query;
      query.returns = async () => ({ data: tables[table] ?? [], error: null });
      return query;
    },
    storage: { from: () => ({ createSignedUrl: sign }) },
  };
}

test("capture loading preserves media order, pending uploads and note overrides while reusing signed URLs", async () => {
  let signed = 0;
  const asset = (key) => ({
    kind: "image",
    state: "ready",
    asset_files: [{ object_key: key, variant: "original", state: "verified" }],
  });
  const client = fakeClient(
    {
      capture_assets: [{ id: "capture", note: "Original" }],
      capture_media: [
        {
          id: "later",
          capture_id: "capture",
          asset_id: "linked",
          position: 2,
          assets: asset("photo"),
        },
        {
          id: "earlier",
          capture_id: "capture",
          asset_id: "audio",
          position: 1,
          assets: [{ kind: "audio", state: "uploading", asset_files: [] }],
        },
      ],
      assets: [
        {
          id: "linked",
          kind: "image",
          state: "ready",
          capture_context: { capture_id: "capture" },
        },
        {
          id: "pending",
          kind: "audio",
          state: "uploading",
          capture_context: { capture_id: "capture", media_position: 3 },
        },
      ],
      note_assets: [{ capture_id: "capture", body: "Edited note", version: 2 }],
      capture_item_layouts: [layout("linked", 40)],
    },
    async () => {
      signed++;
      return { data: { signedUrl: "signed-photo" } };
    },
  );
  const cache = new Map();
  const snapshot = await loadCaptureBoard(client, "project", cache);
  const capture = snapshot.captures[0];
  assert.equal(capture.note, "Edited note");
  assert.deepEqual(
    capture.media.map((media) => [media.id, media.url]),
    [
      ["earlier", null],
      ["later", "signed-photo"],
    ],
  );
  assert.deepEqual(
    capture.pending_media.map((media) => media.asset_id),
    ["pending"],
  );
  assert.equal(capture.layouts[0].x, 40);
  await loadCaptureBoard(client, "project", cache);
  assert.equal(signed, 1);
  cache.get("photo").expires = 0;
  await loadCaptureBoard(client, "project", cache);
  assert.equal(signed, 2);
});

test("initialization failures are surfaced before querying capture data", async () => {
  await assert.rejects(
    loadCaptureBoard(
      {
        rpc: async () => ({ error: { message: "Permission denied" } }),
        from() {
          assert.fail("must not query after initialization fails");
        },
      },
      "project",
      new Map(),
    ),
    /Permission denied/,
  );
});
