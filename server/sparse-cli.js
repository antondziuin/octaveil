#!/usr/bin/env node
/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { sparse } from './sparse.js';
const [input, output, percent = '20', ...rest] = process.argv.slice(2);
if (!input || !output || rest.length || input === '--help') {
  console.log('node server/sparse-cli.js <full Q75 folder> <separate output folder> [percent=20]');
  process.exit(input === '--help' ? 0 : 1);
}
try {
  const [result] = await sparse(input, [{ output, percent: Number(percent) }]);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
