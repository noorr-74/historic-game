// أصوات اللعبة كلها متولّدة بالكود (Web Audio): مفيش ملفات صوت ولا أدوات مدفوعة.
// المؤثرات قصيرة، والموسيقى لحن شرقي خفيف (مقام حجاز) على إيقاع مقسوم، بتسرع شوية مع كل مرحلة.
// المتصفح ما يسمحش بالصوت غير بعد لمسة من المستخدم، فـ unlock() تتنادى من زرار ابدأ.

export type Sfx =
  | 'coin' | 'jump' | 'slide' | 'hit' | 'shieldBreak' | 'bump'
  | 'question' | 'correct' | 'wrong' | 'tick' | 'go' | 'reward' | 'stage' | 'win' | 'caught' | 'click'

const MUTE_KEY = 'hg.muted'
// (اتعلّوا 17 ديسمبر: المستخدم ما كانش سامع؛ الـ compressor تحت بيمنع التشويش لو الأصوات اتجمعت)
const MUSIC_VOL = 0.3
const SFX_VOL = 0.9

let ctx: AudioContext | null = null
let master: GainNode
let sfxBus: GainNode
let musicBus: GainNode
let noiseBuf: AudioBuffer
let analyser: AnalyserNode | null = null
let muted = readMuted()

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

/** لازم تتنادى من جوه لمسة/ضغطة المستخدم (أول مرة بتعمل الـ AudioContext) */
export function unlock(): void {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    // الأيفون لما يكون على الصامت بيكتم Web Audio؛ ده بيخليه يتعامل معاه زي صوت فيديو/لعبة (Safari 16.4+)
    const nav = navigator as unknown as { audioSession?: { type: string } }
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback'
      } catch {
        // مش مدعوم: نكمل عادي
      }
    }
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 1
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 6
    master.connect(comp).connect(ctx.destination)
    if (import.meta.env.DEV) {
      analyser = ctx.createAnalyser()
      comp.connect(analyser)
    }
    // لو الصفحة رجعت بعد ما الطالب خرج منها، أو الصوت اتوقف لأي سبب: أي لمسة ترجّعه
    window.addEventListener('pointerdown', () => {
      if (ctx && ctx.state !== 'running') void ctx.resume()
    })
    sfxBus = ctx.createGain()
    sfxBus.gain.value = SFX_VOL
    sfxBus.connect(master)
    musicBus = ctx.createGain()
    musicBus.gain.value = MUSIC_VOL
    musicBus.connect(master)
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

// أداة فحص في وضع التطوير بس
if (import.meta.env.DEV) {
  ;(window as unknown as { __audio: object }).__audio = {
    state: () => ctx?.state ?? 'none',
    music: () => musicOn,
    muted: () => muted,
    gain: () => (ctx ? master.gain.value : -1),
    stop: () => stopMusic(),
    bgm: () => ({ paused: bgm.paused, time: bgm.currentTime, muted: bgm.muted, vol: bgm.volume, err: bgm.error?.code ?? null, ready: bgm.readyState }),
    /** أعلى قيمة للإشارة الخارجة دلوقتي (0 = صمت) */
    level: () => {
      if (!analyser) return -1
      const d = new Float32Array(analyser.fftSize)
      analyser.getFloatTimeDomainData(d)
      return d.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    },
  }
}

export function isMuted(): boolean {
  return muted
}
export function setMuted(on: boolean): void {
  muted = on
  try {
    localStorage.setItem(MUTE_KEY, on ? '1' : '0')
  } catch {
    // التخزين ممنوع: يفضل الإعداد للجلسة دي بس
  }
  if (ctx) master.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.02)
  syncMusicMute()
}

// ---------- أدوات بناء الأصوات ----------
function tone(
  out: AudioNode, t: number, freq: number, dur: number,
  opts: { type?: OscillatorType; vol?: number; to?: number; attack?: number } = {},
): void {
  const c = ctx!
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = opts.type ?? 'sine'
  o.frequency.setValueAtTime(freq, t)
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur)
  const v = opts.vol ?? 0.5
  const a = opts.attack ?? 0.005
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(v, t + a)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + dur + 0.02)
}

