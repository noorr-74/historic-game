// أصوات اللعبة كلها متولّدة بالكود (Web Audio): مفيش ملفات صوت ولا أدوات مدفوعة.
// المؤثرات قصيرة، والموسيقى لحن شرقي خفيف (مقام حجاز) على إيقاع مقسوم، بتسرع شوية مع كل مرحلة.
// المتصفح ما يسمحش بالصوت غير بعد لمسة من المستخدم، فـ unlock() تتنادى من زرار ابدأ.

import { logError } from './errors'

export type Sfx =
  | 'coin' | 'jump' | 'slide' | 'hit' | 'shieldBreak' | 'bump' | 'bell'
  | 'question' | 'correct' | 'wrong' | 'tick' | 'go' | 'reward' | 'stage' | 'win' | 'caught' | 'click'

const MUTE_KEY = 'hg.muted'
// (اتعلّوا 17 ديسمبر: المستخدم ما كانش سامع؛ الـ compressor تحت بيمنع التشويش لو الأصوات اتجمعت)
// (0.95 من 23 ديسمبر: تراك المستخدم أهدى من القديم اللي كان على 0.6، فده بيوصّله لنفس العلوّ تقريبًا)
const MUSIC_VOL = 0.95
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

// ---------- تشغيل الصوت ----------
// الأيفون ساعات بيرفض يشغّل الصوت (مكالمة شغالة، أو تطبيق تاني ماسك الصوت): "Failed to start the audio device".
// اللعبة بتكمّل من غير صوت، ومع كل لمسة بنحاول تاني. ولو فضل رافض بنعمل مشغّل صوت جديد، لأن القديم
// ساعات بيفضل واقف حتى بعد ما المكالمة تخلص. الأصوات اللي اتحمّلت بتشتغل عليه من غير تحميل تاني.
let refused = 0
let rebuilds = 0
let wakeAt = -1e9
let rebuiltAt = -1e9
function wake(): void {
  if (!ctx || ctx.state === 'running' || document.hidden) return
  const c = ctx
  wakeAt = performance.now()
  c.resume().then(
    () => {
      if (c !== ctx) return
      refused = 0
      rebuilds = 0
    },
    (e: unknown) => {
      // رفض مشغّل قديم اتقفل: مش مهم
      if (c !== ctx) return
      refused++
      console.warn('audio resume refused', e)
    },
  )
}
function rebuildAudio(): void {
  const old = ctx
  rebuiltAt = performance.now()
  refused = 0
  rebuilds++
  if (rebuilds === 3) logError('audio still refused')
  if (!buildAudio()) return
  current = null
  musicOn = false
  old?.close().catch(() => {
    // مقفول أصلًا
  })
  applyMusic()
}

/** لازم تتنادى من جوه لمسة/ضغطة المستخدم (أول مرة بتعمل الـ AudioContext) */
export function unlock(): void {
  if (!ctx) buildAudio()
  // اللمسة الواحدة بتنادي هنا كذا مرة، فالرفض لازم يتكرر في أكتر من لمسة
  else if (refused >= 5 && performance.now() - rebuiltAt > 3000) rebuildAudio()
  // suspended أو interrupted (الأيفون بعد مكالمة مثلًا): أي لمسة ترجّعه
  wake()
}

function buildAudio(): boolean {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  if (!AC) return false
  // الأيفون لما يكون على الصامت بيكتم Web Audio؛ ده بيخليه يتعامل معاه زي صوت فيديو/لعبة (Safari 16.4+)
  const nav = navigator as unknown as { audioSession?: { type: string } }
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'playback'
    } catch {
      // مش مدعوم: نكمل عادي
    }
  }
  try {
    ctx = new AC()
  } catch (e) {
    // الجهاز مش قادر يفتح صوت دلوقتي: اللعبة تشتغل من غيره ونحاول مع اللمسة الجاية
    console.warn('no audio context', e)
    return false
  }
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
  sfxBus = ctx.createGain()
  sfxBus.gain.value = SFX_VOL
  sfxBus.connect(master)
  musicBus = ctx.createGain()
  musicBus.gain.value = MUSIC_VOL * musicTarget
  musicBus.connect(master)
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  if (!shoutBuf) loadShout()
  loadSamples()
  loadMusic()
  return true
}

