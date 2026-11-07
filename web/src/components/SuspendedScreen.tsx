import ui from '../pages/ui.module.css'
import styles from '../pages/search.module.css'
import { supabase } from '../lib/supabase'

/** Compte suspendu par l'administration : rien d'autre n'est accessible. */
export function SuspendedScreen({ reason }: { reason: string | null }) {
  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>Ton compte est suspendu</h1>
      <p className={styles.text}>
        Plusieurs personnes ont signalé ce compte, et ces signalements ont été vérifiés. Tu ne peux plus utiliser Findly pour le moment.
      </p>
      {reason && <p className={styles.pill}>{reason}</p>}
      <p className={styles.text}>Tes positions n’ont jamais été partagées avec l’équipe de Findly.</p>
      <div className={styles.actions}>
        <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => void supabase.auth.signOut({ scope: 'local' })}>
          Se déconnecter
        </button>
      </div>
    </main>
  )
}
