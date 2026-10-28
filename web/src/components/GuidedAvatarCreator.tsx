import { useEffect, useMemo, useRef, useState } from 'react'
import type { GuidedProgress } from '../hooks/useGuidedAvatar'
import {
  CLOTHES_COLORS,
  CLOTHING,
  EYEBROWS,
  EYES,
  FACIAL_HAIR,
  FUN_COLORS,
  GLASSES,
  GRAPHICS,
  HAIR_FILTERS,
  HAIR_NATURAL,
  HEADWEAR_IDS,
  MOUTHS,
  SKIN_TONES,
  TOPS,
  colorLabel,
  optionLabel,
  renderAvatar,
  type AvatarConfig,
  type HairFilter,
  type Option,
} from '../lib/avatar'
import { ColorRow, OptionGrid } from './AvatarCreator'
import styles from './GuidedAvatarCreator.module.css'
import { ChevronLeftIcon, CloseIcon } from './icons'

type StepId = 'skin' | 'hair' | 'hairColor' | 'eyes' | 'eyebrows' | 'mouth' | 'beard' | 'outfit' | 'accessories'

/** Une catégorie par écran ; `keys` : ce que « Passer » remet à la valeur d'avant l'étape. */
const STEPS: { id: StepId; title: string; keys: (keyof AvatarConfig)[] }[] = [
  { id: 'skin', title: 'Teint', keys: ['skinColor'] },
  { id: 'hair', title: 'Coiffure', keys: ['top'] },
  { id: 'hairColor', title: 'Couleur des cheveux', keys: ['hairColor', 'hatColor'] },
  { id: 'eyes', title: 'Yeux', keys: ['eyes'] },
  { id: 'eyebrows', title: 'Sourcils', keys: ['eyebrows'] },
  { id: 'mouth', title: 'Bouche', keys: ['mouth'] },
  { id: 'beard', title: 'Barbe', keys: ['facialHair', 'facialHairColor'] },
  { id: 'outfit', title: 'Tenue', keys: ['clothing', 'clothesColor', 'clothingGraphic'] },
  { id: 'accessories', title: 'Accessoires', keys: ['accessories'] },
]

/** Ce qui a été choisi pour une étape, en toutes lettres (récapitulatif). */
function describe(step: StepId, c: AvatarConfig): string {
  switch (step) {
    case 'skin':
      return colorLabel(c.skinColor)
    case 'hair':
      return optionLabel(TOPS, c.top)
    case 'hairColor':
      if (HEADWEAR_IDS.has(c.top)) return `${colorLabel(c.hatColor)} (couvre-chef)`
      return c.top === 'none' ? 'Aucune (rasé)' : colorLabel(c.hairColor)
    case 'eyes':
      return optionLabel(EYES, c.eyes)
    case 'eyebrows':
      return optionLabel(EYEBROWS, c.eyebrows)
    case 'mouth':
      return optionLabel(MOUTHS, c.mouth)
    case 'beard':
      return c.facialHair === 'none'
        ? 'Aucune'
        : `${optionLabel(FACIAL_HAIR, c.facialHair)}, ${colorLabel(c.facialHairColor).toLowerCase()}`
    case 'outfit': {
      const motif = c.clothing === 'graphicShirt' ? `, motif ${optionLabel(GRAPHICS, c.clothingGraphic).toLowerCase()}` : ''
      return `${optionLabel(CLOTHING, c.clothing)}, ${colorLabel(c.clothesColor).toLowerCase()}${motif}`
    }
    case 'accessories':
      return optionLabel(GLASSES, c.accessories)
  }
}

type Props = {
  progress: GuidedProgress
  color: string
  /** Chaque changement (avatar ou étape) : le parent garde la progression. */
  onProgress: (progress: GuidedProgress) => void
  onDone: (config: AvatarConfig) => void
  /** Quitter en cours de route : la progression est gardée. */
  onQuit: () => void
}

