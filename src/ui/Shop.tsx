// صفحة المحل: الطالب بيشتري بعملاته حاجات شكلية (طربوش، أثر، إطار) ويلبسها أو يقلعها.
import { useEffect, useState } from 'react'
import * as backend from '../backend'
import type { Account } from '../backend'
import { SHOP, SLOTS, type ShopItem } from '../content/shop'
import * as audio from '../audio'

const num = (n: number): string => n.toLocaleString('en-US')
const COIN_URL = `${import.meta.env.BASE_URL}assets/cairo/coin.webp`

/** شكل الصنف في الكارت */
function Preview(props: { item: ShopItem }) {
  const { item } = props
  if (item.slot === 'fez') {
    return (
      <span className="pv-fez" style={{ ['--c' as string]: item.color }}>
        <span className="pv-fez-tassel" />
        {item.id === 'fez-green' && <span className="pv-fez-star">★</span>}
      </span>
    )
  }
  if (item.slot === 'trail') {
    const glyph = item.id === 'trail-stars' ? '★' : item.id === 'trail-papyrus' ? '📜' : '✦'
    return (
      <span className="pv-trail" style={{ color: item.color }}>
        {glyph}
        <span>{glyph}</span>
        <span>{glyph}</span>
      </span>
    )
  }
  return <img className="pv-frame" src={`${import.meta.env.BASE_URL}assets/shop/${item.id}.webp`} alt="" draggable={false} />
}

export function Shop(props: { acct: Account; onBack(): void; onChange(a: Account): void }) {
  const { acct } = props
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  // الرسالة بتختفي لوحدها
  useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), 2500)
    return () => window.clearTimeout(t)
  }, [msg])

  const act = (id: string, run: () => Promise<Account>, ok?: string) => {
    if (busy) return
    setBusy(id)
    setMsg(null)
    run()
      .then((a) => {
        props.onChange(a)
        if (ok) {
          setMsg(ok)
          audio.play('reward')
        }
      })
      .catch((e: unknown) => {
        const m = e instanceof Error ? e.message : ''
        setMsg(m.includes('not_enough') ? 'العملات مش كفاية' : 'النت فاصل.. جرّب تاني')
      })
      .finally(() => setBusy(null))
  }

  return (
    <div className="page shop">
      <div className="page-head">
        <button className="back" onClick={props.onBack}>
          رجوع
        </button>
        <h2>المحل</h2>
      </div>
      <div className="shop-wallet">
        معاك
        <img className="coin-ico" src={COIN_URL} alt="" draggable={false} />
        <b>{num(acct.coins)}</b>
        عملة
      </div>
      <div className="page-body">
        <p className="shop-note">العملات اللي بتلمّها في الجري بتتجمع هنا. الحاجات دي شكل بس، مالهاش دعوة بالنقاط.</p>
        {SLOTS.map((sl) => (
          <section key={sl.slot} className="shop-sec">
            <h3>
              {sl.title} <small>{sl.hint}</small>
            </h3>
            <div className="shop-grid">
              {SHOP.filter((i) => i.slot === sl.slot).map((item) => {
                const owned = acct.owned.includes(item.id)
                const worn = acct.equipped[item.slot] === item.id
                const short = item.price - acct.coins
                return (
                  <div key={item.id} className={'shop-item' + (worn ? ' worn' : '')}>
                    <div className="shop-pv">
                      <Preview item={item} />
                    </div>
                    <div className="shop-name">{item.name}</div>
                    {worn ? (
                      <button
                        className="secondary"
                        disabled={!!busy}
                        onClick={() => act(item.id, () => backend.equip(item.slot, null))}
                      >
                        ✓ لابسه • اقلع
                      </button>
                    ) : owned ? (
                      <button disabled={!!busy} onClick={() => act(item.id, () => backend.equip(item.slot, item.id))}>
                        البس
                      </button>
                    ) : (
                      <button
                        className="buy"
                        disabled={!!busy || short > 0}
                        onClick={() => act(item.id, () => backend.buy(item.id), `اشتريت ${item.name} ولبسته!`)}
                      >
                        <img className="coin-ico" src={COIN_URL} alt="" draggable={false} /> {num(item.price)}
                      </button>
                    )}
                    {!owned && short > 0 && <div className="shop-short">ناقصك {num(short)}</div>}
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {msg && <div className="shop-msg">{msg}</div>}
    </div>
  )
}
