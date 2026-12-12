import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type V3 = [number, number, number]

/** Builds one vertex-colored geometry out of simple parts. */
export class Shape {
  private parts: THREE.BufferGeometry[] = []

  put(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], glow = 1): this {
    const g = geo.index ? geo.toNonIndexed() : geo
    g.deleteAttribute('uv')
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(...at))
    if (!g.getAttribute('color')) {
      const c = new THREE.Color(color).multiplyScalar(glow)
      const n = g.getAttribute('position').count
      const data = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) c.toArray(data, i * 3)
      g.setAttribute('color', new THREE.BufferAttribute(data, 3))
    }
    this.parts.push(g)
    return this
  }
  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, glow?: number) {
    return this.put(new THREE.BoxGeometry(w, h, d), color, at, rot, glow)
  }
  soft(w: number, h: number, d: number, r: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3) {
    return this.put(new RoundedBoxGeometry(w, h, d, 2, r), color, at, rot)
  }
  cyl(r0: number, r1: number, h: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, glow?: number) {
    return this.put(new THREE.CylinderGeometry(r0, r1, h, 20), color, at, rot, glow)
  }
  ball(r: number, color: THREE.ColorRepresentation, at?: V3) {
    return this.put(new THREE.SphereGeometry(r, 16, 12), color, at)
  }
  ring(r: number, tube: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, arc = Math.PI * 2) {
    return this.put(new THREE.TorusGeometry(r, tube, 8, 28, arc), color, at, rot)
  }
  /** A glowing display with a diagonal gradient. Facing +z. */
  screen(w: number, h: number, from: string, to: string, at?: V3, rot?: V3, glow = 1.6) {
    const g = new THREE.PlaneGeometry(w, h, 10, 8).toNonIndexed()
    const p = g.getAttribute('position')
    const a = new THREE.Color(from)
    const b = new THREE.Color(to)
    const data = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w + 0.5
      const v = p.getY(i) / h + 0.5
      const hill = v < 0.3 + 0.12 * Math.sin(u * 9) ? 0.3 : 1
      a.clone().lerp(b, Math.min(1, Math.max(0, v * 0.8 + u * 0.2))).multiplyScalar(glow * hill).toArray(data, i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(data, 3))
    return this.put(g, 0, at, rot)
  }
  done(): THREE.BufferGeometry {
    return mergeGeometries(this.parts)!
  }
}
const X90: V3 = [Math.PI / 2, 0, 0]
const DARK = '#15171d'

/** w and d are the room one item needs; rows are shelf heights, or floor for big items. */
export type Model = { w: number; h: number; d: number; rows: 'floor' | 'tall' | 'short'; geometry: THREE.BufferGeometry }

