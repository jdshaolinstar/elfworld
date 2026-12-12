import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { obstacles, productSpot, REACH, type Box } from '../../../packages/shared/rules.ts'
import { isOpen } from '../../../packages/shared/checkout.ts'
import type { ClientMessage, Layout, Pose, Product, ServerMessage } from '../../../packages/shared/schema.ts'
import { $, Hud } from './hud.ts'
import { Person } from './people.ts'
import { Sound } from './sound.ts'
import { buildStore, disposeStore, setAisleOpen } from './store.ts'

const canvas = $<HTMLCanvasElement>('world')
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' })
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 0.95
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
const scene = new THREE.Scene()
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = 0.35
const camera = new THREE.PerspectiveCamera(62, 1, 0.08, 400)
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
const composer = new EffectComposer(renderer, target)
composer.addPass(new RenderPass(scene, camera))
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.45, 1.05))
composer.addPass(new OutputPass())

let quality = Math.min(devicePixelRatio, 1.5)
function resize() {
  renderer.setPixelRatio(quality)
  renderer.setSize(innerWidth, innerHeight, false)
  composer.setPixelRatio(quality)
  composer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
addEventListener('resize', resize)
resize()

// --- Connection ---
let returning = new URLSearchParams(location.search).get('checkout')
if (returning) history.replaceState(null, '', location.pathname)
let socket: WebSocket
const send = (m: ClientMessage) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)) }

type Moving = { person: Person; from: Pose; to: Pose; now: Pose }
let layout: Layout | null = null
let products: Product[] = []
let boxes: Box[] = []
let hud: Hud
let store: ReturnType<typeof buildStore>
let room: THREE.Group | null = null
let stockKey = ''
let me: Moving
let others: Moving[] = []
let path: { x: number; z: number }[] = []
let stateAt = 0
let yaw = 0
let pitch = 0.16
/** The camera stays behind the shopper from the start of a walk until the person looks around. */
let follow = false
let wasWalking = false

const turnTo = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t

function connect() {
  socket = new WebSocket(`ws://${location.host}/ws`)
  socket.onmessage = (event) => receive(JSON.parse(event.data) as ServerMessage)
  socket.onclose = () => {
    $('loading').textContent = 'Reconnecting to the store'
    $('loading').classList.remove('done')
    setTimeout(connect, 1000)
  }
}

function receive(m: ServerMessage) {
  if (m.t === 'init') {
    if (!layout) open(m)
    const key = JSON.stringify([m.layout, m.catalog])
    if (key !== stockKey) {
      stockKey = key
      restock(m.layout, m.catalog)
    }
    lastInput = ''
    $('loading').classList.add('done')
  } else if (m.t === 'access') {
    access = m
    applyAccess()
    hud.setAccess(m)
  } else if (m.t === 'scams') hud.setScams(m.reports)
  else if (m.t === 'gifts') hud.setGifts(m.gifts)
  else if (m.t === 'cart') hud.setCart(m.cart)
  else if (m.t === 'agent') hud.setAgent(m)
  else if (m.t === 'goal') hud.setGoal(m)
  else if (m.t === 'checkout') {
    // Coming back from the approval page counts as news, so the receipt or the refusal is shown.
    if (returning && m.checkout?.id === returning && !isOpen(m.checkout.status)) {
      m.fresh = true
      returning = null
    }
    hud.setCheckout(m.checkout, m.approvalUrl, m.fresh)
    if (m.fresh && m.checkout?.status === 'paid') sound.register()
  }
  else if (m.t === 'notice') {
    if (m.code === 'ADDED') {
      me.person.reach()
      $<HTMLDialogElement>('inspect').close()
    }
    hud.toast(m.message, m.kind === 'error')
  } else if (m.t === 'state') {
    for (const [who, pose] of [[me, m.player], ...others.map((o, i) => [o, m.npcs[i]!])] as [Moving, Pose][]) {
      const jumped = Math.hypot(pose[0] - who.now[0], pose[1] - who.now[1]) > 2
      who.from = jumped ? pose : [...who.now]
      who.to = pose
    }
    path = m.path
    stateAt = performance.now()
  }
}

/** The last word from the store on which aisles the elf may enter. */
let access: Extract<ServerMessage, { t: 'access' }> | null = null

