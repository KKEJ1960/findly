import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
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
  HATS,
  HEADWEAR_IDS,
  MOUTHS,
  SKIN_TONES,
  TOPS,
  randomAvatarConfig,
  renderAvatar,
  type AvatarConfig,
  type HairFilter,
  type Option,
  type Swatch,
} from '../lib/avatar'
import styles from './AvatarCreator.module.css'
import { DiceIcon, UndoIcon } from './icons'

const TABS = [
  { id: 'skin', label: 'Teint' },
  { id: 'face', label: 'Visage' },
  { id: 'hair', label: 'Cheveux' },
  { id: 'beard', label: 'Barbe' },
  { id: 'outfit', label: 'Tenue' },
  { id: 'accessories', label: 'Accessoires' },
] as const
type TabId = (typeof TABS)[number]['id']

type Props = {
  initial: AvatarConfig
  /** Couleur du cercle (profiles.avatar_color). */
  color: string
  saveLabel: string
  saving?: boolean
  onSave: (config: AvatarConfig) => void
  onCancel: () => void
}

/**
 * Créateur d'avatar : aperçu en direct, « Au hasard », annuler la dernière
 * modification, et six onglets. Chaque vignette montre l'avatar de l'utilisateur
 * avec SEULEMENT le détail concerné changé.
 */
export function AvatarCreator({ initial, color, saveLabel, saving = false, onSave, onCancel }: Props) {
  const [config, setConfig] = useState(initial)
  const [history, setHistory] = useState<AvatarConfig[]>([])
  const [tab, setTab] = useState<TabId>('skin')
  const [hairFilter, setHairFilter] = useState<HairFilter>(
    () => TOPS.find((t) => t.id === initial.top)?.filter ?? 'short',
  )
  // Dernière coiffure (hors couvre-chef), pour « Aucun » chapeau.
  const lastHair = useRef(HEADWEAR_IDS.has(initial.top) ? 'shortFlat' : initial.top)
  const tabsId = useId()
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  const change = (patch: Partial<AvatarConfig>) => {
    if (patch.top && !HEADWEAR_IDS.has(patch.top)) lastHair.current = patch.top
    setHistory((h) => [...h.slice(-29), config])
    setConfig((c) => ({ ...c, ...patch }))
  }
  const undo = () => {
    const previous = history.at(-1)
    if (!previous) return
    setHistory((h) => h.slice(0, -1))
    setConfig(previous)
  }

  const preview = useMemo(() => renderAvatar(config), [config])

  const onTabKey = (event: KeyboardEvent, index: number) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!delta) return
    event.preventDefault()
    const next = (index + delta + TABS.length) % TABS.length
    setTab(TABS[next]!.id)
    tabRefs.current[next]?.focus()
  }

  const grid = (
    key: keyof AvatarConfig,
    title: string,
    options: Option[],
    { extra = {}, focus = 'face' }: { extra?: Partial<AvatarConfig>; focus?: 'face' | 'body' } = {},
  ) => (
    <OptionGrid
      title={title}
      options={options}
      value={config[key] as string}
      color={color}
      focus={focus}
      render={(id) => renderAvatar({ ...config, ...extra, [key]: id })}
      onPick={(id) => change({ ...extra, [key]: id })}
    />
  )

  const isHeadwear = HEADWEAR_IDS.has(config.top)

  return (
    <div className={styles.creator}>
      <div className={styles.top}>
        <button
          type="button"
          className={styles.tool}
          onClick={() => change(randomAvatarConfig())}
          aria-label="Avatar au hasard"
        >
          <DiceIcon />
          <span>Au hasard</span>
        </button>
        <span className={styles.preview} style={{ background: color }}>
          <img src={preview} alt="Aperçu de ton avatar" width={140} height={140} className={styles.previewImage} />
        </span>
        <button
          type="button"
          className={styles.tool}
          onClick={undo}
          disabled={history.length === 0}
          aria-label="Défaire la dernière modification"
        >
          <UndoIcon />
          <span>Défaire</span>
        </button>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Catégories">
        {TABS.map((t, index) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[index] = el
            }}
            type="button"
            role="tab"
            id={`${tabsId}-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`${tabsId}-panel`}
            tabIndex={tab === t.id ? 0 : -1}
            className={styles.tab}
            onClick={() => setTab(t.id)}
            onKeyDown={(event) => onTabKey(event, index)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-tab-${tab}`}
        className={styles.panel}
        tabIndex={0}
      >
        {tab === 'skin' && (
          <ColorRow title="Teint" swatches={SKIN_TONES} value={config.skinColor} onPick={(hex) => change({ skinColor: hex })} />
        )}

        {tab === 'face' && (
          <>
            {grid('eyes', 'Yeux', EYES)}
            {grid('eyebrows', 'Sourcils', EYEBROWS)}
            {grid('mouth', 'Bouche', MOUTHS)}
          </>
        )}

        {tab === 'hair' && (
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
            {grid(
              'top',
              HAIR_FILTERS.find((f) => f.id === hairFilter)!.label,
              TOPS.filter((t) => t.filter === hairFilter),
            )}
            <ColorRow
              title="Couleur des cheveux"
              swatches={[...HAIR_NATURAL, ...FUN_COLORS]}
              value={config.hairColor}
              onPick={(hex) => change({ hairColor: hex })}
              free
            />
            {isHeadwear && (
              <ColorRow
                title="Couleur du couvre-chef"
                swatches={CLOTHES_COLORS}
                value={config.hatColor}
                onPick={(hex) => change({ hatColor: hex })}
                free
              />
            )}
          </>
        )}

        {tab === 'beard' && (
          <>
            {grid('facialHair', 'Barbe et moustache', FACIAL_HAIR)}
            <ColorRow
              title="Couleur"
              swatches={[...HAIR_NATURAL, ...FUN_COLORS]}
              value={config.facialHairColor}
              onPick={(hex) => change({ facialHairColor: hex })}
              free
            />
          </>
        )}

        {tab === 'outfit' && (
          <>
            {grid('clothing', 'Vêtement', CLOTHING, { focus: 'body' })}
            <ColorRow
              title="Couleur du vêtement"
              swatches={CLOTHES_COLORS}
              value={config.clothesColor}
              onPick={(hex) => change({ clothesColor: hex })}
              free
            />
            {config.clothing === 'graphicShirt' && grid('clothingGraphic', 'Motif', GRAPHICS, { focus: 'body' })}
          </>
        )}

        {tab === 'accessories' && (
          <>
            {grid('accessories', 'Lunettes', GLASSES)}
            <OptionGrid
              title="Chapeaux"
              options={[{ id: 'none', label: 'Aucun' }, ...HATS]}
              value={HATS.some((h) => h.id === config.top) ? config.top : 'none'}
              color={color}
              render={(id) => renderAvatar({ ...config, top: id === 'none' ? lastHair.current : id })}
              onPick={(id) => change({ top: id === 'none' ? lastHair.current : id })}
            />
            <p className={styles.note}>Les boucles d’oreilles ne sont pas disponibles dans ce style d’avatar.</p>
          </>
        )}
      </div>

      <div className={styles.footer}>
        <button type="button" className={styles.save} onClick={() => onSave(config)} disabled={saving}>
          {saving ? 'Enregistrement…' : saveLabel}
        </button>
        <button type="button" className={styles.cancel} onClick={onCancel} disabled={saving}>
          Annuler
        </button>
      </div>
    </div>
  )
}

