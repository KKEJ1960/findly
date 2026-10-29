import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AVATAR_BACKGROUNDS,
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
import { CheckIcon, DiceIcon, UndoIcon } from './icons'

// Icônes des catégories (traits, couleur du texte).
const icon = (path: ReactNode) => (
  <svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
)
const CATEGORY_ICONS = {
  skin: icon(<path d="M12 3c3 4.5 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 3-6.5 6-11z" />),
  face: icon(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5c1.9 2 5.1 2 7 0M9 9.5h.01M15 9.5h.01" />
    </>,
  ),
  hair: icon(<path d="M5 13c0-5 3-8 7-8s7 3 7 8M5 13c1.5-1 3-3 4-5 1.5 2 5 4 10 5M5 13v6M19 13v6" />),
  beard: icon(<path d="M6 8v3a6 6 0 0 0 12 0V8M9 14c1.5 1 4.5 1 6 0M8 18l4 3 4-3" />),
  outfit: icon(<path d="M8 3 4 6l2 4 2-1v12h8V9l2 1 2-4-4-3c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z" />),
  accessories: icon(
    <>
      <circle cx="7" cy="14" r="3.5" />
      <circle cx="17" cy="14" r="3.5" />
      <path d="M10.5 14h3M3.5 14 2 10M20.5 14 22 10" />
    </>,
  ),
}

const CATEGORIES = [
  { id: 'skin', label: 'Teint' },
  { id: 'face', label: 'Visage' },
  { id: 'hair', label: 'Cheveux' },
  { id: 'beard', label: 'Barbe' },
  { id: 'outfit', label: 'Tenue' },
  { id: 'accessories', label: 'Accessoires' },
] as const
type CategoryId = (typeof CATEGORIES)[number]['id']

type Props = {
  initial: AvatarConfig
  /** Couleur du fond (profiles.avatar_color), modifiable ici. */
  color: string
  saveLabel: string
  saving?: boolean
  onSave: (config: AvatarConfig, color: string) => void
  onCancel: () => void
}

/**
 * Créateur d'avatar : aperçu en direct (toujours visible), « Au hasard », « Défaire »,
 * six catégories toutes visibles. Chaque vignette montre l'avatar de l'utilisateur
 * avec SEULEMENT le détail concerné changé.
 */
