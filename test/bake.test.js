/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { build } from "esbuild";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { unpackDepth } from "../client/index.js";
import { gunzipSync } from "node:zlib";
import { bake } from "../server/bake.js";

test(
  "End-to-end OBJ + MTL with a local diffuse map",
  { skip: !process.env.OCTAVEIL_INTEGRATION },
  async (t) => {
    const tmp = await mkdtemp(join(tmpdir(), "octaveil-test-"));
    t.after(() => rm(tmp, { recursive: true, force: true }));
    await writeFile(
      join(tmp, "quad.obj"),
      [
        "mtllib palette.mtl",
        "v -1 -1 0",
        "v 1 -1 0",
        "v 1 1 0",
        "v -1 1 0",
        "vt 0 0",
        "vt 1 0",
        "vt 1 1",
        "vt 0 1",
        "usemtl red",
        "f 1/1 2/2 3/3 4/4",
      ].join("\n"),
    );
    await writeFile(
      join(tmp, "palette.mtl"),
      "newmtl red\nKd 1 1 1\nmap_Kd red.png\n",
    );
    await sharp({
      create: { width: 16, height: 16, channels: 3, background: "#ff1000" },
    })
      .png()
      .toFile(join(tmp, "red.png"));
    const m = await bake(join(tmp, "quad.obj"), join(tmp, "out"), {
      grid: 5,
      side: 64,
    });
    assert.equal(m.triangles, 2);
    const px = await sharp(await readFile(join(tmp, "out", m.color)))
      .ensureAlpha()
      .raw()
      .toBuffer();
    let hits = 0;
    for (let i = 0; i < px.length; i += 4)
      if (px[i + 3] && px[i] > px[i + 1] + 50) hits++;
    assert.ok(hits > 1000, "Material color did not survive capture");
  },
);

test(
  "Embedded player credit and oblique silhouette coverage",
  { skip: !process.env.OCTAVEIL_INTEGRATION },
  async (t) => {
    const executablePath = process.env.CHROME_PATH;
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : "chrome",
      chromiumSandbox: true,
      args: ["--enable-unsafe-swiftshader"],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const folder = "site/public/bakes/watch/";
    const reference = await build({
      entryPoints: ["site/reference.js"],
      bundle: true,
      format: "esm",
      write: false,
    });
    const meta = JSON.parse(await readFile(folder + "manifest.json"));
    const assets = new Map([
      ["/watch.glb", "site/public/models/watch.glb"],
      ["/manifest.json", folder + "manifest.json"],
      ["/" + meta.color, folder + meta.color],
      ["/" + meta.depth, folder + meta.depth],
    ]);
    for (const path of [meta.back.color, meta.back.depth])
      assets.set("/" + path, folder + path);
    for (const file of [
      "index",
      "projection",
      "pose",
      "shaders",
      "sparse",
      "pages",
      "details",
    ])
      assets.set("/" + file + ".js", "client/" + file + ".js");
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<canvas></canvas>",
        });
      if (url.pathname === "/reference.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: reference.outputFiles[0].text,
        });
      const path = assets.get(url.pathname);
      return path ? route.fulfill({ path }) : route.abort();
    });
    await page.goto("https://example.test/");
    const result = await page.evaluate(async () => {
      const { createViewer } = await import("/index.js");
      const canvas = document.querySelector("canvas");
      canvas.width = canvas.height = 352;
      const open = (attribution) =>
        createViewer(canvas, "/manifest.json", { attribution });
      const player = await open();
      const { reference } = await import("/reference.js");
      const original = document.createElement("canvas");
      original.width = original.height = 352;
      const mesh = await reference(
        original,
        "/watch.glb",
        new AbortController().signal,
      );
      const copy = document.createElement("canvas");
      copy.width = copy.height = 352;
      const ctx = copy.getContext("2d");
      function pixels(source) {
        ctx.clearRect(0, 0, 352, 352);
        ctx.drawImage(source, 0, 0);
        return ctx.getImageData(0, 0, 352, 352).data;
      }
      for (const deg of [-2, 2]) {
        const pose = {
          yaw: (182 * Math.PI) / 180,
          pitch: (deg * Math.PI) / 180,
          zoom: 1.06,
        };
        mesh.draw(pose);
        player.draw(pose);
        const ref = pixels(original),
          baked = pixels(canvas);
        let total = 0,
          mismatch = 0;
        for (let i = 3; i < ref.length; i += 4) {
          if (ref[i] > 127) total++;
          if (ref[i] > 127 !== baked[i] > 127) mismatch++;
        }
        if (total < 10000 || mismatch / total > 0.02)
          throw Error(
            `Silhouette mismatch at ${deg} degrees: ${mismatch}/${total}`,
          );
      }
      // The watch uses transmission. A moving camera must keep the same
      // render target after warm-up, even when zoom changes.
      const gl = original.getContext("webgl2");
      const makeTexture = gl.createTexture.bind(gl);
      let allocations = 0;
      gl.createTexture = () => {
        allocations++;
        return makeTexture();
      };
      for (let i = 0; i < 48; i++)
        mesh.draw({ yaw: i * 0.1, pitch: 0.26, zoom: 1 + i / 100 });
      if (allocations)
        throw Error("Orbit allocated " + allocations + " textures");
      mesh.dispose();
      const a = canvas.nextElementSibling;
      const visible = a.offsetWidth > 0 && a.offsetHeight > 0;
      player.dispose();
      const hidden = await createViewer(canvas, "/manifest.json", {
        attribution: false,
        fillGaps: false,
      });
      hidden.draw();
      const omitted = !document.querySelector("a");
      hidden.dispose();
      const host = document.createElement("a");
      document.body.append(host);
      const custom = await open(host);
      const single =
        document.querySelectorAll("a").length === 1 && host.href === a.href;
      custom.dispose();
      return [
        visible,
        a.href,
        a.textContent,
        !a.isConnected,
        omitted,
        single,
        host.isConnected,
      ];
    });
    assert.deepEqual(result, [
      true,
      "https://octaveil.dziuin.dev/",
      "Octaveil · © 2026 Anton Dziuin",
      true,
      true,
      true,
      true,
    ]);
  },
);

