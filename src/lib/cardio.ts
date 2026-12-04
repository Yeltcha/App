/**
 * Cardio : objectifs d'un intervalle (temps, distance, calories, watts),
 * lecture des saisies et affichage en clair.
 */
import { parseDecimal } from './numbers'

export type CardioMetric = 'duration_sec' | 'distance_m' | 'calories' | 'watts'

export const CARDIO_METRICS: CardioMetric[] = ['duration_sec', 'distance_m', 'calories', 'watts']

/** Libellés des champs */
export const CARDIO_LABELS: Record<CardioMetric, string> = {
  duration_sec: 'Temps',
  distance_m: 'Distance (m)',
  calories: 'Calories',
  watts: 'Watts',
}

/** Libellés courts (colonnes de tableau) */
export const CARDIO_SHORT: Record<CardioMetric, string> = {
  duration_sec: 'Temps',
  distance_m: 'm',
  calories: 'cal',
  watts: 'W',
}

/** Bornes acceptées (entiers) */
export const CARDIO_LIMITS: Record<CardioMetric, [number, number]> = {
  duration_sec: [1, 6 * 3600],
  distance_m: [1, 100_000],
  calories: [1, 5000],
  watts: [1, 3000],
}

/** Objectifs d'un intervalle : au moins un est renseigné */
export type CardioTarget = Record<CardioMetric, number | null>

export const emptyCardio = (): CardioTarget => ({ duration_sec: null, distance_m: null, calories: null, watts: null })

/** Champs texte d'un intervalle en cours d'édition */
export interface CardioFields { time: string; distance: string; calories: string; watts: string }

export const emptyCardioFields = (): CardioFields => ({ time: '', distance: '', calories: '', watts: '' })

const num = (v: unknown) => (v == null || v === '' ? null : Number(v))

/**
 * Objectifs cardio d'une série programmée. Les anciens plans n'ont que des minutes
 * (rep_min) : elles deviennent l'objectif de temps.
 */
export function cardioTarget(set: { rep_min: number } & Partial<Record<CardioMetric, number | null>>): CardioTarget {
  const t: CardioTarget = {
    duration_sec: num(set.duration_sec), distance_m: num(set.distance_m), calories: num(set.calories), watts: num(set.watts),
  }
  if (CARDIO_METRICS.every((m) => t[m] === null) && set.rep_min > 0) t.duration_sec = set.rep_min * 60
  return t
}

/** Les objectifs renseignés, dans l'ordre d'affichage */
export const metricsOf = (t: Partial<CardioTarget>): CardioMetric[] => CARDIO_METRICS.filter((m) => t[m] != null)

/** Colonnes à montrer pour plusieurs intervalles : tout objectif présent au moins une fois (le temps sinon). */
export function metricsUsed(targets: Partial<CardioTarget>[]): CardioMetric[] {
  const used = CARDIO_METRICS.filter((m) => targets.some((t) => t[m] != null))
  return used.length > 0 ? used : ['duration_sec']
}

/**
 * Lit une durée : « 1:30 », « 1:05:00 », « 30 s », « 20 min », « 1 min 30 », « 1 h », « 1h15 ».
 * Un nombre seul est en minutes. null : vide ; undefined : invalide ou hors bornes.
 */