/** `showTitle: false` : le titre de l'écran dit déjà la même chose (parcours guidé). */
export function Section({ title, showTitle = true, children }: { title: string; showTitle?: boolean; children: ReactNode }) {
  const id = useId()
  if (!showTitle) return <div className={styles.section}>{children}</div>
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h3 id={id} className={styles.sectionTitle}>
        {title}
      </h3>
      {children}
    </section>
  )
}

export function OptionGrid({
  title,
  options,
  value,
  color,
  focus = 'face',
  showTitle = true,
  render,
  onPick,
}: {
  title: string
  showTitle?: boolean
  options: Option[]
  value: string
  color: string
  /** Cadrage des vignettes : le visage, ou le buste (vêtements, motifs). */
  focus?: 'face' | 'body'
  render: (id: string) => string
  onPick: (id: string) => void
}) {
  return (
    <Section title={title} showTitle={showTitle}>
      <div className={styles.grid}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`${styles.option} ${focus === 'body' ? styles.optionBody : ''}`}
            style={{ background: color }}
            aria-pressed={option.id === value}
            aria-label={`${title} : ${option.label}`}
            title={option.label}
            onClick={() => onPick(option.id)}
          >
            <img src={render(option.id)} alt="" width={56} height={56} draggable={false} />
          </button>
        ))}
      </div>
    </Section>
  )
}

export function ColorRow({
  title,
  swatches,
  value,
  onPick,
  free = false,
  showTitle = true,
}: {
  title: string
  showTitle?: boolean
  swatches: Swatch[]
  value: string
  onPick: (hex: string) => void
  free?: boolean
}) {
  const inputId = useId()
  const isCustom = free && !swatches.some((s) => s.hex.toUpperCase() === value.toUpperCase())
  return (
    <Section title={title} showTitle={showTitle}>
      <div className={styles.swatches}>
        {swatches.map((swatch) => (
          <button
            key={swatch.hex}
            type="button"
            className={styles.swatch}
            style={{ background: swatch.hex }}
            aria-pressed={swatch.hex.toUpperCase() === value.toUpperCase()}
            aria-label={`${title} : ${swatch.label}`}
            onClick={() => onPick(swatch.hex)}
          />
        ))}
        {free && (
          <label htmlFor={inputId} className={styles.freeColor} data-selected={isCustom}>
            <span className="sr-only">{`${title} : couleur libre`}</span>
            <input
              id={inputId}
              type="color"
              value={value.toLowerCase()}
              onChange={(event) => onPick(event.target.value.toUpperCase())}
            />
          </label>
        )}
      </div>
    </Section>
  )
}
