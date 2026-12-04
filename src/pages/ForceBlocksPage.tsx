import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { byId, useExercises } from '../lib/queries'
import { defaultStep, useForceBlocks, type ForceBlock } from '../lib/forceBlocks'
import { Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'

/** Bibliothèque des blocs Force : un exercice et son protocole séance par séance. */
export default function ForceBlocksPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const blocks = useForceBlocks()
  const exercises = useExercises()
  const names = byId(exercises.data)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const { data, error } = await supabase.from('force_blocks').insert({
      name: String(f.get('fb_name')).trim(),
      exercise_id: String(f.get('fb_exercise')),
      loops: f.get('fb_loops') === 'on',
      steps: [defaultStep()],
    }).select('id').single()
    if (error) return setError(error.message)
    await queryClient.invalidateQueries({ queryKey: ['force-blocks'] })
    navigate(`/blocs-force/${(data as Pick<ForceBlock, 'id'>).id}`)
  }

  return (
    <div className="stack-lg">
      <div className="row between wrap">
        <h1>Blocs Force</h1>
        <button type="button" className="primary" onClick={() => setCreating(true)}>+ Nouveau bloc</button>
      </div>
      <p className="hint">
        Un bloc Force = un exercice et son protocole séance par séance (séries, % du 1RM, RPE, tempo…).
        Ajoute-le ensuite dans n’importe quelle séance d’un programme, comme un exercice : chaque athlète
        avance d’une séance du bloc à chaque fois qu’il le fait. Un même bloc sert à tous tes athlètes,
        les charges se calculent sur le 1RM de chacun.
      </p>
      {blocks.isPending ? <Loading /> : blocks.error ? <ErrorMessage error={blocks.error} /> : blocks.data.length === 0 ? (
        <Empty>Aucun bloc. Crée par exemple « Squat 7 séances » qui finit par un test 1RM.</Empty>
      ) : (
        <ul className="plain-list stack">
          {blocks.data.map((b) => (
            <li key={b.id}>
              <Link to={`/blocs-force/${b.id}`} className="card link-card">
                <strong>{b.name}</strong>
                <span className="muted small">
                  {names.get(b.exercise_id)?.name ?? 'Exercice'} · {b.steps.length} séance{b.steps.length > 1 ? 's' : ''}
                  {b.steps.some((s) => s.test_1rm) ? ' · test 1RM' : ''} · {b.loops ? 'boucle' : 's’arrête à la fin'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={creating} onClose={() => setCreating(false)} title="Nouveau bloc Force">
        <form onSubmit={create} className="stack">
          <div className="field">
            <label htmlFor="fb_name">Nom du bloc</label>
            <input id="fb_name" name="fb_name" required maxLength={80} autoFocus placeholder="Squat 7 séances" />
          </div>
          <div className="field">
            <label htmlFor="fb_exercise">Exercice</label>
            <select id="fb_exercise" name="fb_exercise" required defaultValue="">
              <option value="" disabled>Choisir…</option>
              {exercises.data?.filter((x) => x.muscle_group !== 'cardio').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
          <label className="check-row">
            <input type="checkbox" name="fb_loops" />
            Boucler : après la dernière séance, retour à la séance 1
          </label>
          {error && <p role="alert" className="error">{error}</p>}
          <button type="submit" className="primary">Créer et programmer les séances</button>
        </form>
      </Dialog>
    </div>
  )
}
