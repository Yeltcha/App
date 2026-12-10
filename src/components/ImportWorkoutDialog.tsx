import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { useAuth } from '../lib/useAuth'
import { byId, useProfiles } from '../lib/queries'
import { importSources, importWorkout, useProgramData } from '../lib/planning'
import type { Program, Workout } from '../lib/types'
import { Dialog } from './Dialog'
import { ErrorMessage, Loading } from './Feedback'

interface Props {
  open: boolean
  onClose: () => void
  /** Programme qui reçoit la séance */
  programId: string
  /** Ses séances actuelles, pour placer la copie à la fin des séances hors bloc */
  workouts: Workout[]
  onImported: () => Promise<unknown>
}

/** Copie une séance d'un autre programme (modèle ou attribué) dans le programme courant. */
export function ImportWorkoutDialog({ open, onClose, programId, workouts, onImported }: Props) {
  const { mode, profile: me } = useAuth()
  const own = mode === 'athlete'
  const profiles = useProfiles(open && !own)
  const [sourceId, setSourceId] = useState('')
  const [workoutId, setWorkoutId] = useState('')
  const [bonus, setBonus] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const programs = useQuery({
    queryKey: ['programs', 'import', own],
    enabled: open,
    queryFn: async () => {
      let q = supabase.from('programs').select(own ? '*, program_athletes!inner(athlete_id)' : '*, program_athletes(athlete_id)')
      if (own) q = q.eq('program_athletes.athlete_id', me!.id)
      return unwrap(await q) as Program[]
    },
  })
  const source = useProgramData(sourceId || undefined)
  const names = byId(profiles.data)
  const groups = importSources(programs.data ?? [], programId, (id) => names.get(id)?.full_name || 'Sans nom')
  const chosen = source.data?.workouts.find((w) => w.id === workoutId)
  const blockNames = new Map(source.data?.blocks.map((b) => [b.id, b.name]))

  function close() {
    setSourceId('')
    setWorkoutId('')
    setError(null)
    onClose()
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!chosen) return
    setBusy(true)
    const err = await importWorkout(chosen, programId, workouts, bonus)
    setBusy(false)
    if (err) return setError(err)
    await onImported()
    close()
  }

  return (
    <Dialog open={open} onClose={close} title="Importer une séance">
      <form onSubmit={submit} className="stack">
        <p className="hint">La séance est copiée avec tous ses exercices et réglages. Le programme d’origine ne change pas.</p>
        {programs.isPending && open && <Loading />}
        <ErrorMessage error={programs.error ?? source.error} />
        {programs.data && groups.length === 0 && <p className="muted">Aucun autre programme où prendre une séance.</p>}
        {groups.length > 0 && (
          <div className="field">
            <label htmlFor="import_program">Programme</label>
            <select id="import_program" value={sourceId} required
              onChange={(e) => { setSourceId(e.target.value); setWorkoutId('') }}>
              <option value="" disabled>Choisir un programme</option>
              {groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        )}
        {sourceId && source.isPending && <Loading />}
        {source.data && (source.data.workouts.length === 0
          ? <p className="muted">Ce programme n’a pas encore de séance.</p>
          : (
            <div className="field">
              <label htmlFor="import_workout">Séance</label>
              <select id="import_workout" value={workoutId} required
                onChange={(e) => {
                  setWorkoutId(e.target.value)
                  setBonus(source.data?.workouts.find((w) => w.id === e.target.value)?.is_bonus ?? false)
                }}>
                <option value="" disabled>Choisir une séance</option>
                {source.data.workouts.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                    {w.block_id ? ` · ${blockNames.get(w.block_id)} · S${w.week}` : ''}
                    {w.is_bonus ? ' · bonus' : ''}
                  </option>
                ))}
              </select>
              {chosen && (
                <span className="hint">
                  {chosen.exercises.length} exercice{chosen.exercises.length > 1 ? 's' : ''}
                </span>
              )}
            </div>
          ))}
        {chosen && (
          <label className="check-row">
            <input type="checkbox" checked={bonus} onChange={(e) => setBonus(e.target.checked)} />
            Séance bonus : hors du cycle, à faire au plaisir
          </label>
        )}
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" className="primary" disabled={!chosen || busy}>Importer</button>
      </form>
    </Dialog>
  )
}
