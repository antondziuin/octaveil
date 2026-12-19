/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './style.css';
import { createViewer } from '../client/index.js';
const $ = (s) => document.querySelector(s);
const icons = {
  cube: 'M3 7 12 2 21 7V17L12 22 3 17Z M3 7 12 12 21 7 M12 12V22',
  prism: 'M12 2 22 11 12 22 2 11Z M12 2 15 12 12 22M2 11 15 12 22 11',
  split: 'M9 4H5Q3 4 3 6V18Q3 20 5 20H9M15 4H19Q21 4 21 6V18Q21 20 19 20H15M12 2V22',
  grip: 'M8 7 3 12 8 17M16 7 21 12 16 17',
  hand: 'M7 12V6a1.5 1.5 0 0 1 3 0v5-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-13 3l-3-5a1.6 1.6 0 0 1 2-2l2 2Z',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  expand: 'M9 4H4V9M15 4H20V9M9 20H4V15M15 20H20V15',
  play: 'M7 4 20 12 7 20Z',
  pause: 'M8 4V20M16 4V20',
  link: 'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  download: 'M12 3V15M7 10 12 15 17 10M4 16V20H20V16',
  arrow: 'M6 18 18 6M6 6H18V18',
};
function icon(k) {
  const size = k === 'grip' ? 23 : k === 'arrow' ? 15 : 18;
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    icons[k] +
    '"/></svg>'
  );
}
document.querySelectorAll('[data-icon]').forEach((e) => (e.innerHTML = icon(e.dataset.icon)));
const models = {
  island: {
    name: 'Island',
    yaw: 0.33,
    pitch: 0.5,
    zoom: 1.19,
    shadow: 29,
    credit: 'Pinewater by Anton Dziuin · CC0',
    link: 'https://github.com/antondziuin/octaveil/blob/main/examples/island.py',
  },
  rover: {
    name: 'Rover',
    yaw: -0.68,
    pitch: 0.37,
    zoom: 1.13,
    shadow: 31,
    credit: 'Perseverance · NASA / JPL-Caltech',
    link: 'https://science.nasa.gov/3d-resources/mars-2020-perseverance-rover/',
  },
  watch: {
    name: 'Watch',
    yaw: 0.31,
    pitch: 0.04,
    zoom: 1.02,
    shadow: 40,
    credit: 'Watch · graphiccompressor, Eric Chadwick / DGG · CC BY 4.0',
    link: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ChronographWatch',
  },
};
const params = new URLSearchParams(location.search);
let id = Object.hasOwn(models, params.get('model')) ? params.get('model') : 'island';
let mode = ['source', 'impostor'].includes(params.get('mode')) ? params.get('mode') : 'compare';
const stage = $('#stage'),
  slider = $('#slider'),
  status = $('#loading'),
  source = $('#source'),
  result = $('#result');
let pose = { ...models[id] },
  spin = false,
  raf = 0,
  last = 0,
  controller,
  mesh,
  viewer;
