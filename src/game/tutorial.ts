// الديمو: تدريب قصير بيظهر للطالب الجديد أول ما يسجّل، وبيلعبه بإيده في شارع اللعبة نفسه.
// الحاجات مرصوصة في الشارع من الأول، وكل ما حاجة توصل قدام المستر الوقت بيقف لحد ما الطالب يعمل الحركة الصح.
// مفيش محاولات بتضيع، ومفيش حاجة بتتبعت للسيرفر. هنا المنطق بس؛ الكلام والرسم في ui/Tutorial.tsx.

export type Gesture = 'left' | 'right' | 'up' | 'down'
export type Lesson = 'hello' | 'lanes' | 'coins' | 'jump' | 'slide' | 'question' | 'gift' | 'done'

export interface TutorialHud {
  lesson: Lesson
  /** كلام الدرس باين */
  tip: boolean
  /** الوقت واقف مستني الحركة دي (side = يمين أو شمال) */
  hand: Gesture | 'side' | null
  /** لسه عامل الحركة صح */
  bravo: boolean
  /** عدد الحركات الغلط والوقت واقف (الكلام بينبّه تاني مع كل واحدة) */
  miss: number
}

const ORDER: Lesson[] = ['hello', 'lanes', 'coins', 'jump', 'slide', 'question', 'gift', 'done']

// أهدى شوية من أول الجولة الحقيقية (1.15)
export const TUTORIAL_SPEED = 0.9
const HELLO_SECONDS = 3.3
const GIFT_SECONDS = 5.5
const BRAVO_SECONDS = 1
// لو الطالب واقف في الحارة الصح من نفسه: وقفة قصيرة يلحق يقرا فيها
const READ_SECONDS = 1.5
// الوقت بيقف ويرجع بالتدريج (ثواني)
const BRAKE = 0.22
const RELEASE = 0.12
// النطة والزحلقة بياخدوا حوالي 9.5 وحدة: قبل الوقفة بالمسافة دي ما بنقبلش حركة تخليه في الهوا وقت ما يوصل
const AIR = 11

/** حارة العربية والعملات (النص) وحارة علامة السؤال (اليمين) */
export const MID_LANE = 1
export const ICON_LANE = 2

/** z = مكان الحاجة في أول الديمو (المستر عند صفر)، stop = لما توصل هنا الوقت بيقف، end = لما تعدّي هنا الدرس بيخلص */
interface Stop {
  z: number
  stop: number
  end: number
}
export const STOPS: Record<'lanes' | 'coins' | 'jump' | 'slide' | 'question', Stop> = {
  lanes: { z: -52, stop: -8.5, end: 2.5 },
  coins: { z: -78, stop: -8, end: 11 },
  // النطة بتعدّي الصندوق لو بدأت وهو على بعد من 2.6 لـ 6.6، فالوقوف بيبدأ من 6.2 ويخلص عند 4.7 تقريبًا
  jump: { z: -114, stop: -6.2, end: 2.5 },
  slide: { z: -140, stop: -6.5, end: 2.5 },
  question: { z: -166, stop: -8, end: Infinity },
}

export class Tutorial {
  private at = 0
  /** ثواني حقيقية في الدرس الحالي */
  private clock = 0
  /** المسافة اللي الشارع مشيها من أول الديمو */
  private dist = 0
  /** سرعة الوقت: 1 عادي، 0 واقف */
  private slow = 1
  private hand: TutorialHud['hand'] = null
  private tip = true
  private read = 0
  private acted = false
  private bravo = 0
  private miss = 0

  get lesson(): Lesson {
    return ORDER[this.at]
  }

  private get place(): Stop | null {
    const l = this.lesson
    return l === 'hello' || l === 'gift' || l === 'done' ? null : STOPS[l]
  }

  private next(): void {
    this.at = Math.min(ORDER.length - 1, this.at + 1)
    this.clock = 0
    this.read = 0
    this.hand = null
    this.acted = false
    this.tip = this.place === null
  }