/** Création guidée « de A à Z » : une catégorie par écran, puis un récapitulatif. */
export function GuidedAvatarCreator({ progress, color, onProgress, onDone, onQuit }: Props) {
  const { config, step } = progress
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Avatar à l'entrée de l'étape, pour « Passer ».
  const entry = useRef<AvatarConfig>(config)
  const lastStep = useRef(typeof step === 'number' ? step : STEPS.length - 1)
  // Avatar courant, lu par l'effet de changement d'étape sans en dépendre
  // (mis à jour avant lui : les effets s'exécutent dans l'ordre de déclaration).
  const configRef = useRef(config)
  useEffect(() => {
    configRef.current = config
  }, [config])
  const [hairFilter, setHairFilter] = useState<HairFilter>(() => TOPS.find((t) => t.id === config.top)?.filter ?? 'short')

  useEffect(() => {
    if (typeof step === 'number') {
      entry.current = configRef.current
      lastStep.current = step
    }
    headingRef.current?.focus()
  }, [step])

  const current = typeof step === 'number' ? STEPS[step] : undefined
  const preview = useMemo(() => renderAvatar(config), [config])
  const change = (patch: Partial<AvatarConfig>) => onProgress({ config: { ...config, ...patch }, step })
  const goTo = (target: number | 'summary') => onProgress({ config, step: target })

  const next = () => goTo(typeof step === 'number' && step < STEPS.length - 1 ? step + 1 : 'summary')
  const skip = () => {
    if (typeof step !== 'number') return
    const restored = { ...config }
    for (const key of STEPS[step]!.keys) (restored as Record<string, unknown>)[key] = entry.current[key]
    onProgress({ config: restored, step: step < STEPS.length - 1 ? step + 1 : 'summary' })
  }

  const grid = (key: keyof AvatarConfig, title: string, options: Option[], focus: 'face' | 'body' = 'face') => (
    <OptionGrid
      title={title}
      showTitle={title !== current?.title}
      options={options}
      value={config[key] as string}
      color={color}
      focus={focus}
      render={(id) => renderAvatar({ ...config, [key]: id })}
      onPick={(id) => change({ [key]: id })}
    />
  )

  // ------------------------------------------------------------------ Récapitulatif
  if (step === 'summary') {
    return (
      <div className={styles.guided}>
        <div className={styles.topBar}>
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => goTo(lastStep.current)}
            aria-label="Retour aux étapes"
          >
            <ChevronLeftIcon />
          </button>
          <span />
          <button type="button" className={styles.iconButton} onClick={onQuit} aria-label="Quitter (ta progression est gardée)">
            <CloseIcon />
          </button>
        </div>

        <div className={styles.summaryBody}>
          <div className={styles.stage} aria-hidden="true">
            <span className={styles.disc} />
            <img src={preview} alt="" className={styles.stageAvatar} />
          </div>
          <h2 ref={headingRef} tabIndex={-1} className={styles.title}>
            Voilà ton avatar !
          </h2>
          <ul className={styles.recap}>
            {STEPS.map((s, index) => (
              <li key={s.id} className={styles.recapRow}>
                <span className={styles.recapText}>
                  <span className={styles.recapLabel}>{s.title}</span>
                  <span className={styles.recapValue}>{describe(s.id, config)}</span>
                </span>
                <button
                  type="button"
                  className={styles.edit}
                  onClick={() => goTo(index)}
                  aria-label={`Modifier : ${s.title}`}
                >
                  Modifier
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.footer}>
          <button type="button" className={styles.primary} onClick={() => onDone(config)}>
            C’est moi !
          </button>
        </div>
      </div>
    )
  }

  // ------------------------------------------------------------------ Étape
  if (!current) return null
  const isHeadwear = HEADWEAR_IDS.has(config.top)

  return (
    <div className={styles.guided}>
      <div className={styles.topBar}>
        <span className={styles.progressText}>
          Étape {step + 1} sur {STEPS.length} · {current.title}
        </span>
        <button type="button" className={styles.iconButton} onClick={onQuit} aria-label="Quitter (ta progression est gardée)">
          <CloseIcon />
        </button>
      </div>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label="Progression"
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-valuenow={step + 1}
        aria-valuetext={`Étape ${step + 1} sur ${STEPS.length} : ${current.title}`}
      >
        <span className={styles.progressFill} style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
      </div>

      <button
        type="button"
        className={styles.previewButton}
        style={{ background: color }}
        onClick={() => goTo('summary')}
        aria-label="Voir le récapitulatif de ton avatar"
      >
        {/* La clé change à chaque modification : l'animation de rebond rejoue. */}
        <img key={preview} src={preview} alt="" className={styles.previewImage} />
      </button>

      <div className={styles.content}>
        <h2 ref={headingRef} tabIndex={-1} className={styles.title}>
          {current.title}
        </h2>

        {current.id === 'skin' && (
          <ColorRow
            title="Teint"
            showTitle={false}
            swatches={SKIN_TONES}
            value={config.skinColor}
            onPick={(hex) => change({ skinColor: hex })}
          />
        )}

        {current.id === 'hair' && (
          <>
            <div className={styles.chips} role="group" aria-label="Type de coiffure">
              {HAIR_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={styles.chip}
                  aria-pressed={hairFilter === f.id}
                  onClick={() => setHairFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {grid('top', HAIR_FILTERS.find((f) => f.id === hairFilter)!.label, TOPS.filter((t) => t.filter === hairFilter))}
          </>
        )}

        {current.id === 'hairColor' &&
          (isHeadwear ? (
            <ColorRow
              title="Couleur du couvre-chef"
              swatches={CLOTHES_COLORS}
              value={config.hatColor}
              onPick={(hex) => change({ hatColor: hex })}
              free
            />
          ) : (
            config.top === 'none' ? (
              <p className={styles.note}>Tu as choisi « Rasé » : pas de couleur à choisir. Tu peux passer cette étape.</p>
            ) : (
              <ColorRow
                title="Couleur des cheveux"
                showTitle={false}
                swatches={[...HAIR_NATURAL, ...FUN_COLORS]}
                value={config.hairColor}
                onPick={(hex) => change({ hairColor: hex })}
                free
              />
            )
          ))}

        {current.id === 'eyes' && grid('eyes', 'Yeux', EYES)}
        {current.id === 'eyebrows' && grid('eyebrows', 'Sourcils', EYEBROWS)}
        {current.id === 'mouth' && grid('mouth', 'Bouche', MOUTHS)}

        {current.id === 'beard' && (
          <>
            {grid('facialHair', 'Barbe et moustache', FACIAL_HAIR)}
            {config.facialHair !== 'none' && (
              <ColorRow
                title="Couleur"
                swatches={[...HAIR_NATURAL, ...FUN_COLORS]}
                value={config.facialHairColor}
                onPick={(hex) => change({ facialHairColor: hex })}
                free
              />
            )}
          </>
        )}

        {current.id === 'outfit' && (
          <>
            {grid('clothing', 'Vêtement', CLOTHING, 'body')}
            <ColorRow
              title="Couleur du vêtement"
              swatches={CLOTHES_COLORS}
              value={config.clothesColor}
              onPick={(hex) => change({ clothesColor: hex })}
              free
            />
            {config.clothing === 'graphicShirt' && grid('clothingGraphic', 'Motif', GRAPHICS, 'body')}
          </>
        )}

        {current.id === 'accessories' && (
          <>
            {grid('accessories', 'Lunettes', GLASSES)}
            <p className={styles.note}>
              Les chapeaux sont à l’étape Coiffure (Couvre-chefs). Les boucles d’oreilles ne sont pas disponibles dans ce
              style d’avatar.
            </p>
          </>
        )}
      </div>

      <div className={`${styles.footer} ${styles.footerRow}`}>
        <button type="button" className={styles.secondary} onClick={() => goTo(step - 1)} disabled={step === 0}>
          Retour
        </button>
        <button type="button" className={styles.secondary} onClick={skip}>
          Passer
        </button>
        <button type="button" className={styles.primary} onClick={next}>
          Suivant
        </button>
      </div>
    </div>
  )
}
