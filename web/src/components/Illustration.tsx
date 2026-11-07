import { useState, type ImgHTMLAttributes } from 'react'

export type IllustrationName =
  | 'hero'
  | 'welcome'
  | 'personnage'
  | 'blip'
  | 'empty-requests'
  | 'add-friend'
  | 'empty-friends'
  | 'found'

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  name: IllustrationName
  /** Image de secours si `name` est absente (fichier pas encore ajouté). */
  fallback?: IllustrationName
}

/** Illustration de /public/illustrations ; ne rend rien si le fichier (et son secours) est absent. */
export function Illustration({ name, fallback, alt = '', ...props }: Props) {
  const [failed, setFailed] = useState<IllustrationName[]>([])
  const current = !failed.includes(name) ? name : fallback && !failed.includes(fallback) ? fallback : null
  if (!current) return null
  return (
    <img
      key={current}
      src={`/illustrations/${current}.webp`}
      alt={alt}
      decoding="async"
      onError={() => setFailed((list) => [...list, current])}
      {...props}
    />
  )
}
