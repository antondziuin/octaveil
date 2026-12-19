/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
// Trusted local control plane. Provision inputs out of band and publish only
// completed assets. The gallery never exposes this service.
import { createServer } from 'node:http';
import { resolve, join } from 'node:path';
import { bake, within } from './bake.js';
const token = process.env.OCTAVEIL_TOKEN;
if (!token || token.length < 24)
  throw Error('Set OCTAVEIL_TOKEN to a random value of at least 24 characters');
const input = resolve(process.env.OCTAVEIL_INPUT || 'inbox');
const output = resolve(process.env.OCTAVEIL_OUTPUT || 'output');
let busy = false;
createServer(async (req, res) => {
  function send(status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  if (req.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'Unauthorized' });
  if (req.method === 'GET' && req.url === '/health') return send(200, { busy });
  if (req.method !== 'POST' || req.url !== '/v1/bakes') return send(404, { error: 'Not found' });
  if (busy) return send(409, { error: 'Baker busy' });
  busy = true;
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) {
      body += part;
      if (body.length > 4096) return send(413, { error: 'Request too large' });
    }
    const { source, id, side, grid, quality } = JSON.parse(body);
    if (typeof source !== 'string' || typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id))
      throw Error('Invalid job');
    const file = await within(input, source);
    send(201, await bake(file, join(output, id), { side, grid, quality }));
  } catch (e) {
    console.error(e.message);
    send(422, { error: 'Invalid job or failed import' });
  } finally {
    busy = false;
  }
}).listen(Number(process.env.PORT || 8795), '127.0.0.1', () =>
  console.log('Octaveil baker ready on loopback'),
);
