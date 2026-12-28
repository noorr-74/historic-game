// كلام كل عالم: القاهرة لتانية بكالوريا، وميناء الإسكندرية 1798 لتالتة ثانوي (الفصل الأول: الحملة الفرنسية).
import type { Grade } from './grades'

export type World = 'cairo' | 'harbor'

export interface WorldText {
  /** لقطة الوصول */
  won: string
  /** «فاضلك 5 أسئلة ...» */
  left: string
  soon: string
  /** لقطة الإمساك (زوج عشوائي كل مرة): محمد علي يتشفى والمستر يعتذر بخفة دم */
  catch: Array<{ ali: string; teacher: string }>
  /** صيحات محمد علي وهو بيجري ورا المستر */
  edge: string[]
  /** كلام التدريب عن العوائق وعلامة السؤال */
  demo: { lanes: string; jump: string; slide: string; question: string; near: string; goal: string }
}

export const WORLD_TEXT: Record<World, WorldText> = {
  cairo: {
    won: '🏰 وصلت القلعة!',
    left: 'للقلعة',
    soon: '🔒 الوحدة التانية.. يوم السبت',
    catch: [
      { ali: 'قلت لك مفيش مفر يا مهيب! أنا اللي حكمت مصر!', teacher: 'حاضر يا باشا.. هراجع الدرس تاني!' },
      { ali: 'مين يقدر يوقف محمد علي يا مهيب؟! ولا حد!', teacher: 'أنا يا باشا.. بس مش دلوقتي!' },
    ],
    edge: ['استنى يا مهيب! مش هتفلت مني!', 'رايح فين يا مهيب؟! أنا وراك!', 'وقّف يا مهيب.. لسه الحساب!'],
    demo: {
      lanes: 'عشان تهرب من العربية',
      jump: 'عشان تنط من فوق الصناديق',
      slide: 'عشان تتزحلق من تحت المظلات',
      question: 'خُد كتاب السؤال',
      near: 'كل سؤال بيقرّبك من القلعة',
      goal: 'توصل القلعة',
    },
  },
  // محمد علي وصل مصر سنة 1801 مع القوات العثمانية اللي جت تخرّج الفرنسيين، ولسه ما حكمش (حكم من 1805)
  harbor: {
    won: '🏰 وصلت قلعة قايتباي!',
    left: 'لقلعة قايتباي',
    soon: '🔒 الفصل التاني.. قريب',
    catch: [
      { ali: 'أنا جاي أطلّع الفرنساوية.. لقيتك إنت قدامي!', teacher: 'طب خلّص معاهم الأول يا باشا!' },
      { ali: 'لسه ما حكمتش مصر.. بس مسكتك إنت يا مهيب!', teacher: 'حاضر.. هراجع الحملة من الأول!' },
    ],
    edge: ['استنى يا مهيب! مش هتفلت مني!', 'البحر جنبك وأنا وراك يا مهيب!', 'وقّف يا مهيب.. لسه الحساب!'],
    demo: {
      lanes: 'عشان تهرب من المدفع',
      jump: 'عشان تنط من فوق البراميل',
      slide: 'عشان تتزحلق من تحت الشبكة',
      question: 'خُد حجر رشيد',
      near: 'كل سؤال بيقرّبك من قلعة قايتباي',
      goal: 'توصل قلعة قايتباي',
    },
  },
}

const WORLD_OF: Record<Grade, World> = { bac2: 'cairo', sec3: 'harbor' }
// للتجربة بس: ?world=harbor بيفتح الميناء من غير ما نغيّر سنة الحساب
const forced = import.meta.env.DEV && new URLSearchParams(location.search).get('world') === 'harbor'
/** عالم الطالب من سنته. من غير حساب: القاهرة */
export const worldOf = (grade: Grade | undefined): World => (forced ? 'harbor' : WORLD_OF[grade ?? 'bac2'])
