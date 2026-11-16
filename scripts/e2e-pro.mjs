// Tests de Findly Pro sans réseau : client Stripe (encodage, signature des webhooks).
//   node scripts/e2e-pro.mjs
import { createHmac } from 'node:crypto'
const s = await import('../supabase/functions/pro/stripe.ts')

let ok = 0
let ko = 0
const check = (cond, label, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${label}${extra ? ` — ${extra}` : ''}`)
  cond ? ok++ : ko++
}

const form = s.formEncode({
  mode: 'payment',
  line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: 900, product_data: { name: 'Findly · Découverte' } } }],
  metadata: { business_id: 'b1', event_id: 'e1' },
  skip: null,
}).toString()
check(form.includes('line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=900'), 'encodage Stripe des listes et objets imbriqués')
check(form.includes('metadata%5Bevent_id%5D=e1') && !form.includes('skip'), 'métadonnées encodées, valeurs vides ignorées')

const secret = 'whsec_test'
const payload = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' })
const now = Date.now()
const t = Math.floor(now / 1000)
const sig = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')
check(await s.verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret, now), 'webhook signé par Stripe : accepté')
check(!(await s.verifyStripeSignature(payload, `t=${t},v1=${'0'.repeat(64)}`, secret, now)), 'mauvaise signature : refusé')
check(!(await s.verifyStripeSignature(payload.replace('evt_1', 'evt_2'), `t=${t},v1=${sig}`, secret, now)), 'message modifié : refusé')
check(!(await s.verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret, now + 10 * 60_000)), 'message rejoué 10 min plus tard : refusé')
check(!(await s.verifyStripeSignature(payload, null, secret, now)), 'sans signature : refusé')

const p1 = s.subscriptionPeriod({ current_period_start: 1700000000, current_period_end: 1702592000 })
const p2 = s.subscriptionPeriod({ items: { data: [{ current_period_start: 1700000000, current_period_end: 1702592000 }] } })
check(p1.start === p2.start && p1.end === '2023-12-14T22:13:20.000Z', 'période d’abonnement (ancienne et nouvelle API Stripe)')

console.log(`\n${ok}/${ok + ko} vérifications réussies`)
process.exit(ko ? 1 : 0)
