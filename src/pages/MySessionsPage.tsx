import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../lib/useAuth'
import { useActiveSession } from '../lib/sessions'
import { blockProgress, useMyProgram, useNextWorkout, type ProgramWithWorkouts } from '../lib/program'
import type { Workout } from '../lib/types'
import { Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { StartSessionPicker } from '../components/StartSessionPicker'
import { WorkoutPreview } from '../components/WorkoutPreview'

type ProgramWorkout = ProgramWithWorkouts['workouts'][number]

/**
 * Mes séances : le programme en cours de l'athlète, séance par séance, avec l'aperçu
 * de leurs exercices. La séance conseillée est mise en avant ; chacune se démarre d'ici.
 */
export default function MySessionsPage() {
  const { profile, isAutonomous } = useAuth()
  const userId = profile?.id
  const program = useMyProgram(userId)
  const next = useNextWorkout(userId)
  const active = useActiveSession(userId)
  // Fenêtre de démarrage : undefined = fermée ; null = séance libre
  const [picker, setPicker] = useState<{ key: number, initial: Workout | null } | undefined>(undefined)
  const openPicker = (initial: Workout | null) => setPicker((prev) => ({ key: (prev?.key ?? 0) + 1, initial }))

  if (program.isPending || next.isPending || active.isPending) return <Loading />
  if (program.error) return <ErrorMessage error={program.error} />

  const data = program.data
  const all = data?.workouts.filter((w) => !w.is_bonus) ?? []
  const bonus = data?.workouts.filter((w) => w.is_bonus) ?? []
  // Programmation par blocs : la semaine en cours d'abord, le reste replié
  const weekOf = blockProgress(data, next.data ?? all.filter((w) => w.block_id).at(-1))
  const cycle = weekOf ? all.filter((w) => !w.block_id || weekOf.weekWorkouts.includes(w)) : all
  const others = weekOf ? all.filter((w) => !cycle.includes(w)) : []

  const card = (w: ProgramWorkout, marker: string) => {
    const recommended = w.id === next.data?.id
    return (
      <li key={w.id}>
        <article className={`card my-workout${recommended ? ' recommended' : ''}`} aria-labelledby={`w-${w.id}`}>
          <header className="my-workout-head">
            <span className="my-workout-index" aria-hidden="true">{marker}</span>
            <h3 id={`w-${w.id}`}>{w.name}</h3>
            {recommended && <span className="badge">Conseillée</span>}
          </header>
          <WorkoutPreview items={w.preview} label={`Exercices de ${w.name}`} />
          {!active.data && (
            <button type="button" className={recommended ? 'primary my-workout-start' : 'my-workout-start'}
              onClick={() => openPicker(w)}>Démarrer {w.name}</button>
          )}
        </article>
      </li>
    )
  }

  return (
    <div className="stack-lg">
      <h1>Mes séances</h1>
      {data && (
        <div className="stack-sm">
          <p className="muted">Programme en cours : <strong>{data.name}</strong></p>
          {weekOf && <p className="workout-choices-title">{weekOf.block.name} · semaine {weekOf.week} sur {weekOf.block.weeks}</p>}
        </div>
      )}

      {active.data && (
        <p className="card row between wrap my-workout-active">
          <span>Séance en cours : <strong>{active.data.name}</strong></span>
          <Link to="/seance" className="button primary">Reprendre</Link>
        </p>
      )}

      {!data || data.workouts.length === 0 ? (
        <Empty>Aucun programme en cours pour l’instant. Lance une séance libre et choisis tes exercices au fil de l’eau.</Empty>
      ) : (
        <>
          {cycle.length > 0 && (
            <section className="stack" aria-labelledby="cycle-title">
              <h2 id="cycle-title">{weekOf ? 'Séances de la semaine' : 'Séances du programme'}</h2>
              <ol className="plain-list stack">
                {cycle.map((w, index) => card(w, w.block_id ? String(weekOf!.weekWorkouts.indexOf(w) + 1) : String(index + 1)))}
              </ol>
            </section>
          )}
          {others.length > 0 && (
            <details className="program-folder">
              <summary>Autres semaines du programme <span className="badge">{others.length}</span></summary>
              <ol className="plain-list stack">{others.map((w) => card(w, w.block_id ? `S${w.week}` : '·'))}</ol>
            </details>
          )}
          {bonus.length > 0 && (
            <section className="stack" aria-labelledby="bonus-title">
              <h2 id="bonus-title">Séances bonus</h2>
              <p className="hint">Hors du cycle, à faire au plaisir : elles ne changent pas la prochaine séance conseillée.</p>
              <ul className="plain-list stack">{bonus.map((w) => card(w, '★'))}</ul>
            </section>
          )}
        </>
      )}

      <div className="row wrap">
        {!active.data && <button type="button" className="free-session" onClick={() => openPicker(null)}>Démarrer une séance libre</button>}
        {isAutonomous && (
          <Link to={data && data.created_by === userId ? `/programmes/${data.id}` : '/programmes'} className="button">
            Modifier ma programmation
          </Link>
        )}
      </div>

      <Dialog open={picker !== undefined} onClose={() => setPicker(undefined)} title="Démarrer une séance">
        {picker && userId && <StartSessionPicker key={picker.key} athleteId={userId} initial={picker.initial} />}
      </Dialog>
    </div>
  )
}