const builders: Record<string, [w: number, h: number, d: number, rows: Model['rows'], build: (s: Shape, c: string) => void]> = {
  console: [0.5, 0.42, 0.34, 'short', (s, c) => s
    .soft(0.15, 0.38, 0.28, 0.03, c, [0, 0.21, 0]).box(0.04, 0.36, 0.285, DARK, [0, 0.21, 0])
    .box(0.008, 0.3, 0.29, '#a855f7', [0.024, 0.21, 0], [0, 0, 0], 3).cyl(0.11, 0.11, 0.02, DARK, [0, 0.01, 0])],
  controller: [0.34, 0.26, 0.2, 'short', (s, c) => s
    .box(0.2, 0.05, 0.12, '#3a3d48', [0, 0.025, 0]).soft(0.2, 0.1, 0.06, 0.028, c, [0, 0.16, 0], [-0.25, 0, 0])
    .soft(0.065, 0.15, 0.06, 0.028, c, [-0.1, 0.115, 0], [-0.25, 0, -0.35]).soft(0.065, 0.15, 0.06, 0.028, c, [0.1, 0.115, 0], [-0.25, 0, 0.35])
    .cyl(0.018, 0.018, 0.03, DARK, [-0.04, 0.14, 0.04], X90).cyl(0.018, 0.018, 0.03, DARK, [0.04, 0.14, 0.04], X90)
    .ball(0.011, '#f43f5e', [0.088, 0.175, 0.032]).ball(0.011, '#22c55e', [0.075, 0.155, 0.034]).box(0.04, 0.012, 0.01, DARK, [-0.08, 0.17, 0.03])],
  headphones: [0.32, 0.36, 0.2, 'short', (s, c) => s
    .cyl(0.07, 0.08, 0.02, DARK, [0, 0.01, 0]).cyl(0.012, 0.012, 0.28, '#8a8f9c', [0, 0.14, 0])
    .ring(0.1, 0.016, c, [0, 0.21, 0], [0, 0, 0], Math.PI)
    .cyl(0.055, 0.055, 0.045, c, [-0.1, 0.18, 0], [0, 0, Math.PI / 2]).cyl(0.055, 0.055, 0.045, c, [0.1, 0.18, 0], [0, 0, Math.PI / 2])
    .cyl(0.048, 0.048, 0.03, DARK, [-0.07, 0.18, 0], [0, 0, Math.PI / 2]).cyl(0.048, 0.048, 0.03, DARK, [0.07, 0.18, 0], [0, 0, Math.PI / 2])],
  game: [0.2, 0.27, 0.09, 'short', (s, c) => s
    .box(0.17, 0.24, 0.022, '#20222b', [0, 0.12, 0]).screen(0.155, 0.19, '#ffd27d', c, [0, 0.105, 0.0125], [0, 0, 0], 1)
    .box(0.155, 0.026, 0.004, '#f4f4f8', [0, 0.218, 0.011])],
  card: [0.17, 0.25, 0.08, 'short', (s, c) => s
    .box(0.13, 0.22, 0.006, '#f1f2f6', [0, 0.12, 0]).box(0.11, 0.075, 0.006, c, [0, 0.145, 0.004]).box(0.06, 0.012, 0.006, '#ffffff', [-0.015, 0.155, 0.006])
    .box(0.09, 0.01, 0.006, '#9aa0ad', [0, 0.07, 0.002])],
  fridge: [1.02, 1.82, 0.85, 'floor', (s, c) => s
    .soft(0.92, 1.78, 0.72, 0.025, c, [0, 0.9, 0]).box(0.008, 1.1, 0.01, '#555b66', [0, 1.2, 0.362]).box(0.9, 0.01, 0.01, '#555b66', [0, 0.63, 0.362])
    .cyl(0.014, 0.014, 0.7, '#6b7280', [-0.06, 1.15, 0.4]).cyl(0.014, 0.014, 0.7, '#6b7280', [0.06, 1.15, 0.4]).cyl(0.014, 0.014, 0.6, '#6b7280', [0, 0.55, 0.4], [0, 0, Math.PI / 2])
    .box(0.2, 0.3, 0.012, DARK, [-0.25, 1.22, 0.362]).box(0.12, 0.02, 0.004, '#67e8f9', [-0.25, 1.33, 0.37], [0, 0, 0], 3)],
  washer: [0.78, 0.98, 0.75, 'floor', (s, c) => s
    .soft(0.68, 0.92, 0.66, 0.03, c, [0, 0.46, 0]).ring(0.21, 0.03, '#9aa1ad', [0, 0.42, 0.335]).cyl(0.2, 0.2, 0.02, '#26303f', [0, 0.42, 0.33], X90)
    .box(0.62, 0.1, 0.01, '#2a2f3a', [0, 0.82, 0.332]).cyl(0.032, 0.032, 0.03, '#d7dbe2', [0, 0.82, 0.345], X90).box(0.12, 0.03, 0.004, '#67e8f9', [0.2, 0.82, 0.339], [0, 0, 0], 3)],
  microwave: [0.64, 0.38, 0.5, 'short', (s, c) => s
    .soft(0.54, 0.31, 0.4, 0.015, c, [0, 0.16, 0]).box(0.36, 0.22, 0.01, '#0b0d12', [-0.06, 0.16, 0.202]).box(0.015, 0.22, 0.03, '#9aa1ad', [0.135, 0.16, 0.215])
    .box(0.08, 0.03, 0.006, '#4ade80', [0.2, 0.25, 0.203], [0, 0, 0], 3).cyl(0.025, 0.025, 0.02, '#8b93a1', [0.2, 0.12, 0.21], X90)],
  vacuum: [0.42, 1.2, 0.4, 'floor', (s, c) => s
    .soft(0.28, 0.08, 0.2, 0.03, '#2a2d37', [0, 0.04, 0.08]).cyl(0.02, 0.02, 0.75, '#aab0bd', [0, 0.45, 0], [-0.12, 0, 0])
    .cyl(0.065, 0.065, 0.26, c, [0, 0.86, -0.05], [-0.12, 0, 0]).cyl(0.05, 0.05, 0.16, '#d8f3ee', [0, 0.7, 0.02], [-0.12, 0, 0]).ring(0.07, 0.016, c, [0, 1.03, -0.1], [0, Math.PI / 2, 0])],
  coffee: [0.36, 0.42, 0.32, 'short', (s, c) => s
    .soft(0.24, 0.04, 0.26, 0.012, c, [0, 0.02, 0]).soft(0.24, 0.36, 0.09, 0.015, c, [0, 0.19, -0.08]).soft(0.24, 0.1, 0.24, 0.02, c, [0, 0.33, 0])
    .cyl(0.065, 0.08, 0.15, '#3b2417', [0, 0.12, 0.05]).cyl(0.06, 0.065, 0.02, DARK, [0, 0.205, 0.05]).ring(0.04, 0.009, DARK, [0.095, 0.13, 0.05]).box(0.05, 0.015, 0.005, '#fb923c', [0, 0.34, 0.122], [0, 0, 0], 3)],
  blender: [0.28, 0.44, 0.26, 'short', (s, c) => s
    .cyl(0.07, 0.095, 0.13, c, [0, 0.065, 0]).cyl(0.085, 0.06, 0.23, '#bfe3ee', [0, 0.25, 0]).cyl(0.088, 0.088, 0.03, DARK, [0, 0.38, 0])
    .cyl(0.025, 0.025, 0.02, '#f1f5f9', [0, 0.065, 0.088], X90).box(0.02, 0.17, 0.03, '#bfe3ee', [0.1, 0.26, 0])],
  tv: [2.1, 0.98, 0.3, 'tall', (s) => s
    .box(1.55, 0.89, 0.035, '#0a0b0f', [0, 0.5, 0]).screen(1.51, 0.85, '#ff6a3d', '#6d28d9', [0, 0.5, 0.019], [0, 0, 0], 1.5)
    .box(0.5, 0.015, 0.2, '#22252e', [0, 0.01, 0]).box(0.08, 0.08, 0.03, '#22252e', [0, 0.04, -0.01])],
  laptop: [0.5, 0.36, 0.4, 'short', (s, c) => s
    .soft(0.36, 0.016, 0.25, 0.006, c, [0, 0.012, 0.02]).box(0.3, 0.003, 0.11, DARK, [0, 0.021, -0.01]).box(0.1, 0.003, 0.06, '#7a8190', [0, 0.021, 0.095])
    .box(0.36, 0.24, 0.01, c, [0, 0.135, -0.135], [-0.25, 0, 0]).screen(0.335, 0.21, '#38bdf8', '#7c3aed', [0, 0.137, -0.128], [-0.25, 0, 0])],
  tablet: [0.34, 0.3, 0.2, 'short', (s, c) => s
    .box(0.26, 0.19, 0.01, c, [0, 0.13, 0], [-0.25, 0, 0]).screen(0.235, 0.165, '#fbbf24', '#ec4899', [0, 0.131, 0.0065], [-0.25, 0, 0]).box(0.1, 0.1, 0.01, '#555b68', [0, 0.05, -0.05], [0.5, 0, 0])],
  camera: [0.32, 0.27, 0.24, 'short', (s, c) => s
    .soft(0.17, 0.11, 0.07, 0.014, c, [0, 0.12, 0]).soft(0.06, 0.035, 0.06, 0.008, c, [0, 0.185, 0]).cyl(0.045, 0.048, 0.09, '#24262e', [0, 0.115, 0.07], X90)
    .cyl(0.035, 0.035, 0.005, '#4f6fa8', [0, 0.115, 0.117], X90).cyl(0.012, 0.012, 0.015, '#ef4444', [0.06, 0.18, 0]).box(0.12, 0.06, 0.1, '#e5e7eb', [0, 0.03, 0])],
  speaker: [0.36, 0.28, 0.24, 'short', (s, c) => s
    .put(new THREE.CapsuleGeometry(0.085, 0.13, 6, 20), c, [0, 0.1, 0], [0, 0, Math.PI / 2]).cyl(0.06, 0.06, 0.01, DARK, [0, 0.1, 0.081], X90).cyl(0.025, 0.04, 0.012, '#8d94a3', [0, 0.1, 0.086], X90)],
  printer: [0.62, 0.4, 0.5, 'short', (s, c) => s
    .soft(0.48, 0.22, 0.38, 0.025, c, [0, 0.12, 0]).soft(0.46, 0.05, 0.34, 0.015, '#5b6270', [0, 0.25, -0.01]).box(0.34, 0.04, 0.01, DARK, [0, 0.12, 0.19])
    .box(0.26, 0.006, 0.16, '#ffffff', [0, 0.11, 0.24]).box(0.1, 0.04, 0.006, '#67e8f9', [0.15, 0.2, 0.19], [0, 0, 0], 2)],
  paper: [0.28, 0.2, 0.36, 'short', (s, c) => s
    .box(0.23, 0.055, 0.29, '#f8fafc', [0, 0.028, 0]).box(0.232, 0.03, 0.292, c, [0, 0.028, 0]).box(0.23, 0.055, 0.29, '#f8fafc', [0, 0.085, 0]).box(0.232, 0.03, 0.292, c, [0, 0.085, 0])
    .box(0.23, 0.055, 0.29, '#f8fafc', [0, 0.142, 0]).box(0.232, 0.03, 0.292, c, [0, 0.142, 0])],
  pens: [0.2, 0.26, 0.1, 'short', (s, c) => {
    s.box(0.14, 0.2, 0.012, '#f3f4f6', [0, 0.11, -0.01]).box(0.14, 0.045, 0.014, c, [0, 0.19, -0.009])
    for (let i = 0; i < 6; i++) s.cyl(0.0075, 0.0075, 0.13, c, [-0.05 + i * 0.02, 0.09, 0.006])
  }],
  chair: [0.78, 1.15, 0.75, 'floor', (s, c) => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      s.box(0.28, 0.03, 0.05, '#3a3e49', [Math.cos(a) * 0.14, 0.08, Math.sin(a) * 0.14], [0, -a, 0]).ball(0.035, DARK, [Math.cos(a) * 0.28, 0.035, Math.sin(a) * 0.28])
    }
    s.cyl(0.025, 0.03, 0.34, '#8b93a1', [0, 0.25, 0]).soft(0.5, 0.08, 0.48, 0.035, c, [0, 0.46, 0]).soft(0.46, 0.6, 0.06, 0.028, c, [0, 0.82, -0.23], [-0.1, 0, 0])
      .soft(0.05, 0.03, 0.26, 0.012, DARK, [-0.28, 0.66, 0]).soft(0.05, 0.03, 0.26, 0.012, DARK, [0.28, 0.66, 0]).box(0.025, 0.2, 0.04, '#3a3e49', [-0.28, 0.55, 0]).box(0.025, 0.2, 0.04, '#3a3e49', [0.28, 0.55, 0])
  }],
  lamp: [0.38, 0.48, 0.32, 'short', (s, c) => s
    .cyl(0.08, 0.085, 0.02, c, [0, 0.01, 0]).cyl(0.009, 0.009, 0.27, '#8b93a1', [-0.04, 0.14, 0], [0, 0, 0.3]).cyl(0.009, 0.009, 0.2, '#8b93a1', [0.0, 0.32, 0], [0, 0, -0.85])
    .cyl(0.03, 0.075, 0.08, c, [0.08, 0.36, 0]).cyl(0.06, 0.06, 0.006, '#ffe2a8', [0.08, 0.318, 0], [0, 0, 0], 3)],
  keyboard: [0.54, 0.22, 0.26, 'short', (s, c) => {
    s.soft(0.44, 0.025, 0.15, 0.008, c, [0, 0.09, 0], [0.7, 0, 0])
    for (let r = 0; r < 4; r++) for (let k = 0; k < 12; k++) s.box(0.028, 0.01, 0.025, r === 0 && k === 0 ? '#ffcf4a' : '#eceef3', [-0.186 + k * 0.0338, 0.135 - r * 0.0215, -0.028 + r * 0.0255], [0.7, 0, 0])
    s.box(0.2, 0.06, 0.06, '#3a3e49', [0, 0.03, -0.03])
  }],
}

export function buildModel(kind: string, color: string): Model {
  const b = builders[kind]
  if (!b) throw new Error(`No 3D model called "${kind}"`)
  const shape = new Shape()
  b[4](shape, color)
  return { w: b[0], h: b[1], d: b[2], rows: b[3], geometry: shape.done() }
}
