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

/** « Fanion planté ! » : un petit « plop » suivi de deux notes joyeuses. */
export function plantSound(): void {
  if (!context || context.state !== 'running') return
  const now = context.currentTime
  const notes: [number, number, number][] = [
    // fréquence, début (s), durée (s)
    [220, 0, 0.12],
    [784, 0.12, 0.12],
    [1047, 0.22, 0.22],
  ]
  for (const [frequency, start, duration] of notes) {
    const osc = context.createOscillator()
    const gain = context.createGain()
    osc.type = start === 0 ? 'triangle' : 'sine'
    osc.frequency.setValueAtTime(frequency, now + start)
    if (start === 0) osc.frequency.exponentialRampToValueAtTime(110, now + start + duration)
    gain.gain.setValueAtTime(0, now + start)
    gain.gain.linearRampToValueAtTime(0.22, now + start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration)
    osc.connect(gain).connect(context.destination)
    osc.start(now + start)
    osc.stop(now + start + duration + 0.02)
  }
}

/** « Tu y es ! » : trois notes montantes. */
export function arrivedSound(): void {
  if (!context || context.state !== 'running') return
  const now = context.currentTime
  ;[523, 659, 784, 1047].forEach((frequency, i) => {
    const osc = context!.createOscillator()
    const gain = context!.createGain()
    const start = now + i * 0.11
    osc.type = 'sine'
    osc.frequency.value = frequency
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(0.2, start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25)
    osc.connect(gain).connect(context!.destination)
    osc.start(start)
    osc.stop(start + 0.27)
  })
}

/** Petit « tic » de sélection (choix d'une icône, d'une couleur). */
export function tick(): void {
  if (!context || context.state !== 'running') return
  const now = context.currentTime
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(1800, now)
  osc.frequency.exponentialRampToValueAtTime(900, now + 0.04)
  gain.gain.setValueAtTime(0.12, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05)
  osc.connect(gain).connect(context.destination)
  osc.start(now)
  osc.stop(now + 0.06)
}

/** « CLAC ! » du tampon : un bruit sec et grave. */
export function stampSound(): void {
  if (!context || context.state !== 'running') return
  const now = context.currentTime
  const length = Math.floor(context.sampleRate * 0.12)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
  const noise = context.createBufferSource()
  noise.buffer = buffer
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 900
  const gain = context.createGain()
  gain.gain.value = 0.8
  noise.connect(filter).connect(gain).connect(context.destination)
  noise.start(now)
  // Le « boum » du coup de tampon.
  const osc = context.createOscillator()
  const g2 = context.createGain()
  osc.frequency.setValueAtTime(160, now)
  osc.frequency.exponentialRampToValueAtTime(50, now + 0.15)
  g2.gain.setValueAtTime(0.5, now)
  g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
  osc.connect(g2).connect(context.destination)
  osc.start(now)
  osc.stop(now + 0.2)
}

/** Fanfare courte : passage de niveau ou badge débloqué. */
export function fanfare(): void {
  if (!context || context.state !== 'running') return
  const now = context.currentTime
  const notes: [number, number, number][] = [
    [523, 0, 0.12],
    [659, 0.12, 0.12],
    [784, 0.24, 0.12],
    [1047, 0.36, 0.38],
  ]
  for (const [frequency, start, duration] of notes) {
    for (const [type, detune] of [['square', 0], ['triangle', 7]] as const) {
      const osc = context.createOscillator()
      const gain = context.createGain()
      osc.type = type
      osc.frequency.value = frequency
      osc.detune.value = detune
      gain.gain.setValueAtTime(0, now + start)
      gain.gain.linearRampToValueAtTime(type === 'square' ? 0.05 : 0.12, now + start + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration)
      osc.connect(gain).connect(context.destination)
      osc.start(now + start)
      osc.stop(now + start + duration + 0.02)
    }
  }
}

/** Vibration courte, si le téléphone sait vibrer (Android). */
export function buzz(pattern: number | number[] = 8): void {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    // pas de vibration
  }
}