function noise(out: AudioNode, t: number, dur: number, opts: { vol?: number; freq?: number; q?: number; type?: BiquadFilterType } = {}): void {
  const c = ctx!
  const s = c.createBufferSource()
  s.buffer = noiseBuf
  const f = c.createBiquadFilter()
  f.type = opts.type ?? 'bandpass'
  f.frequency.value = opts.freq ?? 2000
  f.Q.value = opts.q ?? 1
  const g = c.createGain()
  g.gain.setValueAtTime(opts.vol ?? 0.4, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  s.connect(f).connect(g).connect(out)
  s.start(t, Math.random() * 0.5)
  s.stop(t + dur + 0.02)
}

// زمجرة غضب (محمد علي): نغمتين خشنين واطيين بيهتزوا بسرعة (خشخشة الحنجرة) وطالعين نازلين زي "جرررر"
function growl(out: AudioNode, t: number): void {
  const c = ctx!
  const dur = 0.75
  const env = c.createGain()
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(0.9, t + 0.06)
  env.gain.setValueAtTime(0.9, t + dur * 0.55)
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  // اهتزاز الحنجرة: LFO بيحرّك الصوت بين عالي وواطي حوالي 30 مرة في الثانية
  const rattle = c.createGain()
  rattle.gain.value = 0.55
  const lfo = c.createOscillator()
  lfo.frequency.setValueAtTime(26, t)
  lfo.frequency.linearRampToValueAtTime(34, t + dur)
  const lfoAmt = c.createGain()
  lfoAmt.gain.value = 0.45
  lfo.connect(lfoAmt).connect(rattle.gain)
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(900, t)
  lp.frequency.linearRampToValueAtTime(500, t + dur)
  lp.Q.value = 4
  for (const [f, d] of [[92, 0], [97, 0], [184, 0.3]] as const) {
    const o = c.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(f * 1.15, t)
    o.frequency.linearRampToValueAtTime(f * 1.25, t + 0.15)
    o.frequency.exponentialRampToValueAtTime(f * 0.8, t + dur)
    const g = c.createGain()
    g.gain.value = d ? d : 0.5
    o.connect(g).connect(lp)
    o.start(t)
    o.stop(t + dur + 0.05)
  }
  // نفَس خشن فوق الصوت
  const s = c.createBufferSource()
  s.buffer = noiseBuf
  const bp = c.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 450
  bp.Q.value = 1.2
  const ng = c.createGain()
  ng.gain.value = 0.35
  s.connect(bp).connect(ng).connect(lp)
  s.start(t, Math.random() * 0.2)
  s.stop(t + dur + 0.05)
  lp.connect(rattle).connect(env).connect(out)
  lfo.start(t)
  lfo.stop(t + dur + 0.05)
}

let lastCoin = 0

export function play(kind: Sfx): void {
  if (!ctx || muted) return
  const t = ctx.currentTime
  const o = sfxBus
  switch (kind) {
    case 'coin': {
      // المغناطيس بيلم عملات كتير ورا بعض: ما نكررش الصوت أسرع من كده
      if (t - lastCoin < 0.045) return
      lastCoin = t
      tone(o, t, 1318, 0.07, { type: 'square', vol: 0.12 })
      tone(o, t + 0.05, 1976, 0.14, { type: 'square', vol: 0.1 })
      break
    }
    case 'jump':
      tone(o, t, 320, 0.16, { type: 'triangle', vol: 0.25, to: 720 })
      break
    case "slide":
      // حفر في تراب: خشخشة واطية طويلة + حبيبات تراب متفرقة
      noise(o, t, 0.45, { vol: 0.55, freq: 380, q: 0.8, type: "lowpass" })
      noise(o, t, 0.35, { vol: 0.3, freq: 1400, q: 1.2 })
      for (let i = 0; i < 9; i++) noise(o, t + Math.random() * 0.38, 0.04, { vol: 0.35 + Math.random() * 0.3, freq: 600 + Math.random() * 1800, q: 3 })
      break
    case 'hit':
      tone(o, t, 140, 0.35, { vol: 0.9, to: 45 })
      noise(o, t, 0.18, { vol: 0.5, freq: 400, type: 'lowpass' })
      break
    case 'shieldBreak':
      noise(o, t, 0.35, { vol: 0.35, freq: 4000, q: 2 })
      tone(o, t, 1500, 0.3, { type: 'triangle', vol: 0.25, to: 600 })
      break
    case 'bump':
      tone(o, t, 220, 0.18, { type: 'triangle', vol: 0.35, to: 130 })
      // محمد علي بيزمجر وراه
      growl(o, t + 0.12)
      break
    case 'question':
      tone(o, t, 784, 0.18, { type: 'triangle', vol: 0.35 })
      tone(o, t + 0.1, 1175, 0.3, { type: 'triangle', vol: 0.35 })
      break
    case 'correct':
      ;[523, 659, 784, 1047].forEach((f, i) => tone(o, t + i * 0.07, f, 0.25, { type: 'triangle', vol: 0.35 }))
      break
    case 'wrong':
      tone(o, t, 330, 0.2, { type: 'square', vol: 0.15 })
      tone(o, t + 0.18, 247, 0.35, { type: 'square', vol: 0.15 })
      break
    case 'tick':
      tone(o, t, 660, 0.12, { type: 'triangle', vol: 0.4 })
      break
    case 'go':
      tone(o, t, 990, 0.3, { type: 'triangle', vol: 0.45 })
      break
    case 'reward':
      ;[880, 1109, 1319, 1760].forEach((f, i) => tone(o, t + i * 0.05, f, 0.2, { type: 'sine', vol: 0.3 }))
      break
    case 'stage':
      tone(o, t, 392, 1.2, { type: 'sine', vol: 0.35, attack: 0.01 })
      tone(o, t, 588, 1.0, { type: 'sine', vol: 0.18, attack: 0.01 })
      break
    case 'win':
      // نغمة نصر بمقام حجاز + طلقات ألعاب نارية
      ;[294, 370, 440, 587, 740, 880].forEach((f, i) => tone(o, t + i * 0.11, f, 0.45, { type: 'triangle', vol: 0.32 }))
      tone(o, t + 0.7, 587, 1.4, { type: 'triangle', vol: 0.3 })
      for (let i = 0; i < 6; i++) noise(o, t + 1.2 + i * 0.45 + Math.random() * 0.2, 0.4, { vol: 0.3, freq: 600, type: 'lowpass' })
      break
    case 'caught':
      // "واه واه واه" محبطة
      ;[392, 370, 349].forEach((f, i) => tone(o, t + i * 0.32, f, 0.3, { type: 'sawtooth', vol: 0.1 }))
      tone(o, t + 0.96, 330, 0.8, { type: 'sawtooth', vol: 0.1, to: 300 })
      break
    case 'click':
      tone(o, t, 1000, 0.05, { type: 'triangle', vol: 0.2 })
      break
  }
}

// ---------- الموسيقى ----------
// تراك "Desert Loop" (iamoneabe، رخصة CC0 من OpenGameArt) شغال على طول من أول لمسة في شاشة البداية لآخر اللعبة.
const bgm = new Audio(import.meta.env.BASE_URL + "audio/desert_loop.mp3")
bgm.loop = true
bgm.preload = "auto"
const BGM_VOL = 0.7
bgm.volume = BGM_VOL
bgm.muted = muted
let musicOn = false

function startBgm(): void {
  if (musicOn) return
  musicOn = true
  void bgm.play().catch(() => { musicOn = false })
}
// المتصفح ما بيسمحش بالتشغيل غير بعد لمسة: أول لمسة أو زرار في أي حتة يشغّل التراك
for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, () => { unlock(); startBgm() }, { capture: true })

/** التراك شغال طول الوقت؛ دي بتتأكد إنه شغال بس */
export function startMusic(_stage: number): void {
  startBgm()
}
/** التراك ما بيقفش (طلب المستخدم 17 ديسمبر) */
export function stopMusic(): void {}

/** يوطّي الموسيقى وقت السؤال عشان الطالب يركّز */
export function duckMusic(on: boolean): void {
  bgm.volume = on ? BGM_VOL * 0.35 : BGM_VOL
}

export function syncMusicMute(): void {
  bgm.muted = muted
}
