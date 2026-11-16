import { BusinessForm } from '../components/BusinessForm'
import { createBusiness, ProError } from '../lib/api'
import type { Business } from '../lib/types'
import ui from '../styles/ui.module.css'

/** Première visite : la fiche de l'entreprise. */
export default function Onboarding({ email, onDone }: { email: string; onDone: (b: Business) => void }) {
  return (
    <main className={ui.main} style={{ maxWidth: 720 }}>
      <div className={ui.pageHead}>
        <div>
          <p className={ui.kicker}>Bienvenue sur Findly Pro</p>
          <h1 className={ui.title}>Présente ton entreprise</h1>
          <p className={ui.lead}>Ces infos apparaissent sous tes annonces. L’adresse sert de point de départ pour tes événements.</p>
        </div>
      </div>
      <div className={ui.card}>
        <BusinessForm
          initial={{ name: '', email, phone: '', website: '', siret: '', address: '', city: '', lat: null, lng: null }}
          submitLabel="Créer ma fiche"
          onSubmit={async (input) => {
            try {
              onDone(await createBusiness(input))
            } catch (err) {
              throw new Error(err instanceof ProError ? err.message : 'Création impossible. Vérifie les champs.')
            }
          }}
        />
      </div>
    </main>
  )
}
