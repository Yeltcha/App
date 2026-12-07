const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

interface Props {
  /** Dates locales (AAAA-MM-JJ) des jours où une séance a été terminée. */
  trainedDays: Set<string>
  weeks?: number
}

/**
 * Les dernières semaines en petit calendrier : une ligne par semaine (lundi à dimanche),
 * un point par jour, un disque d'aube les jours d'entraînement.
 */
export function ActivityDots({ trainedDays, weeks = 4 }: Props) {
  const today = Temporal.Now.plainDateISO()
  const start = today.subtract({ days: today.dayOfWeek - 1 + 7 * (weeks - 1) })
  const rows = Array.from({ length: weeks }, (_, w) => {
    const monday = start.add({ days: 7 * w })
    return { key: monday.toString(), days: Array.from({ length: 7 }, (_, d) => monday.add({ days: d })) }
  })
  const count = [...trainedDays].filter((d) => Temporal.PlainDate.compare(Temporal.PlainDate.from(d), start) >= 0).length
  return (
    <div className="dots" role="img" aria-label={`${count} jour${count > 1 ? 's' : ''} d’entraînement sur les ${weeks} dernières semaines`}>
      {DAYS.map((d, i) => <span key={`j${i}`} className="weekday" aria-hidden="true">{d}</span>)}
      {rows.flatMap((row) => row.days.map((day) => {
        const iso = day.toString()
        const cmp = Temporal.PlainDate.compare(day, today)
        const cls = ['dot', trainedDays.has(iso) && 'on', cmp === 0 && 'is-today', cmp > 0 && 'future'].filter(Boolean).join(' ')
        return (
          <span key={iso} className="day" aria-hidden="true" title={day.toLocaleString('fr-FR', { day: 'numeric', month: 'long' })}>
            <span className={cls} />
          </span>
        )
      }))}
    </div>
  )
}
