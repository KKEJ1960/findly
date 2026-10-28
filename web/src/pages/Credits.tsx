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

/** /credits : auteurs et licences des éléments utilisés dans Findly. */
export default function Credits() {
  return (
    <div className={ui.page}>
      <PageHeader title="Crédits" backTo="/parametres" />
      <main className={ui.content}>
        <p className={ui.muted}>Les avatars de Findly sont créés avec ces outils libres. Merci à leurs auteurs.</p>
        <ul className={ui.list}>
          {CREDITS.map((credit) => (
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
      </main>
    </div>
  )
}
