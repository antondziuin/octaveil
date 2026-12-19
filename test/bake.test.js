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
    for (const file of ["index", "projection", "pose", "shaders", "sparse", "pages"])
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
      if (allocations) throw Error("Orbit allocated " + allocations + " textures");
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
