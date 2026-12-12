import * as THREE from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { BOX, BOX_SHELVES, boxRows, money, productSpot } from '../../../packages/shared/rules.ts'
import type { Layout, Product } from '../../../packages/shared/schema.ts'
import { buildModel, Shape } from './shapes.ts'

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif'

function sign(w: number, h: number, px: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, glow = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = px
  canvas.height = Math.round((px * h) / w)
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'middle'
  draw(ctx, canvas.width, canvas.height)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, color: new THREE.Color(glow, glow, glow) }))
}

/** Shrinks text until it fits. */
function fit(c: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, size: number, weight = 700, style = '') {
  do c.font = `${style} ${weight} ${size}px ${FONT}`
  while (c.measureText(text).width > max && (size -= 2) > 8)
  c.fillText(text, x, y)
}

/** A box with the product's picture on the front. Shows the name until the picture arrives. */
function boxMaterials(p: Product, accent: string): THREE.Material[] {
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = Math.round((384 * BOX.h) / BOX.w)
  const c = canvas.getContext('2d')!
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const band = 72
  const space = canvas.height - band
  const draw = (img?: HTMLImageElement) => {
    c.fillStyle = '#ffffff'
    c.fillRect(0, 0, canvas.width, canvas.height)
    c.fillStyle = '#1d1830'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    if (img) {
      const k = Math.min((canvas.width - 24) / img.naturalWidth, (space - 20) / img.naturalHeight)
      c.drawImage(img, (canvas.width - img.naturalWidth * k) / 2, (space - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k)
    } else {
      const lines: string[] = ['']
      c.font = `700 44px ${FONT}`
      for (const word of p.name.split(' ')) {
        const next = `${lines[lines.length - 1]} ${word}`.trim()
        if (c.measureText(next).width > canvas.width - 40 && lines[lines.length - 1]) lines.push(word)
        else lines[lines.length - 1] = next
      }
      lines.slice(0, 5).forEach((line, i, all) => fit(c, line, canvas.width / 2, space / 2 + (i - (all.length - 1) / 2) * 52, canvas.width - 40, 44))
    }
    c.fillStyle = accent
    c.fillRect(0, space, canvas.width, band)
    c.fillStyle = '#ffffff'
    if (img) {
      let name = p.name
      c.font = `700 30px ${FONT}`
      while (c.measureText(name).width > canvas.width - 24 && name.length > 4) name = `${name.replace(/…$/, '').slice(0, -1).trimEnd()}…`
      c.fillText(name, canvas.width / 2, space + band / 2 + 2)
    } else fit(c, p.brand, canvas.width / 2, space + band / 2 + 2, canvas.width - 30, 30)
    map.needsUpdate = true
  }
  draw()
  if (p.image) {
    const img = new Image()
    img.onload = () => draw(img)
    img.src = `/api/image/${encodeURIComponent(p.id)}?v=${encodeURIComponent(p.image.slice(-60))}`
  }
  const side = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 })
  const front = new THREE.MeshStandardMaterial({ map, roughness: 0.55 })
  return [side, side, side, side, front, side]
}

export function disposeStore(group: THREE.Object3D) {
  group.traverse((o) => {
    if (o instanceof Reflector) o.dispose()
    if (o instanceof THREE.InstancedMesh) o.dispose()
    if (o instanceof THREE.Light) o.dispose()
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) { m.map?.dispose(); m.dispose() }
  })
}

/** The pieces of an aisle whose lights can be turned off when a badge does not open it. */
export type AisleParts = Map<string, {
  light: THREE.PointLight
  stripe: THREE.Mesh
  boards: THREE.Mesh[]
  caps: THREE.Mesh[]
  accent: string
  /** Darkness filling the aisle when it is closed to this elf. */
  shade: THREE.Mesh
  /** The barrier across its mouth. */
  barrier: THREE.Group
}>

const DARK = new THREE.Color('#2a2740')

/**
 * Turns an aisle's lights off when the elf's badge does not open it, and on again
 * when it does. Nothing here decides access: it only shows what the store was told.
 */
