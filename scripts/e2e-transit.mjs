// Tests des transports sans réseau : arrêts exacts, entrées de station, repères de la carte.
//   node scripts/e2e-transit.mjs
const logic = await import('../supabase/functions/route/logic.ts')
const transit = await import('../web/src/lib/transit.ts')

let ok = 0
let ko = 0
const check = (cond, label, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${label}${extra ? ` — ${extra}` : ''}`)
  cond ? ok++ : ko++
}

// Réponse type du réseau (Navitia / IDFM) : marche → bus 18 → marche (avec entrée) → RER A → marche.
const sp = (id, name, lat, lon) => ({ id, name, embedded_type: 'stop_point', stop_point: { id, name, coord: { lat: String(lat), lon: String(lon) } } })
const json = {
  journeys: [{
    type: 'best', duration: 2400, nb_transfers: 1,
    departure_date_time: '20261116T140000', arrival_date_time: '20261116T144000',
    sections: [
      { type: 'street_network', duration: 240, from: { name: 'Départ' }, to: sp('stop_point:IDFM:1', 'Mairie de Poissy', 48.9291, 2.0457), geojson: { coordinates: [[2.04, 48.93], [2.0457, 48.9291]], properties: [{ length: 320 }] } },
      { type: 'public_transport', duration: 600, from: sp('stop_point:IDFM:1', 'Mairie de Poissy', 48.9291, 2.0457), to: sp('stop_point:IDFM:2', 'Gare de Poissy', 48.9327, 2.0459),
        departure_date_time: '20261116T140500', arrival_date_time: '20261116T141500', stop_date_times: [{}, {}, {}, {}],
        display_informations: { commercial_mode: 'Bus', code: '18', color: '00814F', text_color: 'FFFFFF', direction: 'Saint-Germain-en-Laye (Gare)' },
        geojson: { coordinates: [[2.0457, 48.9291], [2.0459, 48.9327]] } },
      { type: 'transfer', duration: 180, from: sp('stop_point:IDFM:2', 'Gare de Poissy', 48.9327, 2.0459), to: sp('stop_point:IDFM:3', 'Poissy', 48.9330, 2.0462),
        path: [{ length: 40, name: 'Place de la République' }, { length: 20, name: '', vias: [{ access_point: { name: 'Accès 1 - Place de la République', coord: { lat: '48.9329', lon: '2.0460' } }, is_entrance: true }] }],
        geojson: { coordinates: [[2.0459, 48.9327], [2.0462, 48.933]], properties: [{ length: 60 }] } },
      { type: 'public_transport', duration: 1200, from: sp('stop_point:IDFM:3', 'Poissy', 48.9330, 2.0462), to: sp('stop_point:IDFM:4', 'La Défense', 48.8919, 2.2389),
        departure_date_time: '20261116T142000', arrival_date_time: '20261116T144000', stop_date_times: [{}, {}, {}],
        display_informations: { commercial_mode: 'RER', code: 'A', color: 'E3051C', text_color: 'FFFFFF', direction: 'Boissy-Saint-Léger' },
        geojson: { coordinates: [[2.0462, 48.933], [2.2389, 48.8919]] } },
    ],
  }],
}
const r = logic.parsePrimJourneys(json)
const legs = r.transit.plan.legs
const rides = legs.filter((l) => l.kind === 'ride')
check(rides[0].from.coord?.lat === 48.9291 && rides[0].from.coord?.lng === 2.0457, 'position exacte de l’arrêt de montée (poteau)', JSON.stringify(rides[0].from.coord))
check(rides[1].to.coord?.lat === 48.8919, 'position exacte de l’arrêt de descente')
const walkToRer = legs.find((l) => l.kind === 'walk' && l.entrance)
check(walkToRer?.entrance === 'Accès 1 - Place de la République', 'entrée de gare à prendre', walkToRer?.entrance)
check(walkToRer?.entranceCoord?.lat === 48.9329 && walkToRer?.entranceCoord?.lng === 2.046, 'position exacte de l’entrée de gare', JSON.stringify(walkToRer?.entranceCoord))

// L'arrêt proche de chez moi plutôt qu'un arrêt à 12 min à pied, sauf s'il fait arriver bien plus tard.
const trip = (type, walk, arrival) => ({
  type, arrival_date_time: arrival,
  sections: [{ type: 'street_network', duration: walk }, { type: 'public_transport', duration: 600 }],
})
const far = trip('best', 720, '20261116T144000')
check(logic.pickJourney([far, trip('less_fallback_walk', 120, '20261116T144500')]).type === 'less_fallback_walk', 'arrêt proche (2 min à pied, +5 min à l’arrivée) préféré à l’arrêt lointain (12 min)')
check(logic.pickJourney([far, trip('less_fallback_walk', 120, '20261116T152000')]).type === 'best', 'arrêt proche ignoré s’il fait arriver 40 min plus tard')
check(legs[0].kind === 'walk' && legs[0].toCoord?.lat === 48.9291, 'fin de la première marche = l’arrêt')
check(logic.coordOf({ coord: { lat: '0', lon: '0' } }) === null && logic.coordOf({}) === null, 'coordonnées absentes ou nulles ignorées')

const stops = transit.transitStops(r.transit.plan)
const roles = stops.map((s) => `${s.role}:${s.name}`)
check(roles.join(' | ') === 'board:Mairie de Poissy | transfer:Poissy | alight:La Défense', 'repères : Monte ici → Change ici → Descends ici', roles.join(' | '))
check(stops[1].line.label === 'RER A' && stops[1].direction === 'Boissy-Saint-Léger', 'à la correspondance : la ligne à prendre et sa direction')
const seg = transit.segmentStyles(r.transit.plan, r.geometry.length)
check(seg[1].color === '#00814F' && seg[3].color === '#E3051C' && seg[0].walk && seg[2].walk, 'tronçons colorés aux couleurs des lignes, marche en pointillés')

console.log(`\n${ok}/${ok + ko} vérifications réussies`)
process.exit(ko ? 1 : 0)
