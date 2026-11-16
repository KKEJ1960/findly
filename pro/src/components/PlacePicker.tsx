import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Map as MapLibre, Marker, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState } from 'react'
import { searchAddress, type Place } from '../lib/geo'
import styles from './PlacePicker.module.css'

// La carte dessine dans un « worker » : on lui indique où le trouver (sinon la carte reste vide).
setWorkerUrl(workerUrl)

type Props = {
  lat: number | null
  lng: number | null
  onPick: (place: Partial<Place> & { lat: number; lng: number }) => void
}

const PARIS = { lat: 48.8566, lng: 2.3522 }

/** Adresse + épingle à déplacer : c'est là que l'annonce apparaîtra dans Findly. */
export function PlacePicker({ lat, lng, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibre | null>(null)
  const marker = useRef<Marker | null>(null)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Place[]>([])

  useEffect(() => {
    if (!box.current) return
    const start = lat !== null && lng !== null ? { lat, lng } : PARIS
    const m = new MapLibre({
      container: box.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [start.lng, start.lat],
      zoom: lat !== null ? 16 : 11,
      attributionControl: { compact: true },
    })
    // La carte déplace l'élément extérieur ; la goutte (tournée) est à l'intérieur.
    const el = document.createElement('div')
    el.className = styles.pinWrap ?? ''
    const drop = document.createElement('div')
    drop.className = styles.pin ?? ''
    el.appendChild(drop)
    const mk = new Marker({ element: el, draggable: true, anchor: 'bottom' }).setLngLat([start.lng, start.lat])
    if (lat !== null) mk.addTo(m)
    mk.on('dragend', () => {
      const p = mk.getLngLat()
      onPickRef.current({ lat: p.lat, lng: p.lng })
    })
    m.on('click', (e) => {
      mk.setLngLat(e.lngLat).addTo(m)
      onPickRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng })
    })
    map.current = m
    marker.current = mk
    return () => m.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carte créée une fois
  }, [])

  // Recherche pendant la frappe (petit délai).
  useEffect(() => {
    if (query.trim().length < 3) {
      setResults([])
      return
    }
    const timer = setTimeout(() => {
      const c = map.current?.getCenter()
      searchAddress(query, c ? { lat: c.lat, lng: c.lng } : null)
        .then(setResults)
        .catch(() => setResults([]))
    }, 350)
    return () => clearTimeout(timer)
  }, [query])

  const choose = (p: Place) => {
    setQuery(p.label)
    setResults([])
    marker.current?.setLngLat([p.lng, p.lat]).addTo(map.current!)
    map.current?.flyTo({ center: [p.lng, p.lat], zoom: 17 })
    onPick(p)
  }

  return (
    <div className={styles.picker}>
      <div className={styles.search}>
        <input
          className={styles.input}
          value={query}
          placeholder="Adresse ou nom du lieu (ex. 12 rue de la Paix, Poissy)"
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Rechercher une adresse"
        />
        {results.length > 0 && (
          <ul className={styles.results}>
            {results.map((r) => (
              <li key={`${r.lat},${r.lng}`}>
                <button type="button" onClick={() => choose(r)}>
                  {r.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div ref={box} className={styles.map} />
      <p className={styles.hint}>Touche la carte ou fais glisser l’épingle pour la placer pile à l’entrée.</p>
    </div>
  )
}
