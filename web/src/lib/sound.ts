// Sons de Findly (Web Audio : aucun fichier à télécharger).
// iPhone : le son n'est possible qu'après un toucher. unlockAudio() est appelée par les
// boutons « Partager ma position » et « Activer le son ».

let context: AudioContext | null = null

type WindowWithWebkitAudio = Window & { webkitAudioContext?: typeof AudioContext }

/** À appeler depuis un toucher. Renvoie false si le son est indisponible. */
export function unlockAudio(): boolean {
  try {
    if (!context) {
      const Ctor = window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext
      if (!Ctor) return false
      context = new Ctor()
    }
    if (context.state === 'suspended') void context.resume()
    // Un son muet joué pendant le toucher débloque définitivement l'audio sur iOS.
    const buffer = context.createBuffer(1, 1, 22_050)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.start(0)
    return true
  } catch {
    return false
  }
}

export function audioReady(): boolean {
  return context !== null && context.state === 'running'
}

/** Un bip court (radar de recul). */
export function beep(frequency = 880, durationMs = 90, volume = 0.25): void {
  if (!context || context.state !== 'running') return
  const now = context.currentTime
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = 'sine'
  osc.frequency.value = frequency
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(volume, now + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000)
  osc.connect(gain).connect(context.destination)
  osc.start(now)
  osc.stop(now + durationMs / 1000 + 0.02)
}

/** Sonnerie forte et alternée pendant `durationMs` (« Fais sonner son téléphone »). */
export function ring(durationMs = 5000): void {
  if (!context || context.state !== 'running') return
  const start = context.currentTime
  const end = start + durationMs / 1000
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = 'square'
  for (let t = start, high = true; t < end; t += 0.18, high = !high) {
    osc.frequency.setValueAtTime(high ? 1320 : 990, t)
  }
  gain.gain.setValueAtTime(0.5, start)
  gain.gain.setValueAtTime(0.5, end - 0.05)
  gain.gain.linearRampToValueAtTime(0, end)
  osc.connect(gain).connect(context.destination)
  osc.start(start)
  osc.stop(end)
}
