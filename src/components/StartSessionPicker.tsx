import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ACTIVE_SESSION_KEY, FREE_SESSION_NAME, startSession } from '../lib/sessions'
import { useGyms } from '../lib/queries'
import { blockProgress, useMyProgram, useNextWorkout, type ProgramWithWorkouts } from '../lib/program'
import type { Workout } from '../lib/types'
import { ErrorMessage, Loading } from './Feedback'

const LAST_GYM_KEY = 'muscu:last-gym'

function readLastGym(): string {
  try { return localStorage.getItem(LAST_GYM_KEY) ?? '' } catch { return '' }
}

interface StartSessionPickerProps {
  athleteId: string
  /** Séance déjà choisie (null = séance libre) : on passe directement au choix de la salle. */
  initial?: Workout | null
}

/**
 * Démarrage d'une séance en deux temps : choisir la séance (toutes celles du
 * programme, la conseillée mise en avant, ou une séance libre), puis la salle.
 */
export function StartSessionPicker({ athleteId, initial }: StartSessionPickerProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const gyms = useGyms()
  const next = useNextWorkout(athleteId)
  const program = useMyProgram(athleteId)
  const [choice, setChoice] = useState<Workout | null | undefined>(initial)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const gymName = (id: string | null) => gyms.data?.find((g) => g.id === id)?.name

  async function onStart(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const gymId = String(form.get('gym') || '') || null
    const name = String(form.get('session_name') ?? '')
    setPending(true)
    setError(null)
    try {
      try { if (gymId) localStorage.setItem(LAST_GYM_KEY, gymId) } catch { /* stockage indisponible */ }
      await startSession({ athleteId, gymId, workout: choice, name })
      await queryClient.invalidateQueries({ queryKey: ACTIVE_SESSION_KEY })
      navigate('/seance')
    } catch (err) {
      setError(err)
    } finally {
      setPending(false)
    }
  }

  if (choice !== undefined) {
    return (
      <form onSubmit={onStart} className="stack">
        <div className="start-chosen">
          <span className="today-label">{choice ? (choice.is_bonus ? 'Séance bonus' : 'Séance du programme') : 'Séance libre'}</span>
          <strong>{choice ? choice.name : 'Tu choisis tes exercices au fil de l’eau'}</strong>
          <button type="button" className="link" onClick={() => setChoice(undefined)}>Changer de séance</button>
        </div>
        {choice === null && (
          <div className="field">
            <label htmlFor="session_name">Nom de la séance</label>
            <input id="session_name" name="session_name" placeholder={FREE_SESSION_NAME} maxLength={80} autoComplete="off" aria-describedby="session-name-help" />
            <span id="session-name-help" className="hint">Facultatif, par exemple « Dos et biceps ». Tu pourras le changer pendant la séance.</span>
          </div>
        )}
        <div className="field">
          <label htmlFor="gym">Dans quelle salle es-tu ?</label>
          {/* Recréé une fois les salles chargées : sinon la salle par défaut n'existe pas encore dans la liste */}
          <select key={`${choice?.id ?? 'libre'}:${gyms.data ? 'pret' : 'chargement'}`} id="gym" name="gym" defaultValue={choice?.gym_id ?? readLastGym()} aria-describedby="gym-help">
            <option value="">Aucune salle précise</option>
            {gyms.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <span id="gym-help" className="hint">Seuls les exercices réalisables avec les machines de cette salle seront proposés.</span>
        </div>
        <ErrorMessage error={error} />
        <button type="submit" className="primary" disabled={pending} autoFocus>C’est parti</button>
      </form>
    )
  }

  if (program.isPending || next.isPending) return <Loading />
  if (program.error) return <ErrorMessage error={program.error} />

  const all = program.data?.workouts.filter((w) => !w.is_bonus) ?? []
  const bonus = program.data?.workouts.filter((w) => w.is_bonus) ?? []
  // Programmation par blocs : la semaine en cours d'abord, le reste replié
  const weekOf = blockProgress(program.data, next.data ?? all.filter((w) => w.block_id).at(-1))
  const cycle = weekOf ? all.filter((w) => !w.block_id || weekOf.weekWorkouts.includes(w)) : all
  const others = weekOf ? all.filter((w) => !cycle.includes(w)) : []

  function choiceButton(w: ProgramWithWorkouts['workouts'][number], marker: string) {
    const recommended = w.id === next.data?.id
    const gym = gymName(w.gym_id)
    const classes = ['workout-choice', recommended && 'recommended', w.is_bonus && 'bonus'].filter(Boolean).join(' ')
    return (
      <li key={w.id}>
        <button type="button" className={classes} onClick={() => setChoice(w)}>
          <span className="workout-choice-index" aria-hidden="true">{marker}</span>
          <span className="workout-choice-text">
            <span className="workout-choice-name">{w.name}</span>
            <span className="muted small">
              {w.exerciseCount} exercice{w.exerciseCount > 1 ? 's' : ''}{gym ? ` · ${gym}` : ''}
            </span>
          </span>
          {recommended && <span className="badge">Conseillée</span>}
        </button>
      </li>
    )
  }

  return (
    <div className="stack">
      {program.data && program.data.workouts.length > 0 ? (
        <>
          <p className="muted">Programme : {program.data.name}</p>
          {weekOf && <p className="workout-choices-title">{weekOf.block.name} · semaine {weekOf.week} sur {weekOf.block.weeks}</p>}
          {cycle.length > 0 && (
            <ul className="workout-choices" aria-label={weekOf ? 'Séances de la semaine' : 'Séances du programme'}>
              {cycle.map((w, index) => choiceButton(w, w.block_id ? String(weekOf!.weekWorkouts.indexOf(w) + 1) : String(index + 1)))}
            </ul>
          )}
          {others.length > 0 && (
            <details className="other-weeks">
              <summary>Autres semaines du programme ({others.length} séances)</summary>
              <ul className="workout-choices" aria-label="Autres séances du programme">
                {others.map((w) => choiceButton(w, w.block_id ? `S${w.week}` : '·'))}
              </ul>
            </details>
          )}
          {bonus.length > 0 && (
            <section className="stack-sm" aria-labelledby="bonus-title">
              <h2 className="workout-choices-title" id="bonus-title">Séances bonus</h2>
              <p className="hint">Hors du cycle, à faire au plaisir : elles ne changent pas la prochaine séance conseillée.</p>
              <ul className="workout-choices" aria-label="Séances bonus">
                {bonus.map((w) => choiceButton(w, '★'))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <p className="muted">Aucun programme ne t’est attribué pour l’instant. Lance une séance libre et choisis tes exercices au fil de l’eau.</p>
      )}
      <button type="button" className="free-session" onClick={() => setChoice(null)}>Démarrer une séance libre</button>
    </div>
  )
}
