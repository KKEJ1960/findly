// Voix du guidage : synthèse vocale du navigateur (aucun service externe, rien n'est envoyé).
// iPhone : la première phrase doit être dite pendant un toucher (« Démarrer »).

let frenchVoice: SpeechSynthesisVoice | null = null

function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null
  if (frenchVoice) return frenchVoice
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('fr'))
  // Une voix française « naturelle » si le système en propose une, sinon la première.
  frenchVoice = voices.find((v) => /natural|premium|enhanced|amélioré|google/i.test(v.name)) ?? voices.find((v) => v.lang === 'fr-FR') ?? voices[0] ?? null
  return frenchVoice
}

if (typeof speechSynthesis !== 'undefined') {
  speechSynthesis.addEventListener?.('voiceschanged', () => {
    frenchVoice = null
    pickVoice()
  })
}

export function voiceSupported(): boolean {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'
}

/**
 * Dit une phrase. Par défaut elle remplace celle en cours (on n'accumule jamais de retard) ;
 * `queue` : elle attend la fin de la phrase en cours (« C'est parti ! » puis la suite).
 */
export function speak(text: string, { queue = false }: { queue?: boolean } = {}): void {
  if (!voiceSupported()) return
  try {
    if (!queue) speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'fr-FR'
    const voice = pickVoice()
    if (voice) u.voice = voice
    u.rate = 1.02
    u.pitch = 1
    speechSynthesis.speak(u)
  } catch {
    // voix indisponible : le guidage reste affiché
  }
}

export function stopSpeaking(): void {
  if (voiceSupported()) speechSynthesis.cancel()
}
