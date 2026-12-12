/** Small sounds made in code. Off until the person turns them on. */
export class Sound {
  on = false
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private noise: AudioBuffer | null = null

  toggle(): boolean {
    this.on = !this.on
    if (this.on && !this.ctx) this.start()
    this.out?.gain.setTargetAtTime(this.on ? 0.5 : 0, this.ctx!.currentTime, 0.05)
    if (this.on) void this.ctx?.resume()
    return this.on
  }

  private start() {
    const ctx = (this.ctx = new AudioContext())
    this.out = ctx.createGain()
    this.out.gain.value = 0
    this.out.connect(ctx.destination)
    const noise = (this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate))
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    // Air conditioning and a soft electric hum.
    const air = ctx.createBufferSource()
    air.buffer = noise
    air.loop = true
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = 260
    const airLevel = ctx.createGain()
    airLevel.gain.value = 0.1
    air.connect(low).connect(airLevel).connect(this.out)
    air.start()
    for (const [pitch, level] of [[110, 0.012], [164.8, 0.008], [220, 0.005]] as const) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = pitch
      g.gain.value = level
      o.connect(g).connect(this.out)
      o.start()
    }
  }

  step(fast: boolean) {
    if (!this.on || !this.ctx || !this.noise) return
    const t = this.ctx.currentTime
    const s = this.ctx.createBufferSource()
    s.buffer = this.noise
    const f = this.ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 320 + Math.random() * 160
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(fast ? 0.35 : 0.22, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09)
    s.connect(f).connect(g).connect(this.out!)
    s.start(t, Math.random(), 0.1)
  }

  register() {
    if (!this.on || !this.ctx) return
    for (const [i, pitch] of [1318.5, 1975.5].entries()) {
      const t = this.ctx.currentTime + i * 0.09
      const o = this.ctx.createOscillator()
      const g = this.ctx.createGain()
      o.type = 'triangle'
      o.frequency.value = pitch
      g.gain.setValueAtTime(0.3, t)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7)
      o.connect(g).connect(this.out!)
      o.start(t)
      o.stop(t + 0.75)
    }
  }
}