const format = (n) => (n / 1e6).toFixed(2) + ' MB';
function draw() {
  document.querySelector('.shadow').style.top =
    50 + Math.min(1, stage.clientWidth / stage.clientHeight) * pose.zoom * models[id].shadow + '%';
  const scale = Math.min(
    2,
    Math.max(1.4, devicePixelRatio),
    2050 / Math.max(stage.clientWidth, stage.clientHeight),
  );
  for (const c of [source, result]) {
    const w = Math.round(stage.clientWidth * scale),
      h = Math.round(stage.clientHeight * scale);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }
  if (mode !== 'source') viewer?.draw(pose);
  if (mode !== 'impostor') mesh?.draw(pose);
}
function request() {
  if (!raf)
    raf = requestAnimationFrame((t) => {
      raf = 0;
      if (spin) {
        pose.yaw += Math.min(t - last, 50) * 0.00052;
        last = t;
        request();
      }
      draw();
    });
}
new ResizeObserver(request).observe(stage);
function split(v) {
  slider.value = Math.round(Math.max(0, Math.min(100, v)));
  stage.style.setProperty(
    '--line',
    (mode === 'compare' ? slider.value : mode === 'source' ? 100 : 0) + '%',
  );
}
function mark() {
  stage.dataset.mode = mode;
  split(+slider.value);
  document
    .querySelectorAll('button[data-mode]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  document
    .querySelectorAll('#models button')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
  const u = new URL(location.href);
  u.searchParams.set('model', id);
  u.searchParams.set('mode', mode);
  history.replaceState(null, '', u);
}
async function load() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  mark();
  $('#credit').textContent = models[id].credit;
  $('#credit').href = models[id].link;
  const url = './models/' + id + '.glb';
  status.hidden = false;
  status.className = '';
  status.textContent = 'Loading ' + models[id].name + '…';
  $('#download').href = url;
  $('#download').download = id + '.glb';
  try {
    const jobs = [];
    if (!mesh && mode !== 'impostor')
      jobs.push(
        import('./reference.js')
          .then((m) => m.reference(source, url, signal))
          .then((m) => {
            if (signal.aborted) m.dispose();
            else mesh = m;
          }),
      );
    if (!viewer && mode !== 'source')
      jobs.push(
        createViewer(result, './bakes/' + id + '/manifest.json', {
          signal,
          attribution: $('#author'),
        }).then((v) => {
          if (signal.aborted) v.dispose();
          else viewer = v;
        }),
      );
    await Promise.all(jobs);
    if (signal.aborted) return;
    $('#sourceSize').textContent = mesh ? format(mesh.bytes) : 'Not loaded';
    $('#bakeSize').textContent = viewer ? format(viewer.meta.bytes) : 'Not loaded';
    $('#tri').textContent =
      (mesh?.triangles ?? viewer.meta.triangles).toLocaleString('en-US') + ' tris';
    $('#views').textContent = viewer ? viewer.meta.grid ** 2 + ' views' : '';
    $('#caption').textContent =
      mode === 'compare'
        ? 'Drag to orbit · Scroll to zoom · Slide to compare'
        : mode === 'source'
          ? 'Original GLB rendered with Three.js.'
          : 'The WebGL player uses only baked color and depth. No source mesh required.';
    // Give WebKit a presentation frame after changing textures on a reused context.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (signal.aborted) return;
    draw();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (signal.aborted) return;
    draw();
    status.hidden = true;
    request();
  } catch (err) {
    if (!signal.aborted) {
      status.textContent = 'Unable to render. ' + err.message;
      status.className = 'failed';
      console.error(err);
    }
  }
}
for (const [key, m] of Object.entries(models)) {
  const b = document.createElement('button');
  b.dataset.id = key;
  b.innerHTML = '<img alt="" src="./' + key + '.webp">' + m.name;
  b.onclick = () => {
    if (key === id && status.hidden) return;
    mesh?.dispose();
    viewer?.dispose();
    mesh = viewer = null;
    id = key;
    pose = { ...m };
    load();
  };
  $('#models').append(b);
}
document.querySelectorAll('button[data-mode]').forEach(
  (b) =>
    (b.onclick = () => {
      mode = b.dataset.mode;
      load();
    }),
);
slider.oninput = () => split(+slider.value);
function auto(enabled) {
  spin = enabled;
  $('#spin').setAttribute('aria-pressed', spin);
  $('#spin').innerHTML = icon(spin ? 'pause' : 'play');
  request();
}
$('#spin').onclick = () => auto(!spin);
$('#reset').onclick = () => {
  pose = { ...models[id] };
  auto(false);
  split(50);
};
$('#expand').onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else if (stage.requestFullscreen) await stage.requestFullscreen();
  else stage.classList.toggle('full');
};
$('#share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $('#share').textContent = 'Copied';
    setTimeout(() => ($('#share').innerHTML = icon('link') + 'Copy link'), 1700);
  } catch {
    window.prompt('Copy this link', location.href);
  }
};
const pointers = new Map();
let divider = null;
function drag(x) {
  split((100 * (x - stage.getBoundingClientRect().left)) / stage.clientWidth);
}
function zoomBy(f) {
  pose.zoom = Math.max(0.5, Math.min(3, pose.zoom * f));
  request();
}
function turn(dx, dy) {
  pose.yaw -= dx;
  pose.pitch = Math.max(-1.56, Math.min(1.56, pose.pitch + dy));
  request();
}
stage.onpointerdown = (e) => {
  if (e.target.closest('button,input,a') || e.button !== 0) return;
  stage.setPointerCapture(e.pointerId);
  if (e.target.closest('#line')) {
    divider = e.pointerId;
    drag(e.clientX);
    return;
  }
  auto(false);
  pointers.set(e.pointerId, e);
};
stage.onpointermove = (e) => {
  if (divider === e.pointerId) {
    drag(e.clientX);
    return;
  }
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  if (pointers.size === 2) {
    const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId);
    const d = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
    zoomBy(d(e) / Math.max(1, d(prev)));
  } else turn((e.clientX - prev.clientX) * 0.009, (e.clientY - prev.clientY) * 0.008);
  pointers.set(e.pointerId, e);
};
stage.onlostpointercapture = (e) => {
  if (divider === e.pointerId) divider = null;
  pointers.delete(e.pointerId);
};
stage.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.001));
  },
  { passive: false },
);
stage.onkeydown = (e) => {
  if (e.target !== stage) return;
  const k = e.key;
  if (k === 'Escape') stage.classList.remove('full');
  if (k === '+' || k === '-') zoomBy(k === '+' ? 1.12 : 0.9);
  if (k.startsWith('Arrow')) {
    e.preventDefault();
    turn(
      k === 'ArrowLeft' ? 0.12 : k === 'ArrowRight' ? -0.12 : 0,
      k === 'ArrowUp' ? 0.12 : k === 'ArrowDown' ? -0.12 : 0,
    );
  }
};
load();
