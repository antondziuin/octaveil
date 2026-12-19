/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
export function orbit(yaw, pitch) {
  const r = Math.cos(pitch);
  const f = [Math.sin(yaw) * r, Math.sin(pitch), Math.cos(yaw) * r];
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up = [-Math.sin(pitch) * Math.sin(yaw), r, -Math.sin(pitch) * Math.cos(yaw)];
  return { fwd: f, right, up };
}
export function frameSize(aspect, zoom) {
  const extent = 1 / zoom;
  return [extent * Math.max(1, aspect), extent * Math.max(1, 1 / aspect)];
}
export function columns({ right, up, fwd }) {
  return [...right, ...up, ...fwd];
}
