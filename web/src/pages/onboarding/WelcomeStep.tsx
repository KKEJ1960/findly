import type { Ref } from 'react'
import { Link } from 'react-router'
import { ArrowRightIcon } from '../../components/icons'
import { Demo } from './Demo'
import styles from './Onboarding.module.css'
import { Scene } from './Scene'

type Props = { headingRef: Ref<HTMLHeadingElement>; onNext: () => void }

/** Étape 1 : scène d'affiche, accroche, mini-démo animée. */
export function WelcomeStep({ headingRef, onNext }: Props) {
  return (
    <>
      <div className={`${styles.enter} ${styles.welcomeScene}`}>
        <Scene />
      </div>

      <div className={styles.welcomeBody}>
        <div className={`${styles.enter} ${styles.delay1}`}>
          <h1 ref={headingRef} tabIndex={-1} className={styles.posterTitle}>
            Ton pote est quelque part dans la{' '}
            <span className={styles.underlined}>
              foule
              <svg className={styles.scribble} viewBox="0 0 90 12" preserveAspectRatio="none" aria-hidden="true">
                <path pathLength={1} d="M3 8.5c9-3.2 17-4.1 26-2.6 7 1.1 12 2.9 21 1.7 9.5-1.3 18-4.6 37-3.4" />
              </svg>
            </span>{' '}
            ?
          </h1>
          <p className={styles.lead}>Findly vous aide à vous retrouver. Seulement s’il est d’accord.</p>
        </div>

        <div className={`${styles.enter} ${styles.delay2}`}>
          <Demo />
        </div>
      </div>

      <div className={`${styles.actions} ${styles.enter} ${styles.delay3}`}>
        <button type="button" className={styles.primary} onClick={onNext}>
          C’est parti
          <ArrowRightIcon size={20} className={styles.arrow} />
        </button>
        <Link to="/connexion" className={styles.link}>
          J’ai déjà un compte
        </Link>
      </div>
    </>
  )
}