  /** الحركة اللي لسه ناقصة في الدرس ده */
  private need(lane: number): TutorialHud['hand'] {
    switch (this.lesson) {
      case 'lanes':
        return lane === MID_LANE ? 'side' : null
      case 'coins':
        return lane < MID_LANE ? 'right' : lane > MID_LANE ? 'left' : null
      case 'jump':
        return this.acted ? null : 'up'
      case 'slide':
        return this.acted ? null : 'down'
      case 'question':
        return lane < ICON_LANE ? 'right' : null
      default:
        return null
    }
  }

  /** بتتنادى كل فريم قبل حركة اللعبة، وبترجّع سرعة الوقت. settled = المستر وصل لحارته (مش لسه بيتنقل) */
  tick(dt: number, lane: number, settled: boolean): number {
    this.clock += dt
    this.bravo = Math.max(0, this.bravo - dt)
    let hold = this.lesson === 'done'
    if (this.lesson === 'hello' && this.clock >= HELLO_SECONDS) this.next()
    else if (this.lesson === 'gift' && this.clock >= GIFT_SECONDS) this.next()
    const p = this.place
    if (p) {
      const z = p.z + this.dist
      if (z > p.end) this.next()
      else if (z > p.stop) {
        // النط والزحلقة مالهمش دعوة بالحارة، فمش بنستنى المستر يوصلها
        const need = settled || this.lesson === 'jump' || this.lesson === 'slide' ? this.need(lane) : null
        if (need) {
          this.hand = need
          this.tip = true
        } else if (settled && !this.acted && !this.hand) {
          // عمل المطلوب من نفسه قبل ما نقوله
          if (this.lesson === 'lanes') {
            this.acted = true
            this.bravo = BRAVO_SECONDS
          } else {
            this.tip = true
            this.read += dt
            hold = this.read < READ_SECONDS
            if (!hold) this.acted = true
          }
        }
        if (this.hand) hold = true
      }
    }
    this.slow = hold ? Math.max(0, this.slow - dt / BRAKE) : Math.min(1, this.slow + dt / RELEASE)
    return this.slow
  }

  /** الشارع اتحرك (نفس المسافة اللي الحاجات اتحركتها) */
  moved(dz: number): void {
    this.dist += dz
  }

  /** الحركة دي مسموحة دلوقتي؟ والوقت واقف: المطلوبة بس، وأول ما تتعمل الوقت يرجع يمشي */
  allow(g: Gesture, lane: number): boolean {
    const l = this.lesson
    const sideways = g === 'left' || g === 'right'
    if (l === 'done') return false
    if (this.hand) {
      const ok = this.hand === 'side' ? sideways : g === this.hand
      if (!ok) {
        this.miss += 1
        return false
      }
      this.hand = null
      this.acted = true
      // العملات وعلامة السؤال: الكلام يفضل باين وهو رايح ياخدهم
      if (l !== 'coins' && l !== 'question') {
        this.tip = false
        this.bravo = BRAVO_SECONDS
      }
      return true
    }
    const to = lane + (g === 'left' ? -1 : g === 'right' ? 1 : 0)
    // في الديمو مفيش خبط في حافة الطريق
    if (to < 0 || to > 2) return false
    const p = this.place
    if (!p) return true
    const z = p.z + this.dist
    switch (l) {
      case 'lanes':
        // ما يرجعش على العربية وهي جنبه
        return !(sideways && to === MID_LANE && z > p.stop)
      case 'coins':
      case 'question':
        // وصلت قدامه: يتحرك ناحيتها بس، عشان ما تفوتوش
        return !sideways || z <= p.stop || g === this.need(lane)
      default:
        // نط وزحلقة: مرة واحدة وفي وقتها
        return sideways || z < p.stop - AIR
    }
  }

  /** السؤال اتجاوب (صح أو غلط أو الوقت خلص): ندخل على الهدية */
  answered(): void {
    while (this.lesson !== 'gift') this.next()
  }

  hud(): TutorialHud {
    return { lesson: this.lesson, tip: this.tip, hand: this.hand, bravo: this.bravo > 0, miss: this.miss }
  }
}
