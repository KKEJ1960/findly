import { useId } from 'react'
import { PLACE_COLORS, PLACE_ICONS, PLACE_NAME_MAX, PLACE_NOTE_MAX, type PlaceIconName } from '../lib/places'
import { buzz, tick, unlockAudio } from '../lib/sound'
import ui from '../pages/ui.module.css'
import { PlaceIcon } from './PlaceIcon'
import styles from './PlaceForm.module.css'

export type PlaceDraft = { name: string; icon: PlaceIconName; color: string; note: string }

type Props = {
  value: PlaceDraft
  onChange: (patch: Partial<PlaceDraft>) => void
  /** Nom proposé par le géocodage inverse (affiché tant que l'utilisateur n'a rien tapé). */
  suggesting?: boolean
  /** Petits « tic » au choix d'une icône ou d'une couleur (réglage Son). */
  sounds?: boolean
}

/** Fiche d'un fanion : nom, icône (grille), couleur, note facultative. */
export function PlaceForm({ value, onChange, suggesting = false, sounds = true }: Props) {
  const id = useId()
  const feedback = () => {
    if (sounds && unlockAudio()) tick()
    buzz(8)
  }
  return (
    <div className={styles.form}>
      <label className={ui.field} htmlFor={`${id}-name`}>
        <span className={styles.labelRow}>
          <span className={ui.label}>Nom du lieu</span>
          <span className={styles.counter}>
            {value.name.length}/{PLACE_NAME_MAX}
          </span>
        </span>
        <input
          id={`${id}-name`}
          className={ui.input}
          value={value.name}
          maxLength={PLACE_NAME_MAX}
          placeholder={suggesting ? 'On cherche un nom…' : 'Mon banc préféré'}
          onChange={(event) => onChange({ name: event.target.value })}
          autoComplete="off"
          enterKeyHint="done"
        />
      </label>

      <fieldset className={styles.fieldset}>
        <legend className={ui.label}>Icône</legend>
        <div className={styles.icons}>
          {PLACE_ICONS.map((icon) => (
            <button
              key={icon.name}
              type="button"
              className={styles.iconChoice}
              aria-pressed={value.icon === icon.name}
              aria-label={icon.label}
              title={icon.label}
              style={value.icon === icon.name ? { background: value.color } : undefined}
              onClick={() => {
                feedback()
                onChange({ icon: icon.name })
              }}
            >
              <PlaceIcon name={icon.name} size={24} />
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={ui.label}>Couleur</legend>
        <div className={styles.colors}>
          {PLACE_COLORS.map((color) => (
            <button
              key={color.hex}
              type="button"
              className={styles.colorChoice}
              aria-pressed={value.color === color.hex}
              aria-label={color.label}
              title={color.label}
              style={{ background: color.hex }}
              onClick={() => {
                feedback()
                onChange({ color: color.hex })
              }}
            />
          ))}
        </div>
      </fieldset>

      <label className={ui.field} htmlFor={`${id}-note`}>
        <span className={styles.labelRow}>
          <span className={ui.label}>Note (facultative)</span>
          <span className={styles.counter}>
            {value.note.length}/{PLACE_NOTE_MAX}
          </span>
        </span>
        <textarea
          id={`${id}-note`}
          className={`${ui.input} ${styles.note}`}
          value={value.note}
          maxLength={PLACE_NOTE_MAX}
          rows={3}
          placeholder="Code de la porte, meilleure table, souvenir…"
          onChange={(event) => onChange({ note: event.target.value })}
        />
      </label>
    </div>
  )
}
