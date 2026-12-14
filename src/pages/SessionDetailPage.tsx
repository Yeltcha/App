import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useExercises } from '../lib/queries'
import type { Session, SessionExerciseNote, SessionSet } from '../lib/types'
import { formatDuration, formatLongDate, localDateOf } from '../lib/dates'
import { estimate1RM, formatKg, formatNumber } from '../lib/numbers'
import { dropShare, dropStepLabel, dropsLabel, setTotals } from '../lib/dropSet'
import { formatRpe } from '../lib/rpe'
import { SET_KIND_LABELS } from '../lib/setPlan'
import { groupLabel, sessionSupersets, slotLabel } from '../lib/superset'
import { gripLabel } from '../lib/grips'
import { groupByExercise } from '../lib/sessionSets'
import { setupLabel } from '../lib/machines'
import { ConfirmDialog } from '../components/Dialog'
import { describeTempo } from '../lib/tempo'
import { describeCardio, describeSessionCardio, metricsOf, sessionTarget } from '../lib/cardio'
import { ErrorMessage, Loading } from '../components/Feedback'
import { DeleteButton } from '../components/Icon'

export default function SessionDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const exercises = byId(useExercises().data)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const data = useQuery({
    queryKey: ['session-detail', id],
    queryFn: async () => {
      const session = unwrap(await supabase.from('sessions').select('*').eq('id', id!).single()) as Session
      const sets = unwrap(await supabase.from('session_sets').select('*').eq('session_id', id!)
        .order('exercise_position').order('set_number')) as SessionSet[]
      const notes = unwrap(await supabase.from('session_exercise_notes').select('*').eq('session_id', id!)) as SessionExerciseNote[]
      return { session, sets, notes: new Map(notes.map((n) => [n.exercise_position, n.note])) }
    },
  })

  if (data.isPending) return <Loading />
  if (data.error) return <ErrorMessage error={data.error} />
  const { session, sets, notes } = data.data

  const groups = groupByExercise(sets)
  // Une série et ses drops comptent pour une série ; les drops comptent dans le volume, leur part à côté
  const totals = setTotals(sets)
  const share = dropShare(totals.volumeKg, totals.dropVolumeKg)
  const supersets = sessionSupersets(groups.map(([position, g]) => ({ position, group: g[0].superset_group })))

  async function remove() {
    setConfirming(false)
    const { error } = await supabase.from('sessions').delete().eq('id', session.id)
    if (error) return setError(error.message)
    await queryClient.invalidateQueries()
    navigate('/historique')
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <h1>{session.name}</h1>
        <p className="muted">{formatLongDate(localDateOf(session.started_at))}</p>
        <dl className="session-facts">
          {session.ended_at && (
            <div className="fact"><dt>durée</dt><dd>{formatDuration(Date.parse(session.started_at), Date.parse(session.ended_at))}</dd></div>
          )}
          <div className="fact"><dt>séries</dt><dd>{totals.sets}</dd></div>
          {totals.drops > 0 && <div className="fact"><dt>drop sets</dt><dd>{totals.drops}</dd></div>}
          {totals.volumeKg > 0 && (
            <div className="fact"><dt>volume{share !== null ? `, dont ${share} % en drops` : ''}</dt><dd>{formatKg(totals.volumeKg)}</dd></div>
          )}
          {session.rpe && <div className="fact"><dt>RPE</dt><dd>{session.rpe}/10</dd></div>}
        </dl>
        {session.notes && <p className="notes">{session.notes}</p>}
      </header>
      <ErrorMessage error={error} />

      {groups.map(([pos, group]) => {
        const slot = supersets.get(pos)
        const ex = exercises.get(group[0].exercise_id)
        // Même tempo partout : affiché une fois sur l'exercice, sinon série par série
        const sameTempo = group.every((s) => s.tempo === group[0].tempo)
        const tempo = sameTempo ? group[0].tempo : null
        // Les drop sets (charge allégée, enchaînés sans repos) ne comptent pas pour le 1RM estimé
        const exTotals = setTotals(group)
        const best = group[0].specialty === 'cardio' ? 0 : Math.max(0, ...group.filter((s) => s.set_kind !== 'drop').map((s) => estimate1RM(Number(s.weight_kg), s.reps) ?? 0))
        return (
          <section key={pos} className="card" aria-labelledby={`d-${pos}`}>
            <h2 id={`d-${pos}`}>{slot && <span className="superset-tag" title={groupLabel(slot)}>{slotLabel(slot)}</span>}{ex?.name}</h2>
            {gripLabel(group[0]) && <p className="small"><span className="grip-chip">{gripLabel(group[0])}</span></p>}
            {ex?.requires_equipment && <p className="muted small">{setupLabel(ex, { position: group[0].machine_position, brand: group[0].machine_brand })}</p>}
            {tempo && <p className="muted small" title={describeTempo(tempo)}><span className="tempo-chip">Tempo {tempo}</span></p>}
            <ol className="set-summary">
              {group.map((s) => (
                <li key={s.id}>
                  {s.set_kind !== 'normal' && (
                    <span className="set-kind">{SET_KIND_LABELS[s.set_kind]}{s.set_kind === 'backoff' && s.backoff_pct !== null ? ` −${formatNumber(Number(s.backoff_pct))} %` : ''}{s.work_pct != null ? ` ${formatNumber(Number(s.work_pct))} %` : ''}{s.set_kind === 'drop' && (s.drop_pct != null || s.drop_kg != null) ? ` ${dropStepLabel(s.drop_pct, s.drop_kg)}` : ''}</span>
                  )}
                  {s.specialty === 'cardio'
                    ? <>{describeSessionCardio(s)}{metricsOf(sessionTarget(s)).length > 0 && <span className="set-rpe"> (objectif {describeCardio(sessionTarget(s))})</span>}</>
                    : `${formatKg(Number(s.weight_kg))} × ${s.reps}`}
                  {!sameTempo && s.tempo && <span className="set-rpe" title={describeTempo(s.tempo)}> · tempo {s.tempo}</span>}
                  {s.rpe !== null && <span className="set-rpe"> · RPE {formatRpe(Number(s.rpe))}{s.target_rpe !== null ? ` (cible ${formatRpe(Number(s.target_rpe))})` : ''}</span>}
                </li>
              ))}
            </ol>
            {(best > 0 || exTotals.drops > 0) && (
              <p className="small muted">
                {best > 0 && <>1RM estimé : {formatKg(best)}</>}
                {best > 0 && exTotals.drops > 0 && ' · '}
                {exTotals.drops > 0 && <>{dropsLabel(exTotals.drops)} : {formatKg(exTotals.dropVolumeKg)} sur {formatKg(exTotals.volumeKg)} de volume</>}
              </p>
            )}
            {notes.get(pos) && <p className="exercise-comment"><span className="visually-hidden">Commentaire : </span>{notes.get(pos)}</p>}
          </section>
        )
      })}

      <DeleteButton label="Supprimer cette séance" onClick={() => setConfirming(true)} />
      <ConfirmDialog open={confirming} title="Supprimer la séance ?" message="Cette séance et ses séries seront définitivement supprimées."
        confirmLabel="Supprimer" onConfirm={remove} onCancel={() => setConfirming(false)} />
    </div>
  )
}
