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

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { name: IllustrationName }

/** Illustration de /public/illustrations ; ne rend rien si le fichier est absent. */
export function Illustration({ name, alt = '', ...props }: Props) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <img
      src={`/illustrations/${name}.webp`}
      alt={alt}
      decoding="async"
      onError={() => setFailed(true)}
      {...props}
    />
  )
}
