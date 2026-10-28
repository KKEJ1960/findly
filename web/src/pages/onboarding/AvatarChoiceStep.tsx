import type { Ref } from 'react'
import { BrushIcon, DiceIcon } from '../../components/icons'
import styles from './Onboarding.module.css'

type Props = {
  headingRef: Ref<HTMLHeadingElement>
  /** Étape où reprendre le parcours guidé interrompu (1 à 9), ou null. */
  resumeStep: number | null
  /** Le parcours guidé a été mené jusqu'au récapitulatif. */
  resumeAtSummary: boolean
  onSurprise: () => void
  onGuided: () => void
}

/** Étape 2, avant le formulaire : comment créer son avatar. */
export function AvatarChoiceStep({ headingRef, resumeStep, resumeAtSummary, onSurprise, onGuided }: Props) {
  const guidedHint = resumeAtSummary
    ? 'Reprendre au récapitulatif'
    : resumeStep !== null
      ? `Reprendre à l’étape ${resumeStep} sur 9`
      : 'Teint, coiffure, tenue… étape par étape'

  return (
    <div className={styles.body}>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
        Ton avatar
      </h1>
      <p className={styles.lead}>C’est lui que tes potes verront quand tu les cherches.</p>
      <div className={styles.choiceCards}>
        <button type="button" className={styles.choiceCard} onClick={onSurprise}>
          <span className={styles.choiceIcon}>
            <DiceIcon size={30} />
          </span>
          <span className={styles.choiceTitle}>Surprends-moi</span>
          <span className={styles.choiceHint}>Un avatar au hasard, que tu peux personnaliser</span>
        </button>
        <button type="button" className={styles.choiceCard} onClick={onGuided}>
          <span className={styles.choiceIcon}>
            <BrushIcon size={30} />
          </span>
          <span className={styles.choiceTitle}>Je le crée moi-même</span>
          <span className={styles.choiceHint}>{guidedHint}</span>
        </button>
      </div>
    </div>
  )
}
