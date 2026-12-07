import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useGyms } from '../lib/queries'
import { useViewedAthlete } from '../lib/athletes'
import { AthletePicker } from '../components/AthletePicker'
import type { SessionSummary } from '../lib/types'
import { SessionFoldCard } from '../components/SessionRow'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { Icon } from '../components/Icon'
import { formatLongDate, localDateOf, todayISO } from '../lib/dates'
import { formatMonth, formatMonthName, monthOf, monthWeeks, shiftMonth } from '../lib/calendar'
import { SESSION_KIND_LABELS, sessionKinds, sessionNames } from '../lib/sessionKinds'

const WEEKDAYS = [
  { short: 'L', long: 'lundi' }, { short: 'M', long: 'mardi' }, { short: 'M', long: 'mercredi' },
  { short: 'J', long: 'jeudi' }, { short: 'V', long: 'vendredi' }, { short: 'S', long: 'samedi' }, { short: 'D', long: 'dimanche' },
]

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

/**
 * Historique en calendrier : un mois à la fois, les jours d'entraînement allumés.
 * On choisit un jour pour voir ses séances (sans jour choisi : toutes celles du mois),
 * et on filtre sur le nom d'une séance. Mois, jour et séance restent dans l'adresse (retour arrière).
 */
export default function HistoryPage() {
  const view = useViewedAthlete()
  const { athleteId } = view
  const gyms = byId(useGyms().data)
  const [params, setParams] = useSearchParams()
  // Cartes de séance dépliées (repliées par défaut : nom, date, durée et séries suffisent)
  const [opened, setOpened] = useState<Set<string>>(() => new Set())
  const toggleOpen = (id: string) => setOpened((prev) => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const summaries = useQuery({
    queryKey: ['summaries', athleteId, 'all'],
    enabled: Boolean(athleteId),
    queryFn: async () =>
      unwrap(await supabase.from('session_summaries').select('*').eq('athlete_id', athleteId!)
        .order('started_at', { ascending: false }).limit(1000)) as SessionSummary[],
  })

  const all = useMemo(() => (summaries.data ?? []).map((s) => ({ ...s, day: localDateOf(s.started_at), kinds: sessionKinds(s) })), [summaries.data])
  const names = useMemo(() => sessionNames(summaries.data ?? []), [summaries.data])
  const nameParam = params.get('seance')
  const name = nameParam !== null && names.some((n) => n.name === nameParam) ? nameParam : null
  const filtered = name !== null ? all.filter((s) => s.name === name) : all
  const byDay = new Map<string, typeof filtered>()
  for (const s of filtered) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s])

  const today = todayISO()
  const thisMonth = monthOf(today)
  const dayParam = params.get('jour')
  const day = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null
  const monthParam = params.get('mois')
  // Mois affiché : celui de l'adresse, sinon celui du jour choisi, sinon celui de la dernière séance
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : day ? monthOf(day) : filtered[0] ? monthOf(filtered[0].day) : thisMonth
  const firstMonth = all.length ? monthOf(all.at(-1)!.day) : thisMonth
  const monthSessions = filtered.filter((s) => monthOf(s.day) === month)
  const selected = day && monthOf(day) === month ? day : null
  const shown = selected ? byDay.get(selected) ?? [] : monthSessions

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true })
  }
  // Changer de filtre repart du mois de la dernière séance de ce nom
  const chooseName = (value: string | null) => update({ seance: value, mois: null, jour: null })
  const goToMonth = (value: string) => update({ mois: value, jour: null })
  const chooseDay = (value: string) => update({ mois: monthOf(value), jour: value === selected ? null : value })

  return (
    <div className="stack-lg">
      <h1>Historique</h1>
      {view.coachView && view.athletes.length > 0 && <AthletePicker athletes={view.athletes} value={athleteId} onChange={view.choose} />}
      {view.noAthlete && <Empty>Aucun athlète suivi pour l’instant. Invite-en un depuis la page Athlètes.</Empty>}
      {summaries.isPending && athleteId && <Loading />}
      <ErrorMessage error={summaries.error} />
      {summaries.data?.length === 0 && <Empty>Aucune séance terminée pour l’instant. Termine ta première séance pour la retrouver ici.</Empty>}

      {all.length > 0 && (
        <>
          {names.length > 1 && (
            <div className={`field history-filter${name !== null ? ' active' : ''}`}>
              <label htmlFor="history-name">Séance</label>
              <div className="filter-select">
                {/* La valeur d'une option est l'index du nom : un nom peut être vide ou contenir n'importe quel caractère */}
                <select id="history-name" value={name === null ? '' : String(names.findIndex((n) => n.name === name))}
                  onChange={(e) => chooseName(e.target.value === '' ? null : names[Number(e.target.value)]?.name ?? null)}>
                  <option value="">Toutes les séances ({all.length})</option>
                  {names.map((n, i) => (
                    <option key={n.name} value={String(i)}>{n.name} ({n.count})</option>
                  ))}
                </select>
                <Icon name="chevron" />
              </div>
            </div>
          )}

          <section className="card history-calendar" aria-labelledby="month-title">
            <div className="calendar-head">
              <button type="button" className="icon-button calendar-nav prev" aria-label="Mois précédent"
                disabled={month <= firstMonth} onClick={() => goToMonth(shiftMonth(month, -1))}>
                <Icon name="chevron" />
              </button>
              <div className="calendar-title">
                <h2 id="month-title" aria-live="polite">{formatMonth(month)}</h2>
                <p className="muted small">
                  {monthSessions.length === 0
                    ? `Aucune séance${name !== null ? ` « ${name} »` : ''} ce mois-ci`
                    : `${plural(monthSessions.length, 'séance')} en ${plural(new Set(monthSessions.map((s) => s.day)).size, 'jour')}`}
                </p>
              </div>
              <button type="button" className="icon-button calendar-nav next" aria-label="Mois suivant"
                disabled={month >= thisMonth} onClick={() => goToMonth(shiftMonth(month, 1))}>
                <Icon name="chevron" />
              </button>
            </div>
            <table className="calendar" aria-labelledby="month-title">
              <thead>
                <tr>{WEEKDAYS.map((d) => <th key={d.long} scope="col"><abbr title={d.long}>{d.short}</abbr></th>)}</tr>
              </thead>
              <tbody>
                {monthWeeks(month).map((week, w) => (
                  <tr key={w}>
                    {week.map((date, i) => {
                      if (!date) return <td key={i} />
                      const count = byDay.get(date)?.length ?? 0
                      const label = `${formatLongDate(date)}${count ? `, ${plural(count, 'séance')}` : ''}`
                      const cls = ['calendar-day', count > 0 && 'trained', date === today && 'is-today', date === selected && 'selected'].filter(Boolean).join(' ')
                      const number = Number(date.slice(8))
                      return (
                        <td key={date}>
                          {count > 0 ? (
                            <button type="button" className={cls} aria-label={label} aria-pressed={date === selected} onClick={() => chooseDay(date)}>
                              <span className="calendar-number">{number}</span>
                              <span className="calendar-marks" aria-hidden="true">
                                {Array.from({ length: Math.min(count, 3) }, (_, k) => <span key={k} />)}
                              </span>
                            </button>
                          ) : (
                            <span className={cls}><span className="calendar-number">{number}</span></span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {month !== thisMonth && (
              <button type="button" className="link calendar-today" onClick={() => goToMonth(thisMonth)}>Revenir à aujourd’hui</button>
            )}
          </section>

          <section className="stack" aria-labelledby="day-title">
            <div className="section-head history-day-head">
              <h2 id="day-title">{selected ? formatLongDate(selected) : `Séances de ${formatMonthName(month)}`}</h2>
              {selected && <button type="button" className="link" onClick={() => update({ jour: null })}>Tout le mois</button>}
            </div>
            {shown.length === 0 ? (
              <Empty>
                {selected ? 'Aucune séance ce jour-là.' : `Aucune séance${name !== null ? ` « ${name} »` : ''} en ${formatMonthName(month)}.`}
                {!selected && filtered[0] && monthOf(filtered[0].day) !== month && (
                  <> <button type="button" className="link" onClick={() => chooseDay(filtered[0].day)}>Voir la dernière, le {formatLongDate(filtered[0].day)}</button></>
                )}
              </Empty>
            ) : (
              <ul className="plain-list session-list" aria-labelledby="day-title">
                {shown.map((s) => (
                  <li key={s.session_id}>
                    <SessionFoldCard summary={s} kinds={s.kinds.map((k) => SESSION_KIND_LABELS[k])}
                      gymName={s.gym_id ? gyms.get(s.gym_id)?.name : undefined}
                      open={opened.has(s.session_id)} onToggle={() => toggleOpen(s.session_id)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
