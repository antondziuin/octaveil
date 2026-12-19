/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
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
  "Embedded player credit supports default, custom and disabled placement",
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
    const folder = "site/public/bakes/island/";
    const meta = JSON.parse(await readFile(folder + "manifest.json"));
    const assets = new Map([
      ["/manifest.json", folder + "manifest.json"],
      ["/" + meta.color, folder + meta.color],
      ["/" + meta.depth, folder + meta.depth],
    ]);
    for (const file of ["index", "projection", "pose", "shaders"])
      assets.set("/" + file + ".js", "client/" + file + ".js");
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<canvas></canvas>",
        });
      const path = assets.get(url.pathname);
      return path ? route.fulfill({ path }) : route.abort();
    });
    await page.goto("https://example.test/");
    const result = await page.evaluate(async () => {
      const { createViewer } = await import("/index.js");
      const canvas = document.querySelector("canvas");
      const open = (attribution) =>
        createViewer(canvas, "/manifest.json", { attribution });
      const player = await open();
      player.draw();
      const a = canvas.nextElementSibling;
      const visible = a.offsetWidth > 0 && a.offsetHeight > 0;
      player.dispose();
      const hidden = await open(false);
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
