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

// ------------------------------------------------------------------ SIRET (réponse type de l'API Recherche d'entreprises)
const v = await import('../supabase/functions/pro/siret.ts')
const company = {
  siren: '443061841',
  nom_complet: 'LE PETIT BISTROT',
  nom_raison_sociale: 'SARL LE PETIT BISTROT',
  etat_administratif: 'A',
  siege: { siret: '44306184100047', adresse: '8 RUE DE LONDRES 75009 PARIS', etat_administratif: 'A', latitude: '48.8770', longitude: '2.3290', liste_enseignes: ['CHEZ MIMI'] },
  matching_etablissements: [],
}
const here = { lat: 48.8771, lng: 2.3291 }
check(v.assessSiret('44306184100047', { name: 'Le Petit Bistrot', ...here }, company).status === 'verified', 'SIRET réel au bon nom : vérifié')
check(v.assessSiret('44306184100047', { name: 'Chez Mimi', ...here }, company).status === 'verified', 'nom commercial (enseigne) accepté')
check(v.assessSiret('44306184100047', { name: 'Le Bar Test', ...here }, company).status === 'name_mismatch', 'nom sans rapport : signalé')
check(v.assessSiret('44306184100047', { name: 'Le Petit Bistrot', ...here }, { ...company, siege: { ...company.siege, etat_administratif: 'F' } }).status === 'closed', 'établissement fermé : signalé')
check(v.assessSiret('44306184100099', { name: 'Le Petit Bistrot', ...here }, company).status === 'not_found', 'SIRET d’un autre établissement : introuvable')
check(v.assessSiret('44306184100047', { name: 'X', ...here }, null).status === 'not_found', 'aucune entreprise : introuvable')
const far = v.assessSiret('44306184100047', { name: 'Le Petit Bistrot', lat: 45.76, lng: 4.83 }, company)
check(far.distance_m > 300000, 'distance entre adresse déclarée et officielle calculée', `${Math.round(far.distance_m / 1000)} km`)
const down = await v.checkSiret('44306184100047', { name: 'x', lat: null, lng: null }, async () => new Response('', { status: 503 }))
check(down.status === 'unavailable', 'annuaire injoignable : « en attente », jamais bloquant')

console.log(`\n${ok}/${ok + ko} vérifications réussies`)
process.exit(ko ? 1 : 0)
