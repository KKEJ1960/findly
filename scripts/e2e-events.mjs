// Tests de la logique « Sortir » (sans réseau) : transformation des événements OpenAgenda
// et notifications.   node scripts/e2e-events.mjs
const logic = await import('../supabase/functions/events-sync/logic.ts')
const push = await import('../supabase/functions/send-push/messages.ts')

let ok = 0
let ko = 0
const check = (cond, label, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${label}${extra ? ` — ${extra}` : ''}`)
  cond ? ok++ : ko++
}

const NOW = Date.parse('2026-11-20T10:00:00Z')
const iso = (h) => new Date(NOW + h * 3_600_000).toISOString()

const sample = {
  uid: 123,
  title: { fr: 'Concert de jazz au parc' },
  description: { fr: 'Un  concert   gratuit en plein air.' },
  conditions: { fr: 'Entrée libre' },
  keywords: { fr: ['jazz', 'musique'] },
  timings: [
    { begin: iso(-30), end: iso(-28) }, // passé
    { begin: iso(48), end: iso(50) },
    { begin: iso(8), end: iso(10) },
  ],
  location: { latitude: 48.86, longitude: 2.34, name: 'Parc Monceau', address: '35 Bd de Courcelles', city: 'Paris' },
  image: { base: 'https://cdn.openagenda.com/main/', filename: 'full.jpg', variants: [{ type: 'base', filename: 'base.jpg' }] },
  imageCredits: '© Ville',
  canonicalUrl: 'https://openagenda.com/x/events/123',
  rights: { licensor: { name: 'Ville de Paris', url: 'https://paris.fr' } },
  updatedAt: '2026-11-19T08:00:00.000Z',
  status: 1,
}

const row = logic.fromOpenAgenda(sample, NOW)
check(row !== null, 'événement OpenAgenda transformé')
check(row.starts_at === iso(8) && row.ends_at === iso(10), 'prochain créneau choisi (pas le passé, le plus proche)')
check(row.slots.length === 2 && row.slots[1][0] === iso(48), 'créneaux suivants gardés pour les événements récurrents')
check(row.category === 'music', 'catégorie devinée : musique', row.category)
check(row.is_free === true, '« Entrée libre » → gratuit')
check(row.summary === 'Un concert gratuit en plein air.', 'espaces nettoyés')
check(row.image_url === 'https://cdn.openagenda.com/main/base.jpg', 'image en taille moyenne')
check(row.licensor === 'Ville de Paris' && row.source_updated_at === '2026-11-19T08:00:00.000Z', 'attribution (source + date de mise à jour)')
check(row.venue === 'Parc Monceau' && row.city === 'Paris', 'lieu et ville')

check(logic.fromOpenAgenda({ ...sample, attendanceMode: 2 }, NOW) === null, 'événement en ligne uniquement ignoré')
check(logic.fromOpenAgenda({ ...sample, location: {} }, NOW) === null, 'sans position : ignoré')
check(logic.fromOpenAgenda({ ...sample, rights: undefined }, NOW) === null, 'sans organisation à citer (licence) : ignoré')
check(
  ['Test Villeurbanne', 'test-mapado-sync', 'fcbb2026test2', 'TEST Loiret - Tourinsoft', 'Test synchro'].every(logic.isTestAgenda) &&
    !['Ville de Paris', 'Contest de danse', 'Attestation', 'Bibliothèques de Toulouse'].some(logic.isTestAgenda),
  'agendas de test écartés, les vrais gardés',
)
check(logic.fromOpenAgenda({ ...sample, timings: [{ begin: iso(-5), end: iso(-4) }] }, NOW) === null, 'terminé : ignoré')
check(logic.fromOpenAgenda({ ...sample, timings: [{ begin: iso(24 * 40), end: iso(24 * 40 + 2) }] }, NOW) === null, 'au-delà de 31 jours : ignoré')
check(logic.fromOpenAgenda({ ...sample, removed: true }, NOW) === null, 'retiré : ignoré (et supprimé)')

check(logic.guessCategory('Grande brocante du quartier') === 'market', 'brocante → marché')
check(logic.guessCategory('Exposition photo') === 'culture', 'exposition → culture')
check(logic.guessCategory('Atelier pour les enfants') === 'family', 'atelier enfants → famille')
check(logic.guessCategory('Réunion publique') === 'other', 'sinon → autre')
check(logic.guessCategory('Living Being IV - Vincent Peirani Quintet') === 'music', '« Vincent » n’est pas du vin : musique')
check(logic.guessCategory('Visite du château de Vincennes') !== 'food', '« Vincennes » n’est pas du vin')
check(logic.guessCategory('L’Avare', 'théâtre') === 'culture', 'mots-clés de l’organisateur utilisés après le titre')
check(logic.guessCategory('Battle hip hop') === 'music', 'hip-hop → musique')
check(logic.guessCategory('Atelier dès 6 ans') === 'family', '« dès 6 ans » → famille')
check(logic.isProfessional('Forum recrutement industrie', '') && logic.isProfessional('Micro-entreprise : les clés pour démarrer', ''), 'événements pro écartés (recrutement, entreprise)')
check(logic.isProfessional('Découverte de l’offre à destination des relais', ''), 'visites pour les relais (pros) écartées')
check(!logic.isProfessional('Concert de Noël', 'Musique et chant choral'), 'un concert n’est pas un événement pro')
check(
  ['L’impact de l’IA dans les Deals de private equity en 2026', 'Séminaire - Visualisation de données de santé', 'Conférence en ligne - Histoire de la pensée économique',
    'Atelier SENIORS 360 (réservé aux inscrits à l’agence de Trappes)', 'Petit-déjeuner employeurs : le handicap invisible', 'Comptable fournisseurs : des opportunités en CDI'].every((t) => logic.isProfessional(t, '')),
  'finance, séminaires, en ligne, réservé aux inscrits, offres d’emploi : écartés',
)
check(
  !['Conférence sur la photographie', 'Masterclass café - COLADA', 'Vannerie découverte (stage court)', 'Rencontre d’échecs à La parenthèse', 'GET IN STEP x CRITICAL : MEFJUS b2b KASRA', 'Les candidats du loto'.replace('candidats', 'gagnants')].some((t) => logic.isProfessional(t, '')),
  'conférences publiques, masterclass, stages de loisirs, soirées : gardés',
)
check(logic.fromOpenAgenda({ ...sample, title: { fr: 'SQY Business Day' } }, NOW) === null, 'événement pro : ignoré pendant la synchronisation')
check(logic.guessFree('Tarif : 12 €') === false && logic.guessFree(null) === null, 'payant / inconnu')

// Notifications
const names = new Map([['u1', 'Alex Martin'], ['u2', 'Bianca Durand']])
const invite = { id: 'i1', event_id: 'e1', from_id: 'u1', to_id: 'u2', status: 'pending', title: 'Concert de jazz', starts_at: '2026-11-20T19:30:00Z' }
const [m1] = push.buildMessages({ type: 'INSERT', table: 'event_invites', record: invite, old_record: null }, names)
check(m1.recipientId === 'u2' && m1.title === 'Alex te propose une sortie' && m1.url === '/sortir/e1?invitation=i1', 'invitation → notification à l’invité', m1.body)
const [m2] = push.buildMessages({ type: 'UPDATE', table: 'event_invites', record: { ...invite, status: 'going' }, old_record: null }, names)
check(m2.recipientId === 'u1' && m2.title === 'Bianca vient avec toi !', '« J’y vais » → notification à celui qui invite')
check(push.buildMessages({ type: 'UPDATE', table: 'event_invites', record: { ...invite, status: 'declined' }, old_record: null }, names).length === 0, 'un refus ne notifie personne')
const match = { user_id: 'u1', event_id: 'e2', place_id: 'p1', place_name: 'Chez Mamie', title: 'Fête des voisins', starts_at: '2026-11-21T16:00:00Z' }
const [m3] = push.buildMessages({ type: 'INSERT', table: 'event_matches', record: match, old_record: null }, names)
check(m3.title === 'Ça bouge à Chez Mamie' && m3.setting === 'notify_events' && m3.url === '/sortir/e2', 'événement près d’un fanion', m3.body)
const [m4] = push.buildMessages({ type: 'INSERT', table: 'event_matches', record: { ...match, sponsored: true }, old_record: null }, names)
check(m4.title === 'Sponsorisé · près de Chez Mamie', 'annonce payée : « Sponsorisé » dans la notification', m4.title)
check(!push.shouldSend(m3, { notify_events: false }) && push.shouldSend(m3, {}), 'réglage « Événements près de mes lieux » respecté')
check(push.whenText('2026-11-20T19:30:00Z', new Date('2026-11-20T10:00:00Z')) === 'ce soir 20:30', 'heure de Paris : « ce soir 20:30 »', push.whenText('2026-11-20T19:30:00Z', new Date('2026-11-20T10:00:00Z')))
check(push.whenText('2026-11-21T09:00:00Z', new Date('2026-11-20T10:00:00Z')) === 'demain 10:00', '« demain 10:00 »')

console.log(`\n${ok}/${ok + ko} vérifications réussies`)
process.exit(ko ? 1 : 0)
