/** Mois au format AAAA-MM d'une date AAAA-MM-JJ. */
export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7)
}

/** Mois décalé de `delta` mois (« 2026-01 », -1 → « 2025-12 »). */
export function shiftMonth(yearMonth: string, delta: number): string {
  return Temporal.PlainYearMonth.from(yearMonth).add({ months: delta }).toString()
}

/** « novembre 2026 » */
export function formatMonth(yearMonth: string): string {
  return Temporal.PlainYearMonth.from(yearMonth).toPlainDate({ day: 1 })
    .toLocaleString('fr-FR', { month: 'long', year: 'numeric' })
}

/** « novembre » */
export function formatMonthName(yearMonth: string): string {
  return Temporal.PlainYearMonth.from(yearMonth).toPlainDate({ day: 1 }).toLocaleString('fr-FR', { month: 'long' })
}

/**
 * Grille d'un mois, semaine par semaine du lundi au dimanche : la date (AAAA-MM-JJ)
 * de chaque jour du mois, null pour les cases avant le 1er et après le dernier jour.
 */
export function monthWeeks(yearMonth: string): (string | null)[][] {
  const month = Temporal.PlainYearMonth.from(yearMonth)
  const first = month.toPlainDate({ day: 1 })
  const cells: (string | null)[] = Array.from({ length: first.dayOfWeek - 1 }, () => null)
  for (let day = 1; day <= month.daysInMonth; day++) cells.push(month.toPlainDate({ day }).toString())
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}