/** Lights follow the badge. A rebuilt store re-applies whatever we were last told. */
function applyAccess() {
  if (!store || !layout) return
  for (const a of layout.aisles) {
    // A badge may name an aisle by id or by number, so it survives a restock.
    const open = !access || access.unrestricted || access.allowed.includes(a.id) || access.allowed.includes(String(a.number))
    setAisleOpen(store.aisles, a.id, open)
  }
}

function restock(next: Layout, catalog: Product[]) {
  // Selling something changes only the stock, so leave the camera where it is.
  const sameStore = products.length === catalog.length && products.every((p, i) => p.id === catalog[i]!.id)
  layout = next
  products = catalog
  boxes = obstacles(next)
  if (room) { scene.remove(room); disposeStore(room) }
  room = new THREE.Group()
  scene.add(room)
  store = buildStore(room, next, catalog)
  applyAccess()
  hud.setStore(next, catalog)
  if (!sameStore) yaw = 0
}

function open(m: Extract<ServerMessage, { t: 'init' }>) {
  layout = m.layout
  hud = new Hud(layout, send)
  hud.atRegister = () => Math.hypot(me.now[0] - layout!.registerStand.x, me.now[1] - layout!.registerStand.z) < 2.4
  const add = (person: Person): Moving => {
    scene.add(person.root)
    const start: Pose = [layout!.spawn.x, layout!.spawn.z, Math.PI, 0]
    return { person, from: start, to: start, now: start }
  }
  me = add(new Person({ skin: '#b97a56', hair: '#1d1512', top: '#f0627e', legs: '#27304a', shoes: '#f4efe6', pack: '#2b2350' }))
  me.person.onStep = (fast) => sound.step(fast)
  const skins = ['#8d5a3b', '#e3b08c', '#5d3a28', '#c98f67', '#f0c8a8', '#a86f4b', '#d9a27c']
  const tops = ['#e9b949', '#4f8f8b', '#d8d3e4', '#7b5ea7', '#c2543d']
  const pants = ['#3b4252', '#2f2a26', '#50627d', '#6b5b4b', '#23283a']
  const hairs = ['#16110f', '#5a3420', '#0f0d10', '#a0552d', '#d7b26b', '#2b1d17', '#6e6a70']
  others = m.npcs.map((n, i) => add(new Person({
    skin: skins[i % 7]!, hair: hairs[i % 7]!, longHair: i % 2 === 0, shoes: '#2a2530',
    top: n.staff ? '#4a36b8' : tops[i % 5]!, legs: n.staff ? '#1c1a28' : pants[i % 5]!, badge: n.staff ? '#ffcf4a' : undefined,
  })))
  Object.assign(window, { volt: { renderer, scene, get fps() { return fps }, get quality() { return quality }, get me() { return me.now }, look(y: number, p: number) { yaw = y; pitch = p } } })
}

// --- Options ---
const sound = new Sound()
function toggleSound() {
  const on = sound.toggle()
  $('sound').setAttribute('aria-pressed', String(on))
  $('sound').firstChild!.textContent = on ? 'Sound on ' : 'Sound off '
}
$('sound').onclick = () => { toggleSound(); canvas.focus() }
let calm = (localStorage.getItem('voltmart-calm') ?? String(matchMedia('(prefers-reduced-motion: reduce)').matches)) === 'true'
const showCalm = () => { $('motion').setAttribute('aria-pressed', String(calm)); document.documentElement.classList.toggle('calm', calm) }
$('motion').onclick = () => { calm = !calm; localStorage.setItem('voltmart-calm', String(calm)); showCalm(); canvas.focus() }
showCalm()

// --- Controls ---
const keys = new Set<string>()
let lastInput = ''
let aimed: Product | null = null

