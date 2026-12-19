#!/usr/bin/env node
/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { bake, formats } from './bake.js';
const [input, out, ...args] = process.argv.slice(2);
if (!input || !out || input === '--help') {
  console.log(
    'octaveil <model> <output-dir> [--side 288] [--grid 13] [--quality 94] [--layers 1]\n' +
      formats.join(', '),
  );
  process.exit(input === '--help' ? 0 : 1);
}
try {
  const opts = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--side', '--grid', '--quality', '--layers'].includes(args[i]))
      throw Error('Unknown option ' + args[i]);
    opts[args[i].slice(2)] = Number(args[i + 1]);
  }
  console.log(await bake(input, out, opts));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
