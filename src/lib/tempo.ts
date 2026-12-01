/**
 * Tempo d'exécution, facultatif : « 3-1-X-0 » = 3 s de descente, 1 s de pause
 * en bas, montée explosive (X), pas de pause en haut.
 */

const PHASE = /^(\d{1,2}|X)$/

/**
 * Lit un tempo saisi (« 3-1-x-0 », « 3 1 X 0 », « 31X0 »…) et le remet au
 * format « 3-1-X-0 ». Vide : null (pas de tempo). Illégal : undefined.
 */
export function parseTempo(input: string): string | null | undefined {
  const text = input.trim().toUpperCase()
  if (!text) return null
  let phases = text.split(/\s*[-–—\s./:]\s*/).filter(Boolean)
  // « 31X0 » : quatre caractères collés
  if (phases.length === 1 && /^[\dX]{4}$/.test(text)) phases = [...text]
  if (phases.length !== 4 || !phases.every((p) => PHASE.test(p))) return undefined
  return phases.map((p) => (p === 'X' ? 'X' : String(Number(p)))).join('-')
}

const seconds = (p: string) => `${p} s`

/** « 3 s de descente · 1 s en bas · montée explosive · sans pause en haut » */
export function describeTempo(tempo: string): string {
  const [down, bottom, up, top] = tempo.split('-')
  const pause = (p: string, where: string) => (p === '0' || p === 'X' ? `sans pause ${where}` : `${seconds(p)} ${where}`)
  return [
    down === 'X' ? 'descente rapide' : `${seconds(down)} de descente`,
    pause(bottom, 'en bas'),
    up === 'X' ? 'montée explosive' : `${seconds(up)} de montée`,
    pause(top, 'en haut'),
  ].join(' · ')
}

/** Écriture courte pour les petites cases : « 31X0 » (les tirets restent si un temps dépasse 9 s). */
export function compactTempo(tempo: string): string {
  const phases = tempo.split('-')
  return phases.every((p) => p.length === 1) ? phases.join('') : tempo
}