addEventListener('keydown', (e) => {
  if (!layout || hud.open || e.metaKey || e.ctrlKey || e.altKey) return
  const onButton = document.activeElement instanceof HTMLButtonElement
  keys.add(e.code)
  if (e.code === 'Tab' && !e.shiftKey && (document.activeElement === canvas || document.activeElement === document.body)) {
    e.preventDefault()
    if (!e.repeat) hud.switchMode()
    return
  }
  if (e.repeat) return
  if (hud.mode === 'agent' && /^(Key[WASD]|Arrow)/.test(e.code)) hud.toast('The agent is in control. Press Tab to take over.')
  if (e.code === 'KeyE' && aimed) { e.preventDefault(); hud.inspect(aimed); keys.clear() }
  else if (e.code === 'KeyM') toggleSound()
  else if (e.code === 'KeyC') { e.preventDefault(); hud.openCart(); keys.clear() }
  else if (/^Digit[1-5]$/.test(e.code) && !onButton) send({ t: 'walkTo', target: layout.aisles[Number(e.code[5]) - 1]?.id ?? 'register' })
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('blur', () => keys.clear())

let drag: { x: number; y: number; moved: number } | null = null
const look = (dx: number, dy: number) => {
  if (dx || dy) follow = false
  yaw -= dx * 0.0032
  pitch = Math.min(1.05, Math.max(-0.35, pitch + dy * 0.0026))
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.focus()
  if (document.pointerLockElement) return
  drag = { x: e.clientX, y: e.clientY, moved: 0 }
  canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', (e) => {
  if (document.pointerLockElement === canvas) return look(e.movementX, e.movementY)
  if (!drag) return
  look((e.clientX - drag.x) * 1.4, (e.clientY - drag.y) * 1.4)
  drag = { x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) }
})
canvas.addEventListener('pointerup', () => {
  // A plain click captures the mouse. Where that is not allowed, dragging still works.
  if (drag && drag.moved < 4) Promise.resolve(canvas.requestPointerLock()).catch(() => {})
  drag = null
})
canvas.addEventListener('pointercancel', () => { drag = null })

function sendInput() {
  const on = (...codes: string[]) => (!hud.open && codes.some((c) => keys.has(c)) ? 1 : 0)
  const ahead = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown')
  const right = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft')
  const len = Math.hypot(ahead, right) || 1
  const x = +((-Math.sin(yaw) * ahead + Math.cos(yaw) * right) / len).toFixed(2)
  const z = +((-Math.cos(yaw) * ahead - Math.sin(yaw) * right) / len).toFixed(2)
  const msg = { t: 'input' as const, x: x || 0, z: z || 0, jog: !!on('ShiftLeft', 'ShiftRight') }
  const text = msg.x || msg.z ? JSON.stringify(msg) : 'still'
  if (text !== 'still') follow = false
  if (text === lastInput) return
  const first = lastInput === ''
  lastInput = text
  if (!(first && text === 'still')) send(msg)
}

// --- Picking the product in front of the shopper ---
const glow = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshBasicMaterial({ color: '#ffcf4a', transparent: true, opacity: 0.13, depthWrite: false }),
)
const outline = new THREE.LineSegments(new THREE.EdgesGeometry(glow.geometry), new THREE.LineBasicMaterial({ color: new THREE.Color('#ffcf4a').multiplyScalar(1.6) }))
glow.add(outline)
glow.visible = false
scene.add(glow)

/** With several products stacked in a bay, looking up or down chooses the shelf. */
function wantedLevel(of: number) {
  if (of === 2) return pitch > 0.12 ? 1 : 2
  return pitch > 0.3 ? 1 : pitch > 0.02 ? 2 : 3
}

function pick() {
  const [px, pz, heading] = me.now
  let best: Product | null = null
  let bestScore = Infinity
  // While the agent shops, highlight the product it is dealing with.
  const choices = hud.mode === 'agent' && hud.focus ? products.filter((p) => p.id === hud.focus) : products
  for (const p of choices) {
    if (choices === products && p.model === 'box' && p.slot.of > 1 && p.slot.level !== wantedLevel(p.slot.of)) continue
    const spot = productSpot(layout!, p)
    const dx = spot.x - px
    const dz = spot.z - pz
    const d = Math.hypot(dx, dz)
    if (d > REACH - 0.05) continue
    const bodyDot = (Math.sin(heading) * dx + Math.cos(heading) * dz) / d
    const lookDot = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d
    const score = d - bodyDot * 0.9 - lookDot * 0.9
    if (score < bestScore) { best = p; bestScore = score }
  }
  aimed = best
  hud.prompt(best)
  glow.visible = !!best
  if (best) {
    const spot = productSpot(layout!, best)
    const boxed = best.model === 'box'
    glow.position.set(spot.x + spot.side * 0.03, boxed ? spot.y : 1.12, spot.z)
    glow.scale.set(0.12, boxed ? 0.64 : 2, layout!.shelf.bayWidth - 0.08)
  }
}

