import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connection, compress, render, readJSON } from "./workstation.mjs";

test("the imported file only configures a hosted Amplify endpoint and publishable key", () => {
  const url = "https://test--shop.backend.amplify.app";
  assert.deepEqual(connection({ url, key: "test", paths: { Blender: "untrusted" } }), { url, key: "test" });
  for (const unsafe of ["http://localhost", url + ".example.org", url + "@example.org", url + "/path", "file:///tmp/file"]) {
    assert.throws(() => connection({ url: unsafe, key: "test" }));
  }
  assert.throws(() => connection({ url, key: "" }));
});

test("oversized images are resized and compressed until they fit the project", () => {
  let attempts = 0;
  const image = {
    getSize: () => ({ width: 2000, height: 1000 }),
    isEmpty: () => false,
    resize({ width, height }) {
      assert.equal(width, 2 * height);
      return {
        toJPEG(quality) {
          attempts++;
          return Buffer.alloc(width > 1200 || quality > 72 ? 500000 : 200000);
        },
      };
    },
  };
  assert.ok(compress(image).length < 400000);
  assert.equal(attempts, 5);
  assert.throws(() => compress({ isEmpty: () => true }));
});

test("only fixed arguments and generated paths reach the renderer", { skip: process.platform === "win32" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio render "));
  try {
    const exe = join(dir, "test renderer");
    const scene = { version: 1, units: "in", panels: [{}], label: "a name with spaces; $100" };
    await assert.rejects(render({ ...scene, panels: [] }, exe, dir), /scene under/);
    await writeFile(exe, "#!/bin/sh\nexit 0\n", { mode: 0o700 });
    await assert.rejects(render(scene, exe, dir), /no image/);
    await writeFile(exe, '#!/bin/sh\nprintf "%s\\n" "$@" > "$9"\n');
    const output = await render(scene, exe, dir);
    const args = (await readFile(output, "utf8")).trim().split("\n");
    assert.deepEqual(args.slice(0, 5), ["--background", "--factory-startup", "--python-exit-code", "1", "--python"]);
    assert.ok(args[5].endsWith("render_cabinets.py"));
    assert.equal(args[6], "--");
    assert.deepEqual(await readJSON(args[7]), scene);
    assert.equal(args[8], output);
    await writeFile(exe, "#!/bin/sh\nexit 1\n");
    await assert.rejects(render(scene, exe, dir), /Blender stopped/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