export function setAisleOpen(aisles: AisleParts, aisleId: string, open: boolean) {
  const parts = aisles.get(aisleId)
  if (!parts) return
  parts.light.intensity = open ? 38 : 0
  parts.light.color.set(open ? parts.accent : '#6c7a99')
  const stripe = parts.stripe.material as THREE.MeshStandardMaterial
  stripe.color.set(open ? parts.accent : DARK)
  stripe.opacity = open ? 0.4 : 0.3
  const glow = open ? 1 : 0.22
  for (const m of [...parts.boards, ...parts.caps]) (m.material as THREE.MeshBasicMaterial).color.setScalar(glow)
  parts.shade.visible = !open
  parts.barrier.visible = !open
}

export function buildStore(scene: THREE.Object3D, l: Layout, catalog: Product[]) {
  const W = l.width
  const D = l.depth
  const H = l.ceiling
  const s = l.shelf
  const shelfLength = s.bays * s.bayWidth
  const shelfEnd = s.zStart + shelfLength
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 })
  const goods = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.08, side: THREE.DoubleSide })

  // Floor: a mirror under slightly see-through tiles.
  const mirror = new Reflector(new THREE.PlaneGeometry(W, D), { textureWidth: 1024, textureHeight: 640, color: 0xbcbcbc, multisample: 0 })
  mirror.rotation.x = -Math.PI / 2
  mirror.position.y = -0.02
  scene.add(mirror)
  const tile = document.createElement('canvas')
  tile.width = tile.height = 256
  const tc = tile.getContext('2d')!
  tc.fillStyle = '#aaa5b8'
  tc.fillRect(0, 0, 256, 256)
  tc.strokeStyle = '#918ba3'
  tc.lineWidth = 2
  tc.strokeRect(0, 0, 256, 256)
  const tiles = new THREE.CanvasTexture(tile)
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping
  tiles.repeat.set(W / 2, D / 2)
  tiles.anisotropy = 8
  tiles.colorSpace = THREE.SRGBColorSpace
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.5, transparent: true, opacity: 0.76 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  // Walls, ceiling and everything fixed, merged into one mesh.
  const b = new Shape()
  const wall = '#b9b0cf'
  b.box(W, H, 0.3, wall, [0, H / 2, -D / 2 - 0.15]).box(0.3, H, D, wall, [-W / 2 - 0.15, H / 2, 0]).box(0.3, H, D, wall, [W / 2 + 0.15, H / 2, 0])
  b.box(W, 0.7, 0.04, '#2b2350', [0, 0.35, -D / 2 + 0.02]).box(0.04, 0.7, D, '#2b2350', [-W / 2 + 0.02, 0.35, 0]).box(0.04, 0.7, D, '#2b2350', [W / 2 - 0.02, 0.35, 0])
  const glassHalf = 14
  for (const side of [-1, 1]) b.box(W / 2 - glassHalf, H, 0.3, wall, [side * (W / 2 + glassHalf) / 2, H / 2, D / 2 + 0.15])
  b.box(glassHalf * 2, 1.1, 0.3, '#2b2350', [0, H - 0.55, D / 2 + 0.15])
  for (let x = -glassHalf; x <= glassHalf; x += 4) b.box(0.12, H - 1, 0.2, '#2a2638', [x, (H - 1) / 2, D / 2 + 0.1])
  b.box(glassHalf * 2, 0.1, 0.2, '#2a2638', [0, 2.6, D / 2 + 0.1])
  // Ceiling trusses
  for (let z = -13; z <= 13; z += 5.2) b.box(W, 0.16, 0.12, '#3b3657', [0, H - 0.5, z])
  for (const x of [-16, -8, 0, 8, 16]) b.cyl(0.13, 0.13, D, '#4b4568', [x, H - 0.3, 0], [Math.PI / 2, 0, 0])

  const bays = new Map(catalog.map((p) => [`${p.slot.shelf}/${p.slot.bay}`, p.model === 'box' ? 'box' : buildModel(p.model, p.color).rows]))
  const boards: Record<string, number[]> = { floor: [], tall: [0.75], short: [0.55, 1.05, 1.55], box: BOX_SHELVES.slice(1).map((y) => y - 0.02) }
  const aisles: AisleParts = new Map()
  for (const a of l.aisles) {
    const accent = a.accent
    const signBoards: THREE.Mesh[] = []
    const caps: THREE.Mesh[] = []
    for (const side of [-1, 1]) {
      const cx = a.x + side * s.offset
      const back = cx + (side * s.depth) / 2
      const mid = s.zStart + shelfLength / 2
      b.box(0.05, s.height, shelfLength, '#453c68', [back - side * 0.025, s.height / 2, mid])
      b.box(s.depth, 0.1, shelfLength, '#2d2747', [cx, 0.05, mid])
      b.box(s.depth, 0.08, shelfLength, '#2d2747', [cx, s.height - 0.04, mid])
      b.box(0.03, 0.05, shelfLength, accent, [cx - (side * s.depth) / 2 - side * 0.01, s.height - 0.03, mid], [0, 0, 0], 2.6)
      b.box(0.03, 0.03, shelfLength, accent, [cx - (side * s.depth) / 2 - side * 0.01, 0.05, mid], [0, 0, 0], 1.6)
      for (let i = 0; i <= s.bays; i++) b.box(s.depth, s.height, 0.05, '#393158', [cx, s.height / 2, s.zStart + i * s.bayWidth])
      for (let i = 0; i < s.bays; i++) {
        const key = `${a.number}${side < 0 ? 'A' : 'B'}/${i + 1}`
        const heights: number[] = boards[bays.get(key) ?? 'short']
        for (const y of heights) b.box(s.depth - 0.06, 0.03, s.bayWidth - 0.05, '#d9d5e4', [cx, y, s.zStart + (i + 0.5) * s.bayWidth])
      }
      // End cap
      b.box(s.depth, s.height + 0.5, 0.1, accent, [cx, (s.height + 0.5) / 2, shelfEnd + 0.08])
      b.box(s.depth - 0.16, 0.04, 0.02, '#ffffff', [cx, 0.5, shelfEnd + 0.14], [0, 0, 0], 2)
      const cap = sign(s.depth - 0.16, 1.7, 256, (c, w, h) => {
        c.fillStyle = '#ffffff'
        c.textAlign = 'center'
        fit(c, String(a.number), w / 2, h * 0.36, w, 230, 800, 'italic')
        a.name.split(' ').slice(0, 5).forEach((word, i) => fit(c, word, w / 2, h * 0.66 + i * 40, w * 0.95, 38))
      })
      cap.position.set(cx, 1.75, shelfEnd + 0.14)
      scene.add(cap)
      caps.push(cap)
    }
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.5, shelfLength + 1), new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6, transparent: true, opacity: 0.4 }))
    stripe.rotation.x = -Math.PI / 2
    stripe.position.set(a.x, 0.006, s.zStart + shelfLength / 2)
    stripe.receiveShadow = true
    scene.add(stripe)

    for (const [z, turn] of [[shelfEnd + 0.1, 0], [shelfEnd + 0.04, Math.PI]] as const) {
      const board = sign(4.6, 1.05, 1024, (c, w, h) => {
        c.fillStyle = '#181230'
        c.fillRect(0, 0, w, h)
        c.fillStyle = accent
        c.fillRect(0, 0, h, h)
        c.fillStyle = '#ffffff'
        c.textAlign = 'center'
        fit(c, String(a.number), h / 2, h * 0.54, h, 180, 800, 'italic')
        c.textAlign = 'left'
        fit(c, a.name, h + 40, h * 0.54, w - h - 80, 112)
      }, 1.1)
      board.position.set(a.x, 4.15, z)
      board.rotation.y = turn
      scene.add(board)
      signBoards.push(board)
    }
    for (const x of [-1.9, 1.9]) b.box(0.02, 1.3, 0.02, '#8b86a5', [a.x + x, 5.3, shelfEnd + 0.07])
    const light = new THREE.PointLight(accent, 38, 13, 1.7)
    light.position.set(a.x, 4.6, s.zStart + shelfLength * 0.45)
    scene.add(light)
    // Darkness that fills the aisle when the badge does not open it.
    const shade = new THREE.Mesh(
      new THREE.BoxGeometry(s.offset * 2 + s.depth, 3.4, shelfLength + 0.8),
      new THREE.MeshBasicMaterial({ color: '#05030f', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
    )
    shade.position.set(a.x, 1.7, s.zStart + shelfLength / 2)
    shade.renderOrder = 2
    shade.visible = false
    scene.add(shade)

    // A barrier across the mouth of the aisle, so the closure reads from a distance.
    const barrier = new THREE.Group()
    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(s.offset * 2, 0.12, 0.06),
      new THREE.MeshStandardMaterial({ color: '#d8343f', emissive: '#541016', roughness: 0.5 }),
    )
    tape.position.set(a.x, 1.02, shelfEnd + 0.5)
    barrier.add(tape)
    for (const dx of [-s.offset, s.offset]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.06, 1.05, 10),
        new THREE.MeshStandardMaterial({ color: '#1d1930', roughness: 0.6 }),
      )
      post.position.set(a.x + dx, 0.52, shelfEnd + 0.5)
      barrier.add(post)
    }
    const closed = sign(2.6, 0.72, 512, (c, w, h) => {
      c.fillStyle = '#d8343f'
      c.fillRect(0, 0, w, h)
      c.fillStyle = '#ffffff'
      c.textAlign = 'center'
      fit(c, 'NO BADGE', w / 2, h * 0.64, w * 0.9, 76, 800)
    }, 1.2)
    closed.position.set(a.x, 1.75, shelfEnd + 0.52)
    barrier.add(closed)
    barrier.visible = false
    scene.add(barrier)

    aisles.set(a.id, { light, stripe, boards: signBoards, accent, caps, shade, barrier })
  }

  // Registers
  l.registers.forEach((r, i) => {
    b.soft(r.w, 0.95, r.d, 0.04, '#2f2854', [r.x, 0.475, r.z]).box(r.w * 0.55, 0.02, r.d * 0.62, '#17151f', [r.x, 0.96, r.z - 0.45])
    b.box(0.06, 0.5, 0.06, '#8b86a5', [r.x, 1.15, r.z + 1]).screen(0.5, 0.32, '#22d3ee', '#4f46e5', [r.x, 1.45, r.z + 0.97], [-0.15, Math.PI, 0], 1.3).box(0.54, 0.36, 0.03, '#1d1a2a', [r.x, 1.45, r.z + 1], [0.15, 0, 0])
    b.box(0.04, 2.5, 0.04, '#8b86a5', [r.x, 1.25, r.z + 1.4]).box(r.w + 0.02, 0.05, r.d + 0.02, '#ffcf4a', [r.x, 0.12, r.z], [0, 0, 0], 1.6)
    for (const turn of [0, Math.PI]) {
      const light = sign(0.55, 0.55, 128, (c, w) => {
        c.fillStyle = '#ffcf4a'
        c.beginPath(); c.arc(w / 2, w / 2, w / 2 - 2, 0, 7); c.fill()
        c.fillStyle = '#221a00'; c.textAlign = 'center'
        fit(c, String(i + 1), w / 2, w * 0.54, w, 80, 800)
      })
      light.position.set(r.x, 2.6, r.z + 1.4 + (turn ? -0.03 : 0.03))
      light.rotation.y = turn
      scene.add(light)
    }
  })

  // Featured display
  const f = l.featured
  b.cyl(f.r, f.r, 0.25, '#2f2854', [f.x, 0.125, f.z]).cyl(f.r * 0.7, f.r * 0.7, 0.35, '#3d3470', [f.x, 0.42, f.z]).cyl(f.r * 0.71, f.r * 0.71, 0.03, '#ff4d8d', [f.x, 0.6, f.z], [0, 0, 0], 2.5)
  b.cyl(f.r * 1.01, f.r * 1.01, 0.03, '#ff4d8d', [f.x, 0.24, f.z], [0, 0, 0], 2.5)

  const fixed = new THREE.Mesh(b.done(), solid)
  fixed.castShadow = fixed.receiveShadow = true
  scene.add(fixed)

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: '#5d5680', roughness: 1 }))
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.y = H
  scene.add(ceiling)
  const panels = new Shape()
  for (const x of [-16, -8, 0, 8, 16]) for (const z of [-9.5, -4.5, 0.5, 6, 11]) panels.box(1.3, 0.05, 2.6, '#fff4e2', [x + (x < 0 ? 1.8 : -1.8) * (x ? 1 : 0), H - 0.65, z], [0, 0, 0], 1.25)
  scene.add(new THREE.Mesh(panels.done(), new THREE.MeshBasicMaterial({ vertexColors: true })))

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(glassHalf * 2, H - 1), new THREE.MeshStandardMaterial({ color: '#ffd9c8', transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0.2, side: THREE.DoubleSide }))
  glass.position.set(0, (H - 1) / 2, D / 2 + 0.1)
  scene.add(glass)

  const neon = (text: string, w: number, color: string, x: number, y: number, z: number, turn: number) => {
    const m = sign(w, w / 5, 1400, (c, cw, ch) => {
      c.textAlign = 'center'
      c.shadowColor = color
      c.shadowBlur = 36
      c.fillStyle = color
      fit(c, text, cw / 2, ch / 2, cw * 0.88, 230, 800, 'italic')
      c.shadowBlur = 0
    }, 1.7)
    m.position.set(x, y, z)
    m.rotation.y = turn
    scene.add(m)
  }
  neon('VOLTMART', 11, '#ff3d8b', 0, 4.2, -D / 2 + 0.05, 0)
  neon('Thanks for stopping by', 8, '#ff8a2a', 0, H - 0.55, D / 2 - 0.02, Math.PI)
  neon('Registers', 4.6, '#eab308', -W / 2 + 0.05, 3.5, 9.5, Math.PI / 2)
  neon('Featured', 4.6, '#ff3d8b', W / 2 - 0.05, 3.5, 9, -Math.PI / 2)

  // Products
  const spots = new Map<string, THREE.Vector3>()
  const dummy = new THREE.Object3D()
  const boxGeometry = new THREE.BoxGeometry(BOX.w, BOX.h, BOX.d).translate(0, BOX.h / 2, 0)
  const accentOf = (p: Product) => l.aisles.find((a) => a.id === p.aisleId)!.accent
  const boxes = new Map<string, THREE.Material[]>()
  for (const p of catalog) {
    const spot = productSpot(l, p)
    const turn = (-spot.side * Math.PI) / 2
    if (p.model === 'box') {
      const materials = boxMaterials(p, accentOf(p))
      boxes.set(p.id, materials)
      const rows = boxRows(p.slot.level, p.slot.of)
      if (p.stock) {
        const mesh = new THREE.InstancedMesh(boxGeometry, materials, rows.length * 4)
        mesh.castShadow = mesh.receiveShadow = true
        rows.forEach((y, r) => {
          for (let k = 0; k < 4; k++) {
            dummy.position.set(spot.x + spot.side * (BOX.d / 2 + 0.06), y, spot.z + (k - 1.5) * 0.565)
            dummy.rotation.set(0, turn, 0)
            dummy.updateMatrix()
            mesh.setMatrixAt(r * 4 + k, dummy.matrix)
          }
        })
        mesh.computeBoundingSphere()
        scene.add(mesh)
      }
      rows.forEach((y) => {
        const strip = sign(2.3, 0.15, 1024, (c, w, h) => {
          c.fillStyle = p.stock ? '#fffdf6' : '#4b4660'
          c.fillRect(0, 0, w, h)
          c.fillStyle = p.stock ? '#1d1830' : '#e5e1f2'
          c.textAlign = 'right'
          const price = p.stock ? money(p.priceCents, p.currency) : 'Out of stock'
          fit(c, price, w - 20, h * 0.54, 330, 54, 800)
          const room = w - c.measureText(price).width - 70
          c.textAlign = 'left'
          fit(c, p.name, 20, h * 0.54, room, 42)
        })
        strip.position.set(spot.x - spot.side * 0.015, y - 0.055, spot.z)
        strip.rotation.y = turn
        scene.add(strip)
      })
      if (p.slot.level === 1) {
        const header = sign(2.1, 0.3, 768, (c, w, h) => {
          c.fillStyle = accentOf(p)
          c.fillRect(0, 0, w, h)
          c.fillStyle = '#ffffff'
          c.textAlign = 'center'
          fit(c, p.subcategory, w / 2, h * 0.54, w - 40, 64, 800)
        })
        header.position.set(spot.x - spot.side * 0.025, 2.37, spot.z)
        header.rotation.y = turn
        scene.add(header)
      }
      spots.set(p.id, new THREE.Vector3(spot.x, spot.y, spot.z))
      continue
    }
    const model = buildModel(p.model, p.color)
    const rows = model.rows === 'floor' ? [0.1] : model.rows === 'tall' ? [0.77] : [0.1, 0.565, 1.065, 1.565].filter((y) => y + model.h < 2.12)
    const across = Math.max(1, Math.floor((s.bayWidth - 0.12) / model.w))
    const deep = model.rows === 'short' ? Math.max(1, Math.min(2, Math.floor(1 / model.d))) : 1
    const count = Math.min(p.stock, rows.length * across * deep)
    if (count) {
      const mesh = new THREE.InstancedMesh(model.geometry, goods, count)
      mesh.castShadow = mesh.receiveShadow = true
      // Fill the easiest shelves to see first.
      const order = [...rows].sort((a, c) => Math.abs(a - 1.06) - Math.abs(c - 1.06))
      let i = 0
      for (let d = 0; d < deep; d++) for (const y of order) for (let k = 0; k < across && i < count; k++) {
        const inset = model.d / 2 + 0.08 + d * model.d
        const perRow = count <= across ? count : across
        dummy.position.set(spot.x + spot.side * inset, y, spot.z + (k - (perRow - 1) / 2) * ((s.bayWidth - 0.15) / across))
        dummy.rotation.set(0, turn, 0)
        dummy.updateMatrix()
        mesh.setMatrixAt(i++, dummy.matrix)
      }
      mesh.computeBoundingSphere()
      scene.add(mesh)
    }
    const tag = sign(2.1, 0.34, 768, (c, w, h) => {
      c.fillStyle = p.stock ? '#fffdf6' : '#4b4660'
      c.fillRect(0, 0, w, h)
      c.fillStyle = p.stock ? '#1d1830' : '#e5e1f2'
      c.textAlign = 'left'
      fit(c, p.name, 20, h * 0.34, w - 250, 42)
      c.font = `500 28px ${FONT}`
      c.fillText(p.stock === 0 ? 'Out of stock' : p.stock === 1 ? 'Last one' : p.rating === null ? '' : `${p.rating} out of 5`, 20, h * 0.75)
      c.textAlign = 'right'
      fit(c, money(p.priceCents, p.currency), w - 20, h * 0.54, 205, 62, 800)
    })
    tag.position.set(spot.x - spot.side * 0.025, 2.32, spot.z)
    tag.rotation.y = turn
    scene.add(tag)
    spots.set(p.id, new THREE.Vector3(spot.x, 1.1, spot.z))
  }

  // One product from each aisle turns slowly on the featured display.
  const featured = new THREE.Group()
  const stars = ['console', 'coffee', 'laptop', 'lamp'].map((kind, i) => {
    const local = catalog.filter((q) => q.aisleId === l.aisles[i]?.id && q.stock)
    return catalog.find((q) => q.model === kind) ?? local.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0]
  })
  stars.forEach((p, i) => {
    if (!p) return
    const m = p.model === 'box' ? new THREE.Mesh(boxGeometry, boxes.get(p.id)!) : new THREE.Mesh(buildModel(p.model, p.color).geometry, goods)
    const a = (i / 4) * Math.PI * 2
    m.position.set(Math.sin(a) * 0.75, 0, Math.cos(a) * 0.75)
    m.rotation.y = a
    m.scale.setScalar(1.7)
    m.castShadow = true
    featured.add(m)
  })
  featured.position.set(f.x, 0.62, f.z)
  scene.add(featured)

  buildOutside(scene, D / 2)

  // Light
  scene.add(new THREE.HemisphereLight('#fff3e6', '#6a5c92', 0.6))
  const key = new THREE.DirectionalLight('#fff0dc', 1.25)
  key.position.set(7, 20, 12)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -22, right: 22, top: 20, bottom: -20, near: 1, far: 50 })
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.03
  key.shadow.autoUpdate = true
  scene.add(key)
  const sun = new THREE.PointLight('#ff6a3d', 22, 24, 1.5)
  sun.position.set(0, 3.2, D / 2 - 1)
  scene.add(sun)

  /** A single copy of a product, for the inspect panel. */
  const sample = (p: Product) =>
    p.model === 'box' ? new THREE.Mesh(boxGeometry.clone().center(), boxes.get(p.id)!) : new THREE.Mesh(buildModel(p.model, p.color).geometry.center(), goods)
  return { spots, featured, sample, aisles }
}