// --- Camera ---
const eye = new THREE.Vector3()
const focus = new THREE.Vector3()
let reachNow = 3
function placeCamera(dt: number) {
  const shoulder = 0.5
  focus.set(me.now[0] + Math.cos(yaw) * shoulder, 1.55, me.now[1] - Math.sin(yaw) * shoulder)
  const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  const blocked = (p: THREE.Vector3) => {
    const r = 0.22
    if (Math.abs(p.x) > layout!.width / 2 - r || Math.abs(p.z) > layout!.depth / 2 - r || p.y < 0.2 || p.y > layout!.ceiling - 0.8) return true
    return boxes.some((b) => p.y < b.h + r && p.x > b.x0 - r && p.x < b.x1 + r && p.z > b.z0 - r && p.z < b.z1 + r)
  }
  if (blocked(focus)) focus.set(me.now[0], 1.55, me.now[1])
  let free = 3.1
  for (let d = 0.1; d <= 3.1; d += 0.1) if (blocked(eye.copy(focus).addScaledVector(back, d))) { free = d - 0.1; break }
  reachNow = free < reachNow ? free : reachNow + (free - reachNow) * (1 - Math.exp(-dt * 5))
  camera.position.copy(focus).addScaledVector(back, reachNow)
  camera.lookAt(focus)
  me.person.root.visible = reachNow > 0.6
  for (const o of others) o.person.root.visible = Math.hypot(o.now[0] - camera.position.x, o.now[1] - camera.position.z) > 0.9
}

// --- Product preview ---
let preview: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; mesh: THREE.Mesh | null; id: string; from: unknown } | null = null
function drawPreview(time: number) {
  const p = hud.inspected
  if (!p) return
  if (!preview) {
    const r = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('preview'), alpha: true, antialias: true })
    r.toneMapping = THREE.ACESFilmicToneMapping
    const sc = new THREE.Scene()
    sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture
    sc.environmentIntensity = 0.7
    const light = new THREE.DirectionalLight('#fff2df', 2)
    light.position.set(2, 3, 4)
    sc.add(light)
    preview = { renderer: r, scene: sc, camera: new THREE.PerspectiveCamera(32, 640 / 560, 0.01, 20), mesh: null, id: '', from: null }
  }
  if (preview.id !== p.id || preview.from !== store) {
    if (preview.mesh) { preview.scene.remove(preview.mesh); preview.mesh.geometry.dispose() }
    preview.mesh = store.sample(p)
    preview.from = store
    const { geometry } = preview.mesh
    geometry.computeBoundingSphere()
    preview.scene.add(preview.mesh)
    preview.camera.position.set(0, 0.35, 1).multiplyScalar(geometry.boundingSphere!.radius * 4)
    preview.camera.lookAt(0, 0, 0)
    preview.id = p.id
  }
  preview.mesh!.rotation.y = calm ? 0.45 : Math.sin(time * 0.6) * 0.9
  preview.renderer.render(preview.scene, preview.camera)
}

// --- Frame loop ---
let last = performance.now()
let fps = 60
let slowFor = 0
renderer.setAnimationLoop((time) => {
  const dt = Math.min((time - last) / 1000, 0.1)
  last = time
  if (!layout || dt <= 0) return
  fps += (1 / dt - fps) * 0.05
  // Lower the resolution if the machine can't keep up.
  slowFor = fps < 48 && time > 8000 && document.hasFocus() ? slowFor + dt : 0
  if (slowFor > 2 && quality > 0.75) { quality = Math.max(0.75, quality - 0.25); slowFor = 0; fps = 60; resize() }

  sendInput()
  const t = Math.min((performance.now() - stateAt) / 55, 1)
  for (const who of [me, ...others]) {
    const { from, to } = who
    who.now = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, turnTo(who.now[2], to[2], 1 - Math.exp(-dt * 12)), to[3]]
    who.person.root.position.set(who.now[0], 0, who.now[1])
    who.person.root.rotation.y = who.now[2]
    who.person.animate(dt, to[3])
  }
  // Swing the camera behind the shopper during automatic walks.
  if (path.length && !wasWalking) follow = true
  wasWalking = path.length > 0
  if (follow) yaw = turnTo(yaw, me.now[2] + Math.PI, 1 - Math.exp(-dt * (calm ? 0.9 : 2.2)))
  if (!calm) store.featured.rotation.y = time / 4000
  pick()
  placeCamera(dt)
  composer.render(dt)
  hud.map(me.now, others.map((o) => o.now), path)
  drawPreview(time / 1000)
})

connect()
