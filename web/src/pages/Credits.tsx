import { PageHeader } from '../components/PageHeader'
import ui from './ui.module.css'

const CREDITS = [
  {
    name: 'Avataaars',
    author: 'Pablo Stanley',
    license: 'Libre pour un usage personnel et commercial',
    url: 'https://avataaars.com/',
  },
  {
    name: 'DiceBear',
    author: 'Florian Körner et contributeurs',
    license: 'Licence MIT',
    url: 'https://www.dicebear.com/',
  },
]

// Carte et itinéraires : attributions exigées par les fournisseurs (aussi affichées sur la carte).
const MAP_CREDITS = [
  {
    name: '© OpenStreetMap',
    author: 'Contributeurs OpenStreetMap',
    license: 'Données sous licence ODbL',
    url: 'https://www.openstreetmap.org/copyright',
  },
  {
    name: 'OpenFreeMap',
    author: 'Fond de carte (tuiles vectorielles OpenMapTiles)',
    license: 'Service gratuit, sans clé',
    url: 'https://openfreemap.org',
  },
  {
    name: 'openrouteservice',
    author: 'HeiGIT',
    license: 'Itinéraires à pied, à vélo, en voiture et nom des villes',
    url: 'https://openrouteservice.org',
  },
  {
    name: 'Île-de-France Mobilités',
    author: 'Calculateur d’itinéraires (portail PRIM)',
    license: 'Licence Mobilités',
    url: 'https://prim.iledefrance-mobilites.fr',
  },
  {
    name: 'MapLibre GL JS',
    author: 'MapLibre',
    license: 'Licence BSD-3-Clause',
    url: 'https://maplibre.org',
  },
  {
    name: 'Cloudinary',
    author: 'Hébergement privé des photos de tes lieux',
    license: 'Photos visibles seulement par toi et les amis à qui tu partages le lieu',
    url: 'https://cloudinary.com',
  },
]

type Credit = (typeof CREDITS)[number]

function CreditList({ credits }: { credits: Credit[] }) {
  return (
    <ul className={ui.list}>
      {credits.map((credit) => (
        <li key={credit.name} className={ui.row}>
          <span className={ui.rowText}>
            <span className={ui.rowTitle}>{credit.name}</span>
            <span className={ui.rowMeta}>
              {credit.author} · {credit.license}
            </span>
          </span>
          <a href={credit.url} className={ui.secondary} target="_blank" rel="noreferrer noopener">
            Site
          </a>
        </li>
      ))}
    </ul>
  )
}

/** /credits : auteurs et licences des éléments utilisés dans Findly. */
export default function Credits() {
  return (
    <div className={ui.page}>
      <PageHeader title="Crédits" backTo="/parametres" />
      <main className={ui.content}>
        <p className={ui.muted}>Les avatars de Findly sont créés avec ces outils libres. Merci à leurs auteurs.</p>
        <CreditList credits={CREDITS} />
        <p className={ui.muted}>Carte et itinéraires :</p>
        <CreditList credits={MAP_CREDITS} />
      </main>
    </div>
  )
}