function buildOutside(scene: THREE.Object3D, front: number) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 v;
      void main(){
        float h = clamp(v.y * 1.9, 0.0, 1.0);
        vec3 c = mix(vec3(1.0,.42,.16), vec3(.95,.16,.38), smoothstep(0.0,.28,h));
        c = mix(c, vec3(.22,.09,.42), smoothstep(.2,.8,h));
        float d = distance(normalize(v), normalize(vec3(-.22,.1,1.0)));
        c += vec3(1.0,.75,.35) * (smoothstep(.1,.09,d) * 1.3 + exp(-d * 5.0) * .55);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }))
  scene.add(sky)
  const out = new Shape()
  out.box(150, 0.1, 110, '#3a3048', [0, -0.12, front + 55.4])
  for (let i = -8; i <= 8; i++) out.box(0.12, 0.02, 5, '#f3d9c8', [i * 3, -0.05, front + 12])
  const colors = ['#d9466f', '#2e6f9e', '#e8e2da', '#e7a13a', '#3a3450']
  ;[-7, -4, -1, 3, 5].forEach((i, k) => {
    const x = i * 3 + 1.5
    const c = colors[k]!
    out.soft(1.85, 0.6, 4.3, 0.2, c, [x, 0.55, front + 12]).soft(1.6, 0.55, 2.2, 0.22, '#1b1826', [x, 1.02, front + 12.2])
    for (const [wx, wz] of [[-0.85, -1.4], [0.85, -1.4], [-0.85, 1.4], [0.85, 1.4]] as const) out.cyl(0.33, 0.33, 0.22, '#121016', [x + wx, 0.3, front + 12 + wz], [0, 0, Math.PI / 2])
    out.box(0.35, 0.1, 0.03, '#ff3b3b', [x - 0.6, 0.62, front + 9.86], [0, 0, 0], 2).box(0.35, 0.1, 0.03, '#ff3b3b', [x + 0.6, 0.62, front + 9.86], [0, 0, 0], 2)
  })
  // Palms
  for (const [x, z, h] of [[-13, 7, 8], [-5, 19, 10], [6, 20, 9], [14, 8, 8.5], [-20, 20, 11], [21, 21, 10]] as const) {
    out.cyl(0.13, 0.24, h, '#4a2f3c', [x, h / 2, front + z])
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2
      const leaf = new THREE.ConeGeometry(0.34, 3, 4).scale(1, 1, 0.16).rotateX(Math.PI / 2).translate(0, 0, 1.4).rotateX(0.42).rotateY(a)
      out.put(leaf, '#2f3f45', [x, h, front + z])
    }
  }
  // Skyline
  let seed = 11
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let x = -66; x <= 66; x += 7) {
    const h = 6 + rand() * 20
    const z = front + 75 + rand() * 18
    out.box(5.5, h, 5, '#3b2350', [x, h / 2, z])
    for (let y = 2; y < h - 1; y += 1.7) for (let k = -2; k <= 2; k++) if (rand() > 0.55) out.box(0.5, 0.6, 0.1, '#ffcf8a', [x + k, y, z - 2.55], [0, 0, 0], 1.6)
  }
  scene.add(new THREE.Mesh(out.done(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })))
  const dusk = new THREE.DirectionalLight('#ff8a5c', 0.5)
  dusk.position.set(-10, 8, 60)
  scene.add(dusk)
}
