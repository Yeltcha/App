import type { SessionSummary } from './types'

/** Types de séance pour filtrer l'historique ; une séance peut en avoir plusieurs (ex. programme + force). */
export type SessionKind = 'programme' | 'bonus' | 'libre' | 'force' | 'bodybuilding' | 'cardio' | 'test-1rm'

export const SESSION_KINDS: { value: SessionKind; label: string }[] = [
  { value: 'programme', label: 'Programme' },
  { value: 'bonus', label: 'Bonus' },
  { value: 'libre', label: 'Libre' },
  { value: 'force', label: 'Force' },
  { value: 'bodybuilding', label: 'Bodybuilding' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'test-1rm', label: 'Test 1RM' },
]

export const SESSION_KIND_LABELS = Object.fromEntries(SESSION_KINDS.map((k) => [k.value, k.label])) as Record<SessionKind, string>

export function isSessionKind(value: string | null): value is SessionKind {
  return SESSION_KINDS.some((k) => k.value === value)
}

/**
 * Types d'une séance terminée : son origine (programme, bonus ou libre),
 * les spécialités de ses séries faites, et un test 1RM validé.
 */
export function sessionKinds(s: Pick<SessionSummary, 'workout_id' | 'is_bonus' | 'specialties' | 'has_1rm_test'>): SessionKind[] {
  const kinds: SessionKind[] = [s.workout_id ? (s.is_bonus ? 'bonus' : 'programme') : 'libre']
  for (const specialty of ['force', 'bodybuilding', 'cardio'] as const) {
    if (s.specialties?.includes(specialty)) kinds.push(specialty)
  }
  if (s.has_1rm_test) kinds.push('test-1rm')
  return kinds
}

/** Filtres utiles : seulement les types présents dans l'historique, dans l'ordre de SESSION_KINDS. */
export function availableKinds(summaries: Parameters<typeof sessionKinds>[0][]): SessionKind[] {
  const present = new Set(summaries.flatMap(sessionKinds))
  return SESSION_KINDS.map((k) => k.value).filter((k) => present.has(k))
}