test(
  "A BLEND cutout writes depth on opaque texels and leaves holes empty",
  { skip: !process.env.OCTAVEIL_INTEGRATION },
  async (t) => {
    const tmp = await mkdtemp(join(tmpdir(), "octaveil-alpha-"));
    t.after(() => rm(tmp, { recursive: true, force: true }));
    const pos = [-1, -1, 0, 1, -1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0];
    const uv = [0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1];
    const data = Buffer.from(new Float32Array([...pos, ...uv]).buffer);
    await writeFile(join(tmp, "quad.bin"), data);
    const pixels = Buffer.alloc(32 * 32 * 4, 255);
    for (let i = 0; i < 32 * 32; ++i) if (i % 32 < 16) pixels[i * 4 + 3] = 0;
    await sharp(pixels, { raw: { width: 32, height: 32, channels: 4 } })
      .png()
      .toFile(join(tmp, "mask.png"));
    const gltf = {
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [
        {
          primitives: [
            { attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 },
          ],
        },
      ],
      buffers: [{ uri: "quad.bin", byteLength: data.length }],
      bufferViews: [
        { buffer: 0, byteLength: 72 },
        { buffer: 0, byteOffset: 72, byteLength: 48 },
      ],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          type: "VEC3",
          count: 6,
          min: [-1, -1, 0],
          max: [1, 1, 0],
        },
        { bufferView: 1, componentType: 5126, type: "VEC2", count: 6 },
      ],
      materials: [
        {
          alphaMode: "BLEND",
          doubleSided: true,
          pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
        },
      ],
      images: [{ uri: "mask.png" }],
      textures: [{ source: 0 }],
    };
    const src = join(tmp, "quad.gltf"),
      out = join(tmp, "out");
    await writeFile(src, JSON.stringify(gltf));
    const meta = await bake(src, out, { grid: 3, side: 64 });
    const depth = unpackDepth(
      gunzipSync(await readFile(join(out, meta.depth))),
      192,
    );
    // The central column at the equator faces the test quad.
    const row = 32 * 192 + 64;
    assert.notEqual(Boolean(depth[row + 18]), Boolean(depth[row + 46]));
  },
);
