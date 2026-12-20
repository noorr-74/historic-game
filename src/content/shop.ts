// المحل: حاجات شكلية بس بالعملات (مالهاش دعوة بالنقاط ولا الترتيب).
// الأسعار لازم تطابق hg_shop_price في supabase/schema.sql (السيرفر هو اللي بيخصم).
// الأسعار محسوبة على متوسط حوالي 150 عملة في الجولة: أرخص حاجة بعد ~3 جولات، وأغلى حاجة بعد ~30.

export type Slot = 'fez' | 'trail' | 'frame'

export interface ShopItem {
  id: string
  slot: Slot
  name: string
  price: number
  /** لون العرض في المحل (والطربوش نفسه) */
  color: string
}

export const SLOTS: Array<{ slot: Slot; title: string; hint: string }> = [
  { slot: 'fez', title: 'طربوش المستر', hint: 'بيلبسه وهو بيجري' },
  { slot: 'trail', title: 'أثر وراه', hint: 'بيطلع ورا رجليه وهو بيجري' },
  { slot: 'frame', title: 'إطار صورتك', hint: 'زمايلك بيشوفوه في الترتيب' },
]

export const SHOP: ShopItem[] = [
  { id: 'fez-red', slot: 'fez', name: 'طربوش أحمر', price: 400, color: '#b3202c' },
  { id: 'fez-black', slot: 'fez', name: 'طربوش أسود', price: 800, color: '#2a2a2e' },
  { id: 'fez-green', slot: 'fez', name: 'طربوش أخضر بنجمة', price: 1500, color: '#1f7a3e' },
  { id: 'fez-gold', slot: 'fez', name: 'طربوش دهبي', price: 3000, color: '#e0a92a' },
  { id: 'trail-dust', slot: 'trail', name: 'تراب دهبي', price: 600, color: '#f2c24b' },
  { id: 'trail-stars', slot: 'trail', name: 'نجوم', price: 1500, color: '#ffe680' },
  { id: 'trail-papyrus', slot: 'trail', name: 'ورق بردي طاير', price: 2500, color: '#e8d6a0' },
  { id: 'frame-silver', slot: 'frame', name: 'إطار فضي', price: 1000, color: '#c9d1d9' },
  { id: 'frame-gold', slot: 'frame', name: 'إطار دهبي', price: 3000, color: '#f2b429' },
  { id: 'frame-pharaoh', slot: 'frame', name: 'إطار فرعوني', price: 4500, color: '#1aa3a3' },
]

export const shopItem = (id: string | null | undefined): ShopItem | undefined => SHOP.find((i) => i.id === id)

export type Equipped = Partial<Record<Slot, string>>
