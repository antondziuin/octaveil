/* SPDX-License-Identifier: Apache-2.0 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// Execute the actual README example, substituting only browser/player dependencies.
async function setupEmbed() {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const section = readme.split('## Embed the player\n')[1];
  const script = section?.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'README embed module is missing');
  const importLine = "import { createViewer } from './client/index.js';";
  assert.ok(script.includes(importLine));
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const window = new EventTarget();
  const canvas = { onpointermove: null };
  let disposals = 0;
  let draws = 0;
  const player = {
    draw() { if (disposals === 0) draws++; },
    dispose() { disposals++; },
  };
  const document = { querySelector: selector => {
    assert.equal(selector, '#product');
    return canvas;
  } };
  const createViewer = async (element, path) => {
    assert.equal(element, canvas);
    assert.equal(path, './output/island/manifest.json');
    return player;
  };
  const execute = new AsyncFunction('window', 'document', 'createViewer',
    script.replace(importLine, '') + '\nreturn typeof disposeViewer === "function" ? disposeViewer : undefined;');
  const disposeViewer = await execute(window, document, createViewer);
  return {
    get draws() { return draws; },
    get disposals() { return disposals; },
    hide(persisted) {
      const event = new Event('pagehide');
      Object.defineProperty(event, 'persisted', { value: persisted });
      window.dispatchEvent(event);
    },
    drag() { canvas.onpointermove?.({ buttons: 1, movementX: 8 }); },
    disposeViewer,
    canvas,
  };
}

test('README embed retains the same drawable player across repeated cached hides', async () => {
  const embed = await setupEmbed();
  assert.equal(embed.draws, 1);
  for (let i = 0; i < 2; i++) {
    embed.hide(true);
    assert.equal(embed.disposals, 0);
    embed.drag();
    assert.equal(embed.draws, i + 2);
  }
  embed.hide(false);
  embed.hide(false);
  assert.equal(embed.disposals, 1);
  assert.equal(embed.canvas.onpointermove, null);
});

test('README embed releases the player just once on ordinary navigation', async () => {
  const embed = await setupEmbed();
  embed.hide(false);
  embed.hide(false);
  assert.equal(embed.disposals, 1);
  embed.drag();
  assert.equal(embed.draws, 1);
});

test('README embed supports explicit removal without later double disposal', async () => {
  const embed = await setupEmbed();
  embed.hide(true);
  assert.equal(typeof embed.disposeViewer, 'function');
  embed.disposeViewer();
  embed.disposeViewer();
  embed.hide(false);
  assert.equal(embed.disposals, 1);
  assert.equal(embed.canvas.onpointermove, null);
});
