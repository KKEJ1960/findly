import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { errorText, uploadImage } from '../lib/api'
import {
  COLORS,
  FONTS,
  H,
  TEMPLATES,
  W,
  fillDesign,
  newId,
  stickerHeight,
  type Design,
  type EventFacts,
  type ImageLayer,
  type Layer,
  type Pattern,
  type StickerLayer,
  type StickerShape,
  type TextLayer,
} from './model'
import { draw, hit, loadImage, prepare, type Box } from './render'
import styles from './Studio.module.css'

type Props = {
  initial: Design
  facts: EventFacts
  onSave: (design: Design) => Promise<void> | void
  onClose: () => void
}

type Panel = 'modeles' | 'texte' | 'photos' | 'fond' | 'stickers'
type Drag = { mode: 'move' | 'scale' | 'rotate'; id: string; startX: number; startY: number; snapshot: Design; layer: Layer; startDist: number; startAngle: number }

const PANELS: { id: Panel; label: string; icon: string }[] = [
  { id: 'modeles', label: 'Modèles', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { id: 'texte', label: 'Texte', icon: 'M5 6V4h14v2M12 4v16M9 20h6' },
  { id: 'photos', label: 'Photos', icon: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M15 9h.01' },
  { id: 'fond', label: 'Fond', icon: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-1-2 0-3s2-.5 3-.5c2.5 0 4-1.5 4-4A9 9 0 0 0 12 3zM7.5 11h.01M10 7h.01M15 7.5h.01' },
  { id: 'stickers', label: 'Stickers', icon: 'M12 3l2.5 6 6.5.5-5 4.3 1.6 6.2L12 16.8 6.4 20l1.6-6.2-5-4.3 6.5-.5z' },
]

const PATTERNS: { id: Pattern; label: string }[] = [
  { id: 'none', label: 'Uni' },
  { id: 'grain', label: 'Grain' },
  { id: 'dots', label: 'Pois' },
  { id: 'stripes', label: 'Rayures' },
  { id: 'grid', label: 'Quadrillage' },
  { id: 'sun', label: 'Soleil' },
]

const SHAPES: { id: StickerShape; label: string }[] = [
  { id: 'burst', label: 'Éclat' },
  { id: 'circle', label: 'Rond' },
  { id: 'pill', label: 'Pastille' },
  { id: 'star', label: 'Étoile' },
  { id: 'ticket', label: 'Billet' },
  { id: 'tape', label: 'Scotch' },
  { id: 'arrow', label: 'Flèche' },
  { id: 'heart', label: 'Cœur' },
]

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/** Petite affiche dessinée (modèles, aperçus). */
function Thumb({ design, width = 150 }: { design: Design; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    void prepare(design).then(() => {
      const canvas = ref.current
      if (!alive || !canvas) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = width * dpr
      canvas.height = (width * H * dpr) / W
      draw(canvas.getContext('2d')!, design, (width * dpr) / W)
    })
    return () => {
      alive = false
    }
  }, [design, width])
  return <canvas ref={ref} className={styles.thumb} style={{ width, height: (width * H) / W }} />
}

/** Mini aperçu d'un autocollant. */
function ShapePreview({ shape, color }: { shape: StickerShape; color: string }) {
  const design = useMemo<Design>(
    () => ({
      v: 1,
      bg: { color: 'transparent', image: null, dim: 0, pattern: 'none', patternColor: '#000' },
      layers: [{ id: 'p', kind: 'sticker', shape, x: W / 2, y: H / 2, w: 820, color, text: '', textColor: '#000', font: 'Anton', rotate: 0 }],
    }),
    [shape, color],
  )
  return <Thumb design={design} width={44} />
}

function Swatches({ value, onPick, allowNone = false }: { value: string | null; onPick: (c: string | null) => void; allowNone?: boolean }) {
  return (
    <div className={styles.swatches}>
      {allowNone && (
        <button type="button" className={`${styles.swatch} ${styles.none}`} aria-label="Aucune" aria-pressed={value === null} onClick={() => onPick(null)} />
      )}
      {COLORS.map((c) => (
        <button key={c} type="button" className={styles.swatch} style={{ background: c }} aria-label={c} aria-pressed={value?.toLowerCase() === c.toLowerCase()} onClick={() => onPick(c)} />
      ))}
      <label className={`${styles.swatch} ${styles.custom}`} aria-label="Autre couleur">
        <input type="color" value={value && value.startsWith('#') ? value : '#ffffff'} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  )
}

function Slider({ label, value, min, max, step = 1, onChange, onCommit, format }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  onCommit: () => void
  format?: (v: number) => string
}) {
  return (
    <label className={styles.slider}>
      <span>
        {label}
        <b>{format ? format(value) : Math.round(value)}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={onCommit} onKeyUp={onCommit} />
    </label>
  )
}

export function Studio({ initial, facts, onSave, onClose }: Props) {
  const [design, setDesign] = useState<Design>(initial)
  const [past, setPast] = useState<Design[]>([])
  const [future, setFuture] = useState<Design[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('modeles')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [stage, setStage] = useState({ w: 320, h: 400 })
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  // Valeur avant un réglage au curseur (pour l'annuler d'un coup).
  const sliderStart = useRef<Design | null>(null)

  const layer = design.layers.find((l) => l.id === selected) ?? null
  const scale = stage.w / W

  // ---------------------------------------------------------------- Historique
  const commit = useCallback(
    (next: Design, before: Design = design) => {
      setPast((p) => [...p.slice(-60), before])
      setFuture([])
      setDesign(next)
    },
    [design],
  )
  const undo = () => {
    const prev = past[past.length - 1]
    if (!prev) return
    setPast((p) => p.slice(0, -1))
    setFuture((f) => [design, ...f])
    setDesign(prev)
  }
  const redo = () => {
    const next = future[0]
    if (!next) return
    setFuture((f) => f.slice(1))
    setPast((p) => [...p, design])
    setDesign(next)
  }

  const update = (id: string, patch: Partial<Layer>, live = false) => {
    const next = { ...design, layers: design.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) }
    if (live) {
      sliderStart.current ??= design
      setDesign(next)
    } else commit(next)
  }
  const endSlider = () => {
    if (sliderStart.current) {
      const before = sliderStart.current
      sliderStart.current = null
      setPast((p) => [...p.slice(-60), before])
      setFuture([])
    }
  }
  const setBg = (patch: Partial<Design['bg']>, live = false) => {
    const next = { ...design, bg: { ...design.bg, ...patch } }
    if (live) {
      sliderStart.current ??= design
      setDesign(next)
    } else commit(next)
  }
  const add = (l: Layer) => {
    commit({ ...design, layers: [...design.layers, l] })
    setSelected(l.id)
  }
  const remove = (id: string) => {
    commit({ ...design, layers: design.layers.filter((l) => l.id !== id) })
    setSelected(null)
  }
  const duplicate = (id: string) => {
    const l = design.layers.find((x) => x.id === id)
    if (!l) return
    add({ ...l, id: newId(), x: l.x + 40, y: l.y + 40 })
  }
  const reorder = (id: string, dir: 1 | -1) => {
    const i = design.layers.findIndex((l) => l.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= design.layers.length) return
    const layers = [...design.layers]
    ;[layers[i], layers[j]] = [layers[j]!, layers[i]!]
    commit({ ...design, layers })
  }

  // ---------------------------------------------------------------- Taille de la scène
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      const w = Math.min(r.width - 24, ((r.height - 24) * W) / H)
      setStage({ w: Math.max(200, w), h: (Math.max(200, w) * H) / W })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ---------------------------------------------------------------- Dessin
  useEffect(() => {
    let alive = true
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(stage.w * dpr)
    canvas.height = Math.round(stage.h * dpr)
    const ctx = canvas.getContext('2d')!
    setBoxes(draw(ctx, design, (stage.w * dpr) / W))
    // Polices / images pas encore chargées : on redessine quand elles arrivent.
    void prepare(design).then(() => {
      if (alive) setBoxes(draw(ctx, design, (stage.w * dpr) / W))
    })
    return () => {
      alive = false
    }
  }, [design, stage])

  // ---------------------------------------------------------------- Clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      } else if (!typing && selected && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        remove(selected)
      } else if (e.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---------------------------------------------------------------- Toucher / souris
  const toPoster = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }

  const startDrag = (e: ReactPointerEvent, mode: Drag['mode'], id: string) => {
    const l = design.layers.find((x) => x.id === id)
    if (!l) return
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    const p = toPoster(e)
    drag.current = {
      mode,
      id,
      startX: p.x,
      startY: p.y,
      snapshot: design,
      layer: l,
      startDist: Math.max(1, Math.hypot(p.x - l.x, p.y - l.y)),
      startAngle: Math.atan2(p.y - l.y, p.x - l.x),
    }
  }

  const onStageDown = (e: ReactPointerEvent) => {
    e.stopPropagation()
    const p = toPoster(e)
    const b = hit(boxes, p.x, p.y)
    setSelected(b?.id ?? null)
    if (b) startDrag(e, 'move', b.id)
  }

  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toPoster(e)
    const l = d.layer
    let patch: Partial<Layer> = {}
    if (d.mode === 'move') {
      let x = l.x + (p.x - d.startX)
      let y = l.y + (p.y - d.startY)
      // Aimant au centre de l'affiche.
      if (Math.abs(x - W / 2) < 14) x = W / 2
      if (Math.abs(y - H / 2) < 14) y = H / 2
      patch = { x, y }
    } else if (d.mode === 'scale') {
      const k = Math.max(0.15, Math.hypot(p.x - l.x, p.y - l.y) / d.startDist)
      if (l.kind === 'text') patch = { size: Math.max(16, Math.min(400, l.size * k)), w: Math.max(120, Math.min(W * 1.4, l.w * k)) }
      else if (l.kind === 'image') patch = { w: Math.max(60, l.w * k), h: Math.max(60, l.h * k) }
      else patch = { w: Math.max(60, Math.min(W, l.w * k)) }
    } else {
      let deg = l.rotate + ((Math.atan2(p.y - l.y, p.x - l.x) - d.startAngle) * 180) / Math.PI
      deg = ((deg + 540) % 360) - 180
      // Aimant à l'horizontale.
      if (Math.abs(deg) < 4) deg = 0
      patch = { rotate: Math.round(deg) }
    }
    setDesign((cur) => ({ ...cur, layers: cur.layers.map((x) => (x.id === d.id ? ({ ...x, ...patch } as Layer) : x)) }))
  }

  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.snapshot !== design) {
      setPast((p) => [...p.slice(-60), d.snapshot])
      setFuture([])
    }
  }

  // ---------------------------------------------------------------- Ajouts
  const addText = (kind: 'title' | 'subtitle' | 'hand' | 'info', text?: string) => {
    const base: Partial<TextLayer> =
      kind === 'title'
        ? { text: text ?? 'Ton titre', size: 150, font: 'Anton', upper: true }
        : kind === 'subtitle'
          ? { text: text ?? 'Un sous-titre', size: 64, font: 'Space Grotesk', letter: 0.06 }
          : kind === 'hand'
            ? { text: text ?? 'à ne pas manquer !', size: 90, font: 'Caveat', rotate: -5 }
            : { text: text ?? '', size: 52, font: 'Manrope', upper: true, letter: 0.08 }
    const dark = ['#F7F2EA', '#FFFFFF', '#EDEAE4', '#FFE8D6', '#8FB8FF'].includes(design.bg.color) && !design.bg.image
    add({
      id: newId(),
      kind: 'text',
      x: W / 2,
      y: H / 2,
      w: 900,
      size: 80,
      font: 'Anton',
      color: dark ? '#121110' : '#F7F2EA',
      align: 'center',
      upper: false,
      letter: 0,
      line: 1.02,
      bg: null,
      shadow: false,
      rotate: 0,
      ...base,
    } as TextLayer)
  }

  const addSticker = (shape: StickerShape) =>
    add({ id: newId(), kind: 'sticker', shape, x: W / 2, y: H / 2, w: shape === 'pill' || shape === 'ticket' ? 620 : 320, color: '#F2C94C', text: shape === 'burst' || shape === 'circle' ? 'NEW' : '', textColor: '#121110', font: 'Anton', rotate: shape === 'tape' ? -4 : 0 })

  const pickImage = async (file: File, asBackground: boolean) => {
    setBusy(asBackground ? 'fond' : 'photo')
    setError(null)
    try {
      const url = await uploadImage(file, 'media')
      const img = await loadImage(url)
      if (asBackground) setBg({ image: url, dim: design.bg.dim || 0.3 })
      else {
        const w = 640
        add({ id: newId(), kind: 'image', src: url, x: W / 2, y: H / 2, w, h: Math.round((w * img.naturalHeight) / img.naturalWidth), radius: 28, border: null, rotate: 0 } as ImageLayer)
      }
    } catch (err) {
      setError(errorText(err, 'Impossible d’ajouter cette photo.'))
    } finally {
      setBusy(null)
    }
  }

  const applyTemplate = (id: string) => {
    const tpl = TEMPLATES.find((x) => x.id === id)
    if (!tpl) return
    const next = fillDesign(tpl.design(), facts)
    // Garde la photo de fond déjà choisie.
    if (design.bg.image) next.bg = { ...next.bg, image: design.bg.image, dim: Math.max(next.bg.dim, 0.35) }
    commit(next)
    setSelected(null)
  }

  const save = async () => {
    setBusy('save')
    setError(null)
    try {
      setSelected(null)
      await onSave(design)
    } catch (err) {
      setError(errorText(err, 'Impossible d’enregistrer l’affiche. Réessaie.'))
    } finally {
      setBusy(null)
    }
  }

  const box = boxes.find((b) => b.id === selected)
  const templates = useMemo(() => TEMPLATES.map((tpl) => ({ id: tpl.id, label: tpl.label, design: fillDesign(tpl.design(), facts) })), [facts])

  // ---------------------------------------------------------------- Rendu
  return (
    <div className={styles.studio}>
      <header className={styles.top}>
        <button type="button" className={styles.topBtn} onClick={onClose}>
          Fermer
        </button>
        <div className={styles.history}>
          <button type="button" className={styles.iconBtn} onClick={undo} disabled={past.length === 0} aria-label="Annuler">
            <Icon d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
          </button>
          <button type="button" className={styles.iconBtn} onClick={redo} disabled={future.length === 0} aria-label="Rétablir">
            <Icon d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
          </button>
        </div>
        <button type="button" className={styles.done} onClick={() => void save()} disabled={busy !== null}>
          {busy === 'save' ? 'Enregistrement…' : 'Terminer'}
        </button>
      </header>

      <div className={styles.body}>
        <nav className={styles.rail} aria-label="Outils">
          {PANELS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={styles.railBtn}
              aria-pressed={panel === p.id && !layer}
              onClick={() => {
                setSelected(null)
                setPanel(p.id)
              }}
            >
              <Icon d={p.icon} />
              <span>{p.label}</span>
            </button>
          ))}
        </nav>

        <div ref={stageRef} className={styles.stage} onPointerDown={() => setSelected(null)}>
          <div className={styles.paper} style={{ width: stage.w, height: stage.h }} onPointerDown={onStageDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <canvas ref={canvasRef} style={{ width: stage.w, height: stage.h }} />
            {box && (
              <div
                className={styles.selection}
                style={{
                  left: box.x * scale,
                  top: box.y * scale,
                  width: box.w * scale + 16,
                  height: box.h * scale + 16,
                  transform: `translate(-50%, -50%) rotate(${box.rotate}deg)`,
                }}
              >
                <span className={`${styles.handle} ${styles.rotateHandle}`} onPointerDown={(e) => startDrag(e, 'rotate', box.id)} aria-hidden="true">
                  <Icon d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" size={14} />
                </span>
                <span className={`${styles.handle} ${styles.scaleHandle}`} onPointerDown={(e) => startDrag(e, 'scale', box.id)} aria-hidden="true" />
              </div>
            )}
          </div>
          {busy === 'photo' || busy === 'fond' ? <p className={styles.toast}>Envoi de la photo…</p> : null}
        </div>

        <aside className={styles.panel}>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          {layer ? (
            <Inspector
              layer={layer}
              onChange={(patch, live) => update(layer.id, patch, live)}
              onCommit={endSlider}
              onDuplicate={() => duplicate(layer.id)}
              onDelete={() => remove(layer.id)}
              onForward={() => reorder(layer.id, 1)}
              onBackward={() => reorder(layer.id, -1)}
              onReplace={async (file) => {
                setBusy('photo')
                try {
                  const url = await uploadImage(file, 'media')
                  await loadImage(url)
                  update(layer.id, { src: url } as Partial<ImageLayer>)
                } catch (err) {
                  setError(errorText(err, 'Impossible d’ajouter cette photo.'))
                } finally {
                  setBusy(null)
                }
              }}
              onClose={() => setSelected(null)}
            />
          ) : panel === 'modeles' ? (
            <section>
              <h3 className={styles.heading}>Pars d’un modèle</h3>
              <p className={styles.hint}>Il se remplit tout seul avec ton titre, ta date et ton lieu. Tout se modifie ensuite.</p>
              <div className={styles.templates}>
                {templates.map((tpl) => (
                  <button key={tpl.id} type="button" className={styles.template} onClick={() => applyTemplate(tpl.id)}>
                    <Thumb design={tpl.design} width={132} />
                    <span>{tpl.label}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : panel === 'texte' ? (
            <section>
              <h3 className={styles.heading}>Ajouter du texte</h3>
              <div className={styles.textAdds}>
                <button type="button" className={styles.addTitle} onClick={() => addText('title')}>
                  Gros titre
                </button>
                <button type="button" className={styles.addSub} onClick={() => addText('subtitle')}>
                  Sous-titre
                </button>
                <button type="button" className={styles.addHand} onClick={() => addText('hand')}>
                  écrit à la main
                </button>
              </div>
              <h3 className={styles.heading}>Infos de l’événement</h3>
              <div className={styles.chips}>
                <button type="button" onClick={() => addText('info', facts.date + (facts.time ? ` · ${facts.time}` : ''))}>
                  + Date
                </button>
                <button type="button" onClick={() => addText('info', facts.venue)}>
                  + Lieu
                </button>
                <button type="button" onClick={() => addText('info', facts.price)}>
                  + Prix
                </button>
                <button type="button" onClick={() => addText('title', facts.title)}>
                  + Titre
                </button>
              </div>
            </section>
          ) : panel === 'photos' ? (
            <section>
              <h3 className={styles.heading}>Tes photos</h3>
              <p className={styles.hint}>Une photo de ton lieu, de l’artiste, de tes plats… Les affiches avec une vraie photo attirent bien plus.</p>
              <label className={styles.upload}>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && void pickImage(e.target.files[0], false)} />
                <Icon d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                {busy === 'photo' ? 'Envoi…' : 'Ajouter une photo'}
              </label>
              <label className={`${styles.upload} ${styles.uploadAlt}`}>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && void pickImage(e.target.files[0], true)} />
                {busy === 'fond' ? 'Envoi…' : 'Mettre une photo en fond'}
              </label>
            </section>
          ) : panel === 'fond' ? (
            <section>
              <h3 className={styles.heading}>Couleur</h3>
              <Swatches value={design.bg.color} onPick={(c) => c && setBg({ color: c })} />
              <h3 className={styles.heading}>Motif</h3>
              <div className={styles.chips}>
                {PATTERNS.map((p) => (
                  <button key={p.id} type="button" aria-pressed={design.bg.pattern === p.id} onClick={() => setBg({ pattern: p.id })}>
                    {p.label}
                  </button>
                ))}
              </div>
              {design.bg.pattern !== 'none' && (
                <>
                  <h3 className={styles.heading}>Couleur du motif</h3>
                  <Swatches value={design.bg.patternColor} onPick={(c) => c && setBg({ patternColor: c })} />
                </>
              )}
              <h3 className={styles.heading}>Photo de fond</h3>
              <label className={`${styles.upload} ${styles.uploadAlt}`}>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && void pickImage(e.target.files[0], true)} />
                {design.bg.image ? 'Changer la photo' : 'Choisir une photo'}
              </label>
              {design.bg.image && (
                <>
                  <Slider label="Assombrir" value={design.bg.dim * 100} min={0} max={80} onChange={(v) => setBg({ dim: v / 100 }, true)} onCommit={endSlider} format={(v) => `${Math.round(v)} %`} />
                  <button type="button" className={styles.textBtn} onClick={() => setBg({ image: null })}>
                    Retirer la photo
                  </button>
                </>
              )}
            </section>
          ) : (
            <section>
              <h3 className={styles.heading}>Stickers</h3>
              <div className={styles.shapes}>
                {SHAPES.map((s) => (
                  <button key={s.id} type="button" className={styles.shape} onClick={() => addSticker(s.id)}>
                    <ShapePreview shape={s.id} color="#F2C94C" />
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Réglages du calque choisi
function Inspector({
  layer,
  onChange,
  onCommit,
  onDuplicate,
  onDelete,
  onForward,
  onBackward,
  onReplace,
  onClose,
}: {
  layer: Layer
  onChange: (patch: Partial<Layer>, live?: boolean) => void
  onCommit: () => void
  onDuplicate: () => void
  onDelete: () => void
  onForward: () => void
  onBackward: () => void
  onReplace: (file: File) => void
  onClose: () => void
}) {
  return (
    <section className={styles.inspector}>
      <div className={styles.inspectorTop}>
        <button type="button" className={styles.textBtn} onClick={onClose}>
          ← Outils
        </button>
        <div className={styles.layerActions}>
          <button type="button" className={styles.iconBtn} onClick={onBackward} aria-label="Reculer">
            <Icon d="M12 5v14M5 12l7 7 7-7" />
          </button>
          <button type="button" className={styles.iconBtn} onClick={onForward} aria-label="Avancer">
            <Icon d="M12 19V5M5 12l7-7 7 7" />
          </button>
          <button type="button" className={styles.iconBtn} onClick={onDuplicate} aria-label="Dupliquer">
            <Icon d="M8 8h12v12H8zM4 16V4h12" />
          </button>
          <button type="button" className={`${styles.iconBtn} ${styles.danger}`} onClick={onDelete} aria-label="Supprimer">
            <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </button>
        </div>
      </div>

      {layer.kind === 'text' && (
        <>
          <textarea className={styles.textarea} value={layer.text} rows={2} onChange={(e) => onChange({ text: e.target.value } as Partial<TextLayer>, true)} onBlur={onCommit} />
          <div className={styles.fonts}>
            {FONTS.map((f) => (
              <button key={f.family} type="button" aria-pressed={layer.font === f.family} style={{ fontFamily: `"${f.family}"`, fontWeight: f.weight }} onClick={() => onChange({ font: f.family } as Partial<TextLayer>)}>
                {f.label}
              </button>
            ))}
          </div>
          <Slider label="Taille" value={layer.size} min={16} max={360} onChange={(v) => onChange({ size: v } as Partial<TextLayer>, true)} onCommit={onCommit} />
          <h3 className={styles.heading}>Couleur</h3>
          <Swatches value={layer.color} onPick={(c) => c && onChange({ color: c } as Partial<TextLayer>)} />
          <div className={styles.toggles}>
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} type="button" aria-pressed={layer.align === a} onClick={() => onChange({ align: a } as Partial<TextLayer>)} aria-label={a}>
                <Icon d={a === 'left' ? 'M4 6h16M4 12h10M4 18h14' : a === 'center' ? 'M4 6h16M7 12h10M5 18h14' : 'M4 6h16M10 12h10M6 18h14'} />
              </button>
            ))}
            <button type="button" aria-pressed={layer.upper} onClick={() => onChange({ upper: !layer.upper } as Partial<TextLayer>)}>
              AA
            </button>
            <button type="button" aria-pressed={layer.shadow} onClick={() => onChange({ shadow: !layer.shadow } as Partial<TextLayer>)}>
              Ombre
            </button>
          </div>
          <Slider label="Espacement" value={layer.letter * 100} min={-5} max={40} onChange={(v) => onChange({ letter: v / 100 } as Partial<TextLayer>, true)} onCommit={onCommit} />
          <Slider label="Interligne" value={layer.line * 100} min={70} max={160} onChange={(v) => onChange({ line: v / 100 } as Partial<TextLayer>, true)} onCommit={onCommit} format={(v) => (v / 100).toFixed(2)} />
          <h3 className={styles.heading}>Bandeau</h3>
          <Swatches value={layer.bg} allowNone onPick={(c) => onChange({ bg: c } as Partial<TextLayer>)} />
        </>
      )}

      {layer.kind === 'image' && (
        <>
          <label className={`${styles.upload} ${styles.uploadAlt}`}>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && onReplace(e.target.files[0])} />
            Remplacer la photo
          </label>
          <Slider label="Arrondi" value={layer.radius} min={0} max={Math.round(Math.min(layer.w, layer.h) / 2)} onChange={(v) => onChange({ radius: v } as Partial<ImageLayer>, true)} onCommit={onCommit} />
          <h3 className={styles.heading}>Bordure</h3>
          <Swatches value={layer.border} allowNone onPick={(c) => onChange({ border: c } as Partial<ImageLayer>)} />
        </>
      )}

      {layer.kind === 'sticker' && (
        <>
          <div className={styles.chips}>
            {SHAPES.map((s) => (
              <button key={s.id} type="button" aria-pressed={layer.shape === s.id} onClick={() => onChange({ shape: s.id } as Partial<StickerLayer>)}>
                {s.label}
              </button>
            ))}
          </div>
          <h3 className={styles.heading}>Couleur</h3>
          <Swatches value={layer.color} onPick={(c) => c && onChange({ color: c } as Partial<StickerLayer>)} />
          <input className={styles.input} value={layer.text} placeholder="Texte (facultatif)" maxLength={40} onChange={(e) => onChange({ text: e.target.value } as Partial<StickerLayer>, true)} onBlur={onCommit} />
          {layer.text && (
            <>
              <h3 className={styles.heading}>Couleur du texte</h3>
              <Swatches value={layer.textColor} onPick={(c) => c && onChange({ textColor: c } as Partial<StickerLayer>)} />
            </>
          )}
          <Slider label="Taille" value={layer.w} min={60} max={W} onChange={(v) => onChange({ w: v } as Partial<StickerLayer>, true)} onCommit={onCommit} format={(v) => `${Math.round(v)} × ${Math.round(stickerHeight({ shape: layer.shape, w: v }))}`} />
        </>
      )}

      <Slider label="Rotation" value={layer.rotate} min={-180} max={180} onChange={(v) => onChange({ rotate: v }, true)} onCommit={onCommit} format={(v) => `${Math.round(v)}°`} />
      <p className={styles.hint}>Astuce : fais glisser l’élément sur l’affiche, la poignée ronde l’agrandit, la flèche le fait tourner.</p>
    </section>
  )
}
