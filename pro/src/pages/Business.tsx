import { BusinessForm } from '../components/BusinessForm'
import { SiretStatus } from '../components/SiretStatus'
import { ProError, updateBusiness } from '../lib/api'
import { supabase } from '../lib/supabase'
import type { Business } from '../lib/types'
import ui from '../styles/ui.module.css'

/** Réglages : la fiche de l'entreprise et la déconnexion. */
export default function BusinessPage({ business, onChange }: { business: Business; onChange: (b: Business) => void }) {
  return (
    <>
      <div className={ui.pageHead}>
        <div>
          <p className={ui.kicker}>Entreprise</p>
          <h1 className={ui.title}>{business.name}</h1>
          <p className={ui.lead}>Membre depuis le {new Date(business.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
        </div>
        <button type="button" className={ui.secondary} onClick={() => void supabase.auth.signOut()}>
          Se déconnecter
        </button>
      </div>
      {business.siret && business.siret_check && <SiretStatus check={business.siret_check} />}
      <div className={ui.card} style={{ maxWidth: 760 }}>
        <BusinessForm
          initial={{
            name: business.name,
            email: business.contact_email,
            phone: business.phone ?? '',
            website: business.website ?? '',
            siret: business.siret ?? '',
            address: business.address,
            city: business.city,
            lat: business.lat,
            lng: business.lng,
          }}
          submitLabel="Enregistrer"
          onSubmit={async (input) => {
            try {
              onChange(
                await updateBusiness(business.id, {
                  name: input.name,
                  contact_email: input.email,
                  phone: input.phone || null,
                  website: input.website || null,
                  siret: input.siret || null,
                  address: input.address ?? '',
                  city: input.city ?? '',
                  lat: input.lat ?? null,
                  lng: input.lng ?? null,
                }),
              )
            } catch (err) {
              throw new Error(err instanceof ProError ? err.message : 'Enregistrement impossible.')
            }
          }}
        />
      </div>
    </>
  )
}