export function AvatarCreator({ initial, color: initialColor, saveLabel, saving = false, onSave, onCancel }: Props) {
  const [config, setConfig] = useState(initial)
  const [color, setColor] = useState(initialColor)
  const [history, setHistory] = useState<{ config: AvatarConfig; color: string }[]>([])
  const [category, setCategory] = useState<CategoryId>('skin')
  const [hairFilter, setHairFilter] = useState<HairFilter>(() => TOPS.find((t) => t.id === initial.top)?.filter ?? 'short')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [bump, setBump] = useState(0)
  // Dernière coiffure (hors couvre-chef), pour « Aucun » chapeau.
  const lastHair = useRef(HEADWEAR_IDS.has(initial.top) ? 'shortFlat' : initial.top)
  const panelId = useId()
  const scrollRef = useRef<HTMLDivElement>(null)
  const categoriesRef = useRef<HTMLDivElement>(null)

  const dirty = history.length > 0
  const change = (patch: Partial<AvatarConfig>) => {
    if (patch.top && !HEADWEAR_IDS.has(patch.top)) lastHair.current = patch.top
    setHistory((h) => [...h.slice(-29), { config, color }])
    setConfig((c) => ({ ...c, ...patch }))
    setBump((n) => n + 1)
  }
  const changeColor = (hex: string) => {
    if (hex === color) return
    setHistory((h) => [...h.slice(-29), { config, color }])
    setColor(hex)
    setBump((n) => n + 1)
  }
  const undo = () => {
    const previous = history.at(-1)
    if (!previous) return
    setHistory((h) => h.slice(0, -1))
    setConfig(previous.config)
    setColor(previous.color)
    setBump((n) => n + 1)
  }

  const preview = useMemo(() => renderAvatar(config), [config])

  const pickCategory = (id: CategoryId) => {
    setCategory(id)
    // Les options commencent juste sous l'aperçu (qui reste collé en haut).
    const scroller = scrollRef.current
    const categories = categoriesRef.current
    if (scroller && categories && scroller.scrollTop > categories.offsetTop) {
      scroller.scrollTo({ top: categories.offsetTop - 8, behavior: 'smooth' })
    }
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
      <div ref={scrollRef} className={styles.scroll}>
        {/* Aperçu collé en haut pendant le défilement. */}
        <div className={styles.stage}>
          <button type="button" className={styles.tool} onClick={() => change(randomAvatarConfig())} aria-label="Avatar au hasard">
            <DiceIcon />
            <span>Au hasard</span>
          </button>
          <span className={styles.disc}>
            <span className={styles.preview} style={{ background: color }} role="img" aria-label="Aperçu de ton avatar">
              {/* La clé relance le petit rebond à chaque changement. */}
              <img key={bump} src={preview} alt="" width={180} height={180} className={styles.previewImage} />
            </span>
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

        <div ref={categoriesRef} className={styles.categories} role="group" aria-label="Catégories">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={styles.category}
              aria-pressed={category === c.id}
              aria-controls={panelId}
              onClick={() => pickCategory(c.id)}
            >
              {CATEGORY_ICONS[c.id]}
              <span>{c.label}</span>
            </button>
          ))}
        </div>

        <div id={panelId} className={styles.panel} aria-label={CATEGORIES.find((c) => c.id === category)!.label}>
          {category === 'skin' && (
            <>
              <ColorRow title="Teint" swatches={SKIN_TONES} value={config.skinColor} onPick={(hex) => change({ skinColor: hex })} />
              <ColorRow title="Couleur du fond" swatches={AVATAR_BACKGROUNDS} value={color} onPick={changeColor} />
            </>
          )}

          {category === 'face' && (
            <>
              {grid('eyes', 'Yeux', EYES)}
              {grid('eyebrows', 'Sourcils', EYEBROWS)}
              {grid('mouth', 'Bouche', MOUTHS)}
            </>
          )}

          {category === 'hair' && (
            <>
              <div className={styles.chips} role="group" aria-label="Type de coiffure">
                {HAIR_FILTERS.map((f) => (
                  <button key={f.id} type="button" className={styles.chip} aria-pressed={hairFilter === f.id} onClick={() => setHairFilter(f.id)}>
                    {f.label}
                  </button>
                ))}
              </div>
              {grid('top', HAIR_FILTERS.find((f) => f.id === hairFilter)!.label, TOPS.filter((t) => t.filter === hairFilter))}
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

          {category === 'beard' && (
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

          {category === 'outfit' && (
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

          {category === 'accessories' && (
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
      </div>

      {/* Fixe en bas : toujours visible. */}
      <div className={styles.footer}>
        {confirmCancel ? (
          <>
            <p className={styles.confirmText}>Abandonner tes modifications ?</p>
            <div className={styles.confirmRow}>
              <button type="button" className={styles.danger} onClick={onCancel}>
                Abandonner
              </button>
              <button type="button" className={styles.keep} onClick={() => setConfirmCancel(false)}>
                Continuer
              </button>
            </div>
          </>
        ) : (
          <>
            <button type="button" className={styles.save} onClick={() => onSave(config, color)} disabled={saving}>
              {saving ? 'Enregistrement…' : saveLabel}
            </button>
            <button type="button" className={styles.cancel} onClick={() => (dirty ? setConfirmCancel(true) : onCancel())} disabled={saving}>
              Annuler
            </button>
          </>
        )}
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

/** Vignettes de 72 px sur 3 colonnes, nom sous chaque vignette, sélection : anneau + coche. */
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
        {options.map((option) => {
          const selected = option.id === value
          return (
            <button
              key={option.id}
              type="button"
              className={styles.option}
              aria-pressed={selected}
              aria-label={`${title} : ${option.label}`}
              onClick={() => onPick(option.id)}
            >
              <span className={`${styles.thumb} ${focus === 'body' ? styles.thumbBody : ''}`} style={{ background: color }}>
                <span className={styles.thumbClip}>
                  <img src={render(option.id)} alt="" width={72} height={72} draggable={false} />
                </span>
                {selected && (
                  <span className={styles.check} aria-hidden="true">
                    <CheckIcon size={14} />
                  </span>
                )}
              </span>
              <span className={styles.optionLabel}>{option.label}</span>
            </button>
          )
        })}
      </div>
    </Section>
  )
}

/** Pastilles de 40 px, et « + » pour une couleur libre. */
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
            title={swatch.label}
            onClick={() => onPick(swatch.hex)}
          />
        ))}
        {free && (
          <label
            htmlFor={inputId}
            className={styles.freeColor}
            data-selected={isCustom}
            style={isCustom ? { background: value } : undefined}
            title="Couleur libre"
          >
            {!isCustom && (
              <span className={styles.plus} aria-hidden="true">
                +
              </span>
            )}
            <span className="sr-only">{`${title} : couleur libre`}</span>
            <input id={inputId} type="color" value={value.toLowerCase()} onChange={(event) => onPick(event.target.value.toUpperCase())} />
          </label>
        )}
      </div>
    </Section>
  )
}
