import styles from './charts.module.css'

/** Barres par jour, façon cartoon (contour sombre, sommets arrondis). */
export function BarChart({ values, labels, color }: { values: number[]; labels: string[]; color: string }) {
  const max = Math.max(1, ...values)
  const width = 640
  const height = 180
  const gap = 4
  const bar = (width - gap * (values.length - 1)) / Math.max(1, values.length)
  return (
    <div className={styles.chart}>
      <svg viewBox={`0 0 ${width} ${height + 26}`} role="img" aria-label="Évolution par jour" preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map((r) => (
          <line key={r} x1={0} x2={width} y1={height * (1 - r)} y2={height * (1 - r)} className={styles.gridLine} />
        ))}
        {values.map((v, i) => {
          const h = v === 0 ? 3 : Math.max(8, (v / max) * (height - 8))
          const x = i * (bar + gap)
          return (
            <g key={i}>
              <rect x={x} y={height - h} width={bar} height={h} rx={Math.min(6, bar / 2)} fill={v === 0 ? 'var(--surface-2)' : color} stroke="#000" strokeWidth={v === 0 ? 0 : 2}>
                <title>{`${labels[i]} : ${v}`}</title>
              </rect>
            </g>
          )
        })}
        {[0, Math.floor(values.length / 2), values.length - 1].map((i) => (
          <text key={i} x={i * (bar + gap) + bar / 2} y={height + 20} className={styles.axis} textAnchor={i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle'}>
            {labels[i]}
          </text>
        ))}
      </svg>
      <span className={styles.max}>max {max}</span>
    </div>
  )
}

/** Jauge horizontale épaisse : vert, puis jaune à 50 %, rouge à 80 %. */
export function Gauge({ ratio }: { ratio: number }) {
  const r = Math.max(0, Math.min(1, ratio))
  const color = r >= 0.8 ? 'var(--danger)' : r >= 0.5 ? '#F2C94C' : 'var(--success)'
  return (
    <span className={styles.gauge} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r * 100)}>
      <span className={styles.gaugeFill} style={{ width: `${Math.max(3, r * 100)}%`, background: color }} />
      <span className={styles.gaugeMark} aria-hidden="true" />
    </span>
  )
}

/** Avatar simple : initiale sur la couleur du compte. */
export function Initial({ name, color, size = 44 }: { name: string; color: string; size?: number }) {
  return (
    <span className={styles.initial} style={{ width: size, height: size, background: color, fontSize: size * 0.42 }} aria-hidden="true">
      {(name.trim()[0] ?? '?').toUpperCase()}
    </span>
  )
}