// أداة فحص في وضع التطوير بس
if (import.meta.env.DEV) {
  ;(window as unknown as { __audio: object }).__audio = {
    state: () => ctx?.state ?? 'none',
    ctx: () => ctx,
    music: () => musicOn,
    muted: () => muted,
    gain: () => (ctx ? master.gain.value : -1),
    musicGain: () => (ctx ? +(musicBus.gain.value / MUSIC_VOL).toFixed(2) : -1),
    stop: () => stopMusic(),
    bgm: () => ({ wanted, playing: current?.track ?? null, loaded: Object.keys(bufs) }),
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
  fetch(import.meta.env.BASE_URL + "audio/ali-shout.flac")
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
const SAMPLE_FILES = { pop: "audio/pop.wav", hit: "audio/hit.wav", whistle: "audio/whistle.flac" } as const
const samples: Partial<Record<keyof typeof SAMPLE_FILES, AudioBuffer>> = {}
function loadSamples(): void {
  for (const [k, file] of Object.entries(SAMPLE_FILES) as [keyof typeof SAMPLE_FILES, string][]) {
    if (samples[k]) continue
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
  // الصوت واقف: ما نرصّش أصوات ورا بعض، كانت هتطلع كلها مرة واحدة أول ما يرجع (إلا لو لسه بيقوم من اللمسة دي)
  if (ctx.state !== 'running' && performance.now() - wakeAt > 400) return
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
      // محمد علي بيزعق وراه، والموسيقى بتوطى ثانية عشان الزعقة تبان
      shout(o, t + 0.08)
      dipMusic(t, 1.0)
      break
    case 'bell':
      // جرس الحنطور «تن تن»: نغمتين معدن بصدى قصير
      ;[0, 0.22].forEach((d) => {
        tone(o, t + d, 1320, 0.45, { type: 'sine', vol: 0.3 })
        tone(o, t + d, 2640, 0.25, { type: 'sine', vol: 0.12 })
        tone(o, t + d, 3960, 0.12, { type: 'sine', vol: 0.06 })
      })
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
      if (sample('whistle', o, t, 0.9)) break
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
      for (let i = 0; i < 6; i++) noise(o, t + 0.3 + i * 0.45 + Math.random() * 0.2, 0.4, { vol: 0.3, freq: 600, type: 'lowpass' })
      break
    case 'caught':
      sadTrombone(o, nextBeat(t))
      break
    case 'click':
      tone(o, t, 1000, 0.05, { type: 'triangle', vol: 0.2 })
      break
  }
}

// ---------- الموسيقى ----------
// تراك المستخدم «سباق عبر الزمن» كله: 80 ثانية = 48 مازورة على 144 ضربة في الدقيقة، وآخره بيكمّل في أوله بالظبط.
// بيتكرر من غير أي فراغ (Web Audio، مش عنصر Audio عشان الـ MP3 بيعمل فراغ).
// شاشة البداية: شغال من أول لمسة، وبيقف مع ضغطة ابدأ. العد 3-2-1 من غير موسيقى، وبعده صفارة، وبعدها يرجع من أوله لآخر الجولة.
type Track = "menu" | "game"
const LOOP = { url: "audio/music-main.mp3", len: 80.0 }
const TRACKS: Record<Track, { url: string; len: number }> = { menu: LOOP, game: LOOP }
// الـ MP3 encoder بيزوّد 1105 عينة (على 48000 هرتز) في الأول، وبعدهم 5808 عينة من آخر التراك (الملف ملفوف من الطرفين،
// فلو متصفح فكّه بفرق كام عينة التكرار يفضل نضيف). بنبدأ قبل أول ضربة بـ 21ms عشان خبطتها ما تتقطعش
const LEAD_IN = 0.021
const LOOP_OFFSET = (1105 + 5808) / 48000 - LEAD_IN
const bufs: Partial<Record<Track, AudioBuffer>> = {}
const loading: Partial<Record<Track, boolean>> = {}
const files = new Map<string, Promise<AudioBuffer>>()
let wanted: Track | null = null
let wantedDelay = 0
let current: { track: Track; src: AudioBufferSourceNode; out: GainNode; startAt: number } | null = null
let musicOn = false

function loadMusic(): void {
  if (!ctx) return
  for (const k of Object.keys(TRACKS) as Track[]) {
    if (loading[k]) continue
    loading[k] = true
    // شاشة البداية والجولة نفس الملف: بينزل ويتفك مرة واحدة
    const url = TRACKS[k].url
    const file = files.get(url) ?? fetch(import.meta.env.BASE_URL + url).then((r) => r.arrayBuffer()).then((ab) => ctx!.decodeAudioData(ab))
    files.set(url, file)
    file
      .then((b) => {
        bufs[k] = b
        if (wanted === k) applyMusic()
      })
      .catch(() => {
        loading[k] = false
        files.delete(url)
      })
  }
}

function fadeOutCurrent(): void {
  if (!current || !ctx) return
  const { src, out } = current
  out.gain.setTargetAtTime(0, ctx.currentTime, 0.08)
  src.stop(ctx.currentTime + 0.6)
  current = null
  musicOn = false
}

function applyMusic(): void {
  if (!ctx) return
  if (current && current.track === wanted) return
  fadeOutCurrent()
  if (!wanted) return
  const b = bufs[wanted]
  if (!b) return loadMusic()
  const src = ctx.createBufferSource()
  src.buffer = b
  src.loop = true
  src.loopStart = LOOP_OFFSET
  src.loopEnd = Math.min(b.duration, LOOP_OFFSET + TRACKS[wanted].len)
  const out = ctx.createGain()
  src.connect(out).connect(musicBus)
  const startAt = ctx.currentTime + 0.02 + wantedDelay
  src.start(startAt, LOOP_OFFSET)
  wantedDelay = 0
  current = { track: wanted, src, out, startAt }
  musicOn = true
}
function want(t: Track | null, delay = 0): void {
  if (wanted === t && current?.track === t) return
  wanted = t
  wantedDelay = delay
  applyMusic()
}
// الطالب خرج من الصفحة (رسالة، تطبيق تاني): كل الأصوات بتقف، وبترجع لما يرجع
document.addEventListener("visibilitychange", () => {
  if (!ctx) return
  if (document.hidden) ctx.suspend().catch(() => {
    // واقف أصلًا
  })
  else wake()
})
// المتصفح ما بيسمحش بالصوت غير بعد لمسة: أول لمسة أو زرار في أي حتة يشغّل الموسيقى المطلوبة.
// على الموبايل اللمسة بتتحسب «إذن بالصوت» لما الصباع يترفع (pointerup/touchend/click) مش أول ما يلمس
// (pointerdown)، فلو سمعنا pointerdown بس الصوت كان بيفضل واقف لحد ما حد يدوس زرار الكتم.
// نفس السمّاعات بترجّع الصوت لو اتوقف لأي سبب.
for (const ev of ["pointerdown", "pointerup", "touchend", "click", "keydown"])
  window.addEventListener(ev, () => { unlock(); applyMusic() }, { capture: true, passive: true })

/** موسيقى شاشة البداية */
export function menuMusic(): void {
  want("menu")
}
/** تراك اللعب (لو شغال بالفعل ما بيتغيّرش). delay بالثواني: عشان يبدأ بعد الصفارة */
export function startMusic(_stage: number, delay = 0): void {
  want("game", delay)
}
/** يوقف أي موسيقى (مع ضغطة ابدأ: العد من غير موسيقى) */
export function stopMusic(): void {
  want(null)
}

/** يوطّي الموسيقى (وقت السؤال، والإيقاف، ولقطة الإمساك) */
export function duckMusic(on: boolean): void {
  musicLevel(on ? 0.35 : 1)
}

// ---------- مستوى الموسيقى (اتفقنا عليه 19 ديسمبر) ----------
// 1 = عالية (البداية والجري)، 0.35 = واطية (السؤال، والوصول للقلعة، وكارت النتيجة)، 0.15 = الإيقاف، 0 = ساكتة (الإمساك والألعاب النارية)
let musicTarget = 1
function holdGain(g: AudioParam, now: number): void {
  const p = g as AudioParam & { cancelAndHoldAtTime?: (t: number) => void }
  if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(now)
  else {
    const v = g.value
    g.cancelScheduledValues(now)
    g.setValueAtTime(v, now)
  }
}
/** fade = سرعة الانتقال بالثواني (تقريبًا تلت المدة اللي بيوصل فيها) */
export function musicLevel(level: number, fade = 0.15): void {
  musicTarget = level
  if (!ctx) return
  const now = ctx.currentTime
  holdGain(musicBus.gain, now)
  musicBus.gain.setTargetAtTime(MUSIC_VOL * level, now, fade)
}
/** توطية لحظية (ثانية) عشان صوت يبان، وبعدها ترجع لمستواها */
function dipMusic(t: number, seconds: number): void {
  if (musicTarget <= 0.4) return
  holdGain(musicBus.gain, t)
  musicBus.gain.setTargetAtTime(MUSIC_VOL * 0.4, t, 0.05)
  musicBus.gain.setTargetAtTime(MUSIC_VOL * musicTarget, t + seconds, 0.25)
}
/** الضربة الجاية في التراك (144 ضربة في الدقيقة واللفة بتبدأ على أول مازورة) */
const BEAT = 60 / 144
function nextBeat(now: number): number {
  if (!current) return now
  if (now <= current.startAt) return current.startAt
  return current.startAt + Math.ceil((now + 0.03 - current.startAt) / BEAT) * BEAT
}

/** "واه واه واه وااااه" زي ترومبون حزين: على ضربات التراك، ونازلة لحد لا (النغمة الأقوى في التراك) */
function sadTrombone(out: AudioNode, t: number): void {
  const c = ctx!
  const notes: Array<[number, number]> = [[261.63, 1], [246.94, 1], [233.08, 1], [220.0, 2.6]]
  let at = t
  for (const [f, beats] of notes) {
    const dur = beats * BEAT
    const long = beats > 1
    const o = c.createOscillator()
    o.type = "sawtooth"
    o.frequency.setValueAtTime(f * 1.02, at)
    o.frequency.exponentialRampToValueAtTime(f, at + 0.06)
    // اهتزاز في النغمة الأخيرة
    if (long) {
      const lfo = c.createOscillator()
      lfo.frequency.value = 5.5
      const amt = c.createGain()
      amt.gain.setValueAtTime(0, at)
      amt.gain.linearRampToValueAtTime(f * 0.025, at + 0.5)
      lfo.connect(amt).connect(o.frequency)
      lfo.start(at)
      lfo.stop(at + dur)
    }
    const lp = c.createBiquadFilter()
    lp.type = "lowpass"
    lp.frequency.setValueAtTime(1600, at)
    lp.frequency.exponentialRampToValueAtTime(long ? 500 : 900, at + dur)
    lp.Q.value = 2
    const g = c.createGain()
    const len = long ? dur : dur * 0.85
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(0.32, at + 0.04)
    g.gain.setValueAtTime(0.32, at + len * 0.6)
    g.gain.exponentialRampToValueAtTime(0.0001, at + len)
    o.connect(lp).connect(g).connect(out)
    o.start(at)
    o.stop(at + len + 0.05)
    at += dur
  }
}
