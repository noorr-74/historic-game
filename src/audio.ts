// أصوات اللعبة كلها متولّدة بالكود (Web Audio): مفيش ملفات صوت ولا أدوات مدفوعة.
// المؤثرات قصيرة، والموسيقى لحن شرقي خفيف (مقام حجاز) على إيقاع مقسوم، بتسرع شوية مع كل مرحلة.
// المتصفح ما يسمحش بالصوت غير بعد لمسة من المستخدم، فـ unlock() تتنادى من زرار ابدأ.

export type Sfx =
  | 'coin' | 'jump' | 'slide' | 'hit' | 'shieldBreak' | 'bump'
  | 'question' | 'correct' | 'wrong' | 'tick' | 'go' | 'reward' | 'stage' | 'win' | 'caught' | 'click'

const MUTE_KEY = 'hg.muted'
// (اتعلّوا 17 ديسمبر: المستخدم ما كانش سامع؛ الـ compressor تحت بيمنع التشويش لو الأصوات اتجمعت)
const MUSIC_VOL = 0.6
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
    loadShout()
    loadSamples()
    loadMusic()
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
    bgm: () => ({ loaded: !!musicBuf, playing: musicOn, loop: musicBuf ? +musicBuf.duration.toFixed(2) : 0 }),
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

// زعقة محمد علي: تسجيل حقيقي بصوت المستخدم (design/audio/anger.mp3)، متقصوص ومن غير الصفارة اللي كانت بعده
let shoutBuf: AudioBuffer | null = null
function loadShout(): void {
  fetch(import.meta.env.BASE_URL + "audio/ali-shout.wav")
    .then((r) => r.arrayBuffer())
    .then((ab) => ctx!.decodeAudioData(ab))
    .then((b) => { shoutBuf = b })
    .catch(() => { /* من غير الزعقة: الخبطة بس */ })
}
function shout(out: AudioNode, t: number): void {
  if (!shoutBuf) return
  const s = ctx!.createBufferSource()
  s.buffer = shoutBuf
  // تغيير بسيط في الطبقة كل مرة عشان ما يبقاش نفس الصوت بالظبط
  s.playbackRate.value = 0.97 + Math.random() * 0.06
  const g = ctx!.createGain()
  g.gain.value = 1.1
  s.connect(g).connect(out)
  s.start(t)
}

// مؤثرات مسجلة جابها المستخدم (design/audio): "بوب" لما يخبط في أيقونة السؤال، و"هيت" لما يخبط في عائق ويقع.
// اتشال منهم السكوت اللي في الأول عشان يطلعوا على طول. لو لسه ما اتحمّلوش، بيشتغل الصوت المتولّد مكانهم.
const SAMPLE_FILES = { pop: "audio/pop.wav", hit: "audio/hit.wav" } as const
const samples: Partial<Record<keyof typeof SAMPLE_FILES, AudioBuffer>> = {}
function loadSamples(): void {
  for (const [k, file] of Object.entries(SAMPLE_FILES) as [keyof typeof SAMPLE_FILES, string][]) {
    fetch(import.meta.env.BASE_URL + file)
      .then((r) => r.arrayBuffer())
      .then((ab) => ctx!.decodeAudioData(ab))
      .then((b) => { samples[k] = b })
      .catch(() => { /* يفضل الصوت المتولّد */ })
  }
}
function sample(k: keyof typeof SAMPLE_FILES, out: AudioNode, t: number, vol = 1): boolean {
  const b = samples[k]
  if (!b) return false
  const s = ctx!.createBufferSource()
  s.buffer = b
  const g = ctx!.createGain()
  g.gain.value = vol
  s.connect(g).connect(out)
  s.start(t)
  return true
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
      if (sample('hit', o, t, 1.1)) break
      tone(o, t, 140, 0.35, { vol: 0.9, to: 45 })
      noise(o, t, 0.18, { vol: 0.5, freq: 400, type: 'lowpass' })
      break
    case 'shieldBreak':
      noise(o, t, 0.35, { vol: 0.35, freq: 4000, q: 2 })
      tone(o, t, 1500, 0.3, { type: 'triangle', vol: 0.25, to: 600 })
      break
    case 'bump':
      tone(o, t, 220, 0.18, { type: 'triangle', vol: 0.35, to: 130 })
      // محمد علي بيزعق وراه
      shout(o, t + 0.08)
      break
    case 'question':
      if (sample('pop', o, t, 1)) break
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
// لفة 72 ثانية (40 مازورة) من التراك اللي اختاره المستخدم (design/audio/sound track.mp3، من 2:01.8 لـ 3:13.9)،
// شغالة على طول من أول لمسة في شاشة البداية لآخر اللعبة. بتتشغّل بـ Web Audio عشان اللفة تتكرر من غير أي فراغ.
const MUSIC_URL = import.meta.env.BASE_URL + "audio/music-loop.mp3"
const LOOP_SECONDS = 72.09
let musicBuf: AudioBuffer | null = null
let musicLoading = false
let wantMusic = false
let musicOn = false

function loadMusic(): void {
  if (musicLoading || !ctx) return
  musicLoading = true
  fetch(MUSIC_URL)
    .then((r) => r.arrayBuffer())
    .then((ab) => ctx!.decodeAudioData(ab))
    .then((b) => {
      musicBuf = b
      if (wantMusic) startBgm()
    })
    .catch(() => {
      musicLoading = false
    })
}

// الـ MP3 encoder بيزوّد 1105 عينة (على 48000 هرتز) في الأول: اللفة الحقيقية بتبدأ بعدهم (اتقاس بمطابقة الأصل)
const LOOP_OFFSET = 1105 / 48000

function startBgm(): void {
  wantMusic = true
  if (!ctx) return
  if (!musicBuf) return loadMusic()
  if (musicOn) return
  musicOn = true
  const s = ctx.createBufferSource()
  s.buffer = musicBuf
  const st = LOOP_OFFSET
  s.loop = true
  s.loopStart = st
  s.loopEnd = Math.min(musicBuf.duration, st + LOOP_SECONDS)
  s.connect(musicBus)
  s.start(ctx.currentTime + 0.02, st)
}
// المتصفح ما بيسمحش بالصوت غير بعد لمسة: أول لمسة أو زرار في أي حتة يشغّل الموسيقى
for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, () => { unlock(); startBgm() }, { capture: true })

/** الموسيقى شغالة طول الوقت؛ دي بتتأكد إنها شغالة بس */
export function startMusic(_stage: number): void {
  startBgm()
}
/** الموسيقى ما بتقفش (طلب المستخدم 17 ديسمبر) */
export function stopMusic(): void {}

/** يوطّي الموسيقى وقت السؤال عشان الطالب يركّز */
export function duckMusic(on: boolean): void {
  if (!ctx) return
  musicBus.gain.setTargetAtTime(on ? MUSIC_VOL * 0.35 : MUSIC_VOL, ctx.currentTime, 0.15)
}
