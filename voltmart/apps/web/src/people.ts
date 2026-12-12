import * as THREE from 'three'
import { Shape } from './shapes.ts'

export type Look = { skin: string; hair: string; top: string; legs: string; shoes: string; pack?: string; badge?: string; longHair?: boolean }

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })

function limb(parent: THREE.Object3D, at: [number, number, number], shape: Shape) {
  const joint = new THREE.Group()
  joint.position.set(...at)
  const mesh = new THREE.Mesh(shape.done(), material)
  mesh.castShadow = true
  joint.add(mesh)
  parent.add(joint)
  return joint
}
const capsule = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 5, 14)

/** A jointed person, 1.78 m tall, facing +z. */
export class Person {
  root = new THREE.Group()
  private body = new THREE.Group()
  private legs: THREE.Group[] = []
  private knees: THREE.Group[] = []
  private arms: THREE.Group[] = []
  private elbows: THREE.Group[] = []
  private torso: THREE.Group
  private head: THREE.Group
  private foot = false
  private phase = Math.random() * 6
  private speed = 0
  private reachLeft = 0
  onStep: ((fast: boolean) => void) | null = null

  constructor(look: Look) {
    this.root.add(this.body)
    const torso = new Shape()
      .put(capsule(0.15, 0.1).scale(1.12, 0.8, 0.82), look.legs, [0, 0, 0])
      .put(capsule(0.165, 0.28).scale(1.12, 1, 0.78), look.top, [0, 0.29, 0])
      .put(capsule(0.085, 0.28), look.top, [0, 0.49, 0], [0, 0, Math.PI / 2])
      .cyl(0.055, 0.065, 0.12, look.skin, [0, 0.6, 0])
    if (look.pack) torso.soft(0.3, 0.4, 0.15, 0.055, look.pack, [0, 0.32, -0.19]).soft(0.22, 0.17, 0.05, 0.022, look.pack, [0, 0.22, -0.275])
      .box(0.22, 0.012, 0.008, '#ffcf4a', [0, 0.315, -0.268]).box(0.035, 0.3, 0.012, look.pack, [-0.1, 0.37, 0.135]).box(0.035, 0.3, 0.012, look.pack, [0.1, 0.37, 0.135])
    if (look.badge) torso.box(0.08, 0.05, 0.01, look.badge, [0.08, 0.42, 0.135])
    this.torso = limb(this.body, [0, 0.94, 0], torso)

    const head = new Shape()
      .put(new THREE.SphereGeometry(0.105, 20, 16).scale(0.92, 1.18, 1), look.skin, [0, 0.12, 0.01])
      .put(new THREE.SphereGeometry(0.116, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.95, 1.15, 1.03), look.hair, [0, 0.135, -0.012], [-0.35, 0, 0])
      .ball(0.013, '#16161c', [-0.036, 0.13, 0.102]).ball(0.013, '#16161c', [0.036, 0.13, 0.102]).ball(0.016, look.skin, [0, 0.1, 0.115])
      .ball(0.022, look.skin, [-0.098, 0.115, 0]).ball(0.022, look.skin, [0.098, 0.115, 0])
    if (look.longHair) head.put(capsule(0.07, 0.12).scale(1.2, 1, 0.6), look.hair, [0, 0.04, -0.08])
    this.head = limb(this.torso, [0, 0.62, 0], head)

    for (const s of [-1, 1]) {
      const leg = limb(this.body, [s * 0.09, 0.9, 0], new Shape().put(capsule(0.08, 0.3), look.legs, [0, -0.2, 0]))
      const knee = limb(leg, [0, -0.42, 0], new Shape().put(capsule(0.062, 0.3), look.legs, [0, -0.2, 0])
        .soft(0.105, 0.09, 0.27, 0.04, look.shoes, [0, -0.425, 0.045]).box(0.1, 0.022, 0.26, '#f5f5f5', [0, -0.465, 0.045]))
      const arm = limb(this.torso, [s * 0.225, 0.49, 0], new Shape().put(capsule(0.056, 0.2), look.top, [0, -0.13, 0]))
      const elbow = limb(arm, [0, -0.28, 0], new Shape().put(capsule(0.046, 0.17), look.top, [0, -0.1, 0]).ball(0.048, look.skin, [0, -0.25, 0]))
      arm.rotation.z = s * 0.1
      this.legs.push(leg); this.knees.push(knee); this.arms.push(arm); this.elbows.push(elbow)
    }
  }

  reach() { this.reachLeft = 0.8 }

  animate(dt: number, speed: number) {
    this.speed += (speed - this.speed) * (1 - Math.exp(-dt * 10))
    const v = this.speed
    const move = Math.min(v / 1.2, 1)
    const run = Math.min(Math.max((v - 1.6) / 1.9, 0), 1)
    this.phase += dt * (move > 0.05 ? 3.2 + v * 2.3 : 1.4)
    const sin = Math.sin(this.phase)
    const foot = sin > 0
    if (foot !== this.foot && move > 0.3) this.onStep?.(run > 0.4)
    this.foot = foot
    const breathe = Math.sin(this.phase) * 0.012 * (1 - move)
    this.body.position.y = Math.abs(Math.cos(this.phase)) * (0.025 + run * 0.045) * move - 0.015 * move
    this.torso.rotation.x = 0.03 + run * 0.16 + breathe
    this.torso.rotation.y = sin * 0.09 * move
    this.head.rotation.y = -sin * 0.07 * move
    this.head.rotation.x = -run * 0.12
    this.reachLeft = Math.max(0, this.reachLeft - dt)
    const reach = Math.sin((this.reachLeft / 0.8) * Math.PI)
    for (const i of [0, 1]) {
      const s = i ? -sin : sin
      const c = Math.cos(this.phase) * (i ? -1 : 1)
      this.legs[i]!.rotation.x = -s * (0.48 + run * 0.35) * move
      this.knees[i]!.rotation.x = Math.max(0, c * -1) * (0.75 + run * 0.8) * move + 0.06 * move
      this.arms[i]!.rotation.x = s * (0.4 + run * 0.5) * move
      this.elbows[i]!.rotation.x = -0.15 - (0.2 + run * 1.1) * move
    }
    this.arms[0]!.rotation.x += (-1.5 - this.arms[0]!.rotation.x) * reach
  }
}
