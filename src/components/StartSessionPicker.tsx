import { useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ACTIVE_SESSION_KEY, FREE_SESSION_NAME, startSession } from '../lib/sessions'
import { blockProgress, useMyProgram, useNextWorkout, type ProgramWithWorkouts } from '../lib/program'
import type { Workout } from '../lib/types'
import { ErrorMessage, Loading } from './Feedback'

interface StartSessionPickerProps {
  athleteId: string
  /** Séance déjà choisie (null = séance libre) : on passe directement à la confirmation. */
  initial?: Workout | null
}

/**
 * Démarrage d'une séance en deux temps : choisir la séance (toutes celles du
 * programme, la conseillée mise en avant, ou une séance libre), puis confirmer.
 */
export function StartSessionPicker({ athleteId, initial }: StartSessionPickerProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const next = useNextWorkout(athleteId)
  const program = useMyProgram(athleteId)
  const [choice, setChoice] = useState<Workout | null | undefined>(initial)
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  // Carte ouverte dans la pile : undefined = la conseillée, null = aucune
  const [open, setOpen] = useState<string | null | undefined>(undefined)

  async function onStart(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const name = String(form.get('session_name') ?? '')
    setPending(true)
    setError(null)
    try {
      await startSession({ athleteId, workout: choice, name })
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

  // Toutes les piles partagent un seul état : une seule carte ouverte à la fois
  const opened = open === undefined ? next.data?.id : open

  function wallet(list: ProgramWithWorkouts['workouts'], label: string, marker: (w: ProgramWithWorkouts['workouts'][number], index: number) => string) {
    return (
      <ul className="wallet" aria-label={label}>
        {list.map((w, index) => (
          <WalletCard key={w.id} workout={w} marker={marker(w, index)}
            skin={w.id === next.data?.id ? 'soleil' : SKINS[list.slice(0, index).filter((o) => o.id !== next.data?.id).length % SKINS.length]!}
            recommended={w.id === next.data?.id} open={opened === w.id}
            onToggle={() => setOpen(opened === w.id ? null : w.id)} onStart={() => setChoice(w)} />
        ))}
      </ul>
    )
  }

  return (
    <div className="stack">
      {program.data && program.data.workouts.length > 0 ? (
        <>
          <p className="muted">Programme : {program.data.name}</p>
          {weekOf && <p className="workout-choices-title">{weekOf.block.name} · semaine {weekOf.week} sur {weekOf.block.weeks}</p>}
          {cycle.length > 0 && (
            wallet(cycle, weekOf ? 'Séances de la semaine' : 'Séances du programme',
              (w, index) => w.block_id ? String(weekOf!.weekWorkouts.indexOf(w) + 1) : String(index + 1))
          )}
          {others.length > 0 && (
            <details className="other-weeks">
              <summary>Autres semaines du programme ({others.length} séances)</summary>
              {wallet(others, 'Autres séances du programme', (w) => w.block_id ? `S${w.week}` : '·')}
            </details>
          )}
          {bonus.length > 0 && (
            <section className="stack-sm" aria-labelledby="bonus-title">
              <h2 className="workout-choices-title" id="bonus-title">Séances bonus</h2>
              <p className="hint">Hors du cycle, à faire au plaisir : elles ne changent pas la prochaine séance conseillée.</p>
              {wallet(bonus, 'Séances bonus', () => '★')}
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

/** Teintes des cartes de la pile : la conseillée en soleil, les autres tour à tour dans le nuancier */
const SKINS = ['vert', 'charbon', 'creme', 'foret'] as const
type Skin = typeof SKINS[number] | 'soleil'

interface WalletCardProps {
  workout: ProgramWithWorkouts['workouts'][number]
  marker: string
  skin: Skin
  recommended: boolean
  open: boolean
  onToggle: () => void
  onStart: () => void
}

/**
 * Une séance en carte, empilée sur les autres comme dans un portefeuille de cartes :
 * on ne voit que le haut de chaque carte ; un appui la sort de la pile et montre de quoi démarrer.
 */
function WalletCard({ workout, marker, skin, recommended, open, onToggle, onStart }: WalletCardProps) {
  const bodyId = useId()
  return (
    <li className={`wallet-card skin-${skin}${open ? ' open' : ''}`}>
      <button type="button" className="wallet-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="wallet-marker" aria-hidden="true">{marker}</span>
        <span className="wallet-name">{workout.name}</span>
        {recommended && <span className="wallet-badge">Conseillée</span>}
      </button>
      <div className="wallet-body" id={bodyId} hidden={!open}>
        <p className="wallet-meta">
          {workout.is_bonus ? 'Séance bonus, ' : ''}{workout.exerciseCount} exercice{workout.exerciseCount > 1 ? 's' : ''}
        </p>
        <button type="button" className="wallet-start" onClick={onStart}>Démarrer {workout.name}</button>
      </div>
    </li>
  )
}