export function parseDuration(input: string): number | null | undefined {
  const text = input.trim().toLowerCase().replace(',', '.').replace(/\s+/g, ' ')
  if (text === '') return null
  let sec: number | null = null
  let m: RegExpMatchArray | null
  if ((m = text.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/))) {
    sec = m[3] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2])
  } else if ((m = text.match(/^(\d+(?:\.\d+)?) ?(?:s|sec|secs|secondes?|")$/))) {
    sec = Number(m[1])
  } else if ((m = text.match(/^(\d+(?:\.\d+)?) ?(?:min|mn|minutes?|m|')?$/))) {
    sec = Number(m[1]) * 60
  } else if ((m = text.match(/^(\d+) ?(?:min|mn|m|') ?([0-5]?\d) ?(?:s|sec|")?$/))) {
    sec = Number(m[1]) * 60 + Number(m[2])
  } else if ((m = text.match(/^(\d+(?:\.\d+)?) ?h(?: ?([0-5]?\d) ?(?:min|mn)?)?$/))) {
    sec = Number(m[1]) * 3600 + Number(m[2] ?? 0) * 60
  }
  if (sec === null) return undefined
  sec = Math.round(sec)
  const [min, max] = CARDIO_LIMITS.duration_sec
  return sec >= min && sec <= max ? sec : undefined
}

const pad = (n: number) => String(n).padStart(2, '0')

/** « 30 s », « 20 min », « 1:30 », « 1:05:00 » (relu tel quel par parseDuration) */
export function formatDuration(sec: number): string {
  const s = Math.round(sec)
  if (s < 60) return `${s} s`
  const h = Math.floor(s / 3600)
  const min = Math.floor((s % 3600) / 60)
  const rest = s % 60
  if (h > 0) return `${h}:${pad(min)}:${pad(rest)}`
  if (rest === 0) return `${min} min`
  return `${min}:${pad(rest)}`
}

const int = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Valeur d'un objectif avec son unité : « 2 000 m », « 20 cal », « 250 W », « 1:30 » */
export function formatMetric(metric: CardioMetric, value: number): string {
  switch (metric) {
    case 'duration_sec': return formatDuration(value)
    case 'distance_m': return `${int.format(value)} m`
    case 'calories': return `${int.format(value)} cal`
    case 'watts': return `${int.format(value)} W`
  }
}

/** « 500 m en 1:45 à 300 W », « 30 s à 300 W », « 20 cal », « 20 min » */
export function describeCardio(t: Partial<CardioTarget>): string {
  const parts: string[] = []
  if (t.distance_m != null) parts.push(formatMetric('distance_m', t.distance_m))
  if (t.calories != null) parts.push(`${parts.length ? 'et ' : ''}${formatMetric('calories', t.calories)}`)
  if (t.duration_sec != null) parts.push(`${parts.length ? 'en ' : ''}${formatDuration(t.duration_sec)}`)
  if (t.watts != null) parts.push(`${parts.length ? 'à ' : ''}${formatMetric('watts', t.watts)}`)
  return parts.join(' ') || 'Libre'
}

/** Texte d'un champ à éditer */
export function fieldText(metric: CardioMetric, value: number | null | undefined): string {
  if (value == null) return ''
  return metric === 'duration_sec' ? formatDuration(value) : String(value)
}

export const toCardioFields = (t: Partial<CardioTarget>): CardioFields => ({
  time: fieldText('duration_sec', t.duration_sec), distance: fieldText('distance_m', t.distance_m),
  calories: fieldText('calories', t.calories), watts: fieldText('watts', t.watts),
})

/** Lit un entier positif dans ses bornes. null : vide ; undefined : invalide. */
export function parseMetric(metric: CardioMetric, input: string): number | null | undefined {
  if (metric === 'duration_sec') return parseDuration(input)
  if (input.trim() === '') return null
  const value = parseDecimal(input)
  if (value === null || !Number.isInteger(value)) return undefined
  const [min, max] = CARDIO_LIMITS[metric]
  return value >= min && value <= max ? value : undefined
}

const FIELD_OF: Record<CardioMetric, keyof CardioFields> = {
  duration_sec: 'time', distance_m: 'distance', calories: 'calories', watts: 'watts',
}

const INVALID: Record<CardioMetric, string> = {
  duration_sec: 'temps invalide (par exemple 1:30, 30 s ou 20 min)',
  distance_m: 'distance invalide (en mètres, par exemple 500)',
  calories: 'calories invalides (un nombre entier, par exemple 20)',
  watts: 'watts invalides (un nombre entier, par exemple 250)',
}

/** Lit les objectifs d'un intervalle ; renvoie le message d'erreur (sans préfixe) si invalides. */
export function parseCardioFields(fields: CardioFields): CardioTarget | string {
  const t = emptyCardio()
  for (const metric of CARDIO_METRICS) {
    const value = parseMetric(metric, fields[FIELD_OF[metric]])
    if (value === undefined) return INVALID[metric]
    t[metric] = value
  }
  if (metricsOf(t).length === 0) return 'indique au moins un objectif (temps, distance, calories ou watts)'
  if (t.watts !== null && t.duration_sec === null && t.distance_m === null && t.calories === null) {
    return 'des watts se tiennent sur un temps, une distance ou des calories, ajoute l’un des trois'
  }
  return t
}

/** Minutes résumées (ancienne colonne « minutes par bloc ») */
export const cardioMinutes = (t: CardioTarget) =>
  t.duration_sec === null ? 1 : Math.min(100, Math.max(1, Math.round(t.duration_sec / 60)))

/** Deux intervalles aux mêmes objectifs */
export const sameCardio = (a: Partial<CardioTarget>, b: Partial<CardioTarget>) =>
  CARDIO_METRICS.every((m) => (a[m] ?? null) === (b[m] ?? null))

/** Colonnes d'une série de séance */
type SessionCardioColumns = Partial<Record<CardioMetric | `target_${CardioMetric}`, number | string | null>>

/** Objectifs d'un intervalle de séance */
export const sessionTarget = (s: SessionCardioColumns): CardioTarget => ({
  duration_sec: num(s.target_duration_sec), distance_m: num(s.target_distance_m),
  calories: num(s.target_calories), watts: num(s.target_watts),
})

/** Réalisé d'un intervalle de séance */
export const sessionDone = (s: SessionCardioColumns): CardioTarget => ({
  duration_sec: num(s.duration_sec), distance_m: num(s.distance_m), calories: num(s.calories), watts: num(s.watts),
})

/** Colonnes à écrire au démarrage : l'objectif, et le réalisé prérempli avec lui */
export function sessionCardioColumns(t: CardioTarget): Record<CardioMetric | `target_${CardioMetric}`, number | null> {
  return {
    target_duration_sec: t.duration_sec, target_distance_m: t.distance_m, target_calories: t.calories, target_watts: t.watts,
    duration_sec: t.duration_sec, distance_m: t.distance_m, calories: t.calories, watts: t.watts,
  }
}

/** Colonnes cardio d'une série, recopiées telles quelles (série ajoutée en séance) */
export function copySessionCardio(s: SessionCardioColumns): SessionCardioColumns {
  const out: SessionCardioColumns = {}
  for (const m of CARDIO_METRICS) {
    if (s[m] != null) out[m] = s[m]
    if (s[`target_${m}`] != null) out[`target_${m}`] = s[`target_${m}`]
  }
  return out
}

/** Colonnes de saisie d'un exercice cardio en séance : objectifs et réalisé présents, sinon temps et distance */
export function sessionMetrics(sets: SessionCardioColumns[]): CardioMetric[] {
  const used = CARDIO_METRICS.filter((m) => sets.some((s) => s[m] != null || s[`target_${m}`] != null))
  return used.length > 0 ? used : ['duration_sec', 'distance_m']
}

/** Réalisé en clair ; les anciennes séances cardio n'ont que des minutes (reps) */
export function describeSessionCardio(s: SessionCardioColumns & { reps: number }): string {
  const done = sessionDone(s)
  if (metricsOf(done).length === 0) return s.reps > 0 ? `${s.reps} min` : 'Libre'
  return describeCardio(done)
}
