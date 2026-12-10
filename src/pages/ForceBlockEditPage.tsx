import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useExercises, useProfiles } from '../lib/queries'
import { defaultStep, forcePlanLines, MAX_STEPS, stepToDo, testStep, useForceBlock, type ForceBlock, type ForceBlockProgress, type ForceBlockStep } from '../lib/forceBlocks'
import { parseRows, resizeRows, toRow, type RowState } from '../lib/setRows'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { ErrorMessage, Loading } from '../components/Feedback'
import { SetPlanEditor } from '../components/WorkoutPlan'
import { isPrepKind } from '../lib/setPlan'
import { DeleteButton } from '../components/Icon'

/** Un bloc Force : réglages, puis ses séances une par une. */
export default function ForceBlockEditPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const block = useForceBlock(id)
  const exercises = useExercises()
  const names = byId(exercises.data)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [removing, setRemoving] = useState<'block' | number | null>(null)

  if (block.isPending) return <Loading />
  if (block.error) return <ErrorMessage error={block.error} />
  const b = block.data
  const steps = b.steps

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['force-block', id] }),
    queryClient.invalidateQueries({ queryKey: ['force-blocks'] }),
  ])

  async function update(values: Partial<ForceBlock>, message = '') {
    const { error } = await supabase.from('force_blocks').update({ ...values, updated_at: new Date().toISOString() }).eq('id', b.id)
    setError(error ? error.message : null)
    if (!error) {
      setSaved(message)
      await refresh()
    }
    return !error
  }

  const saveSteps = (list: ForceBlockStep[]) => update({ steps: list })

  function move(index: number, delta: -1 | 1) {
    const list = [...steps]
    const [item] = list.splice(index, 1)
    list.splice(index + delta, 0, item)
    return saveSteps(list)
  }

  async function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    await update({
      name: String(f.get('name')).trim(),
      exercise_id: String(f.get('exercise')),
      loops: f.get('loops') === 'loop',
      rest_sec: Number(f.get('rest')),
      notes: String(f.get('notes')).trim() || null,
    }, 'Bloc enregistré.')
  }

  async function duplicateBlock() {
    const { data, error } = await supabase.from('force_blocks').insert({
      name: `${b.name} (copie)`.slice(0, 80), exercise_id: b.exercise_id, loops: b.loops, rest_sec: b.rest_sec, notes: b.notes, steps: b.steps,
    }).select('id').single()
    if (error) return setError(error.message)
    await queryClient.invalidateQueries({ queryKey: ['force-blocks'] })
    navigate(`/blocs-force/${(data as Pick<ForceBlock, 'id'>).id}`)
  }

  const last = steps.length
  return (
    <div className="stack-lg" key={b.id}>
      <h1>{b.name}</h1>
      {error && <p role="alert" className="error">{error}</p>}
      <p role="status" className="success">{saved}</p>

      <form onSubmit={saveSettings} className="card stack" aria-labelledby="fb-settings">
        <h2 id="fb-settings">Réglages</h2>
        <div className="field">
          <label htmlFor="name">Nom</label>
          <input id="name" name="name" defaultValue={b.name} required maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor="exercise">Exercice</label>
          <select id="exercise" name="exercise" defaultValue={b.exercise_id} required>
            {exercises.data?.filter((x) => x.muscle_group !== 'cardio' || x.id === b.exercise_id)
              .map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        <fieldset className="stack">
          <legend>Après la dernière séance</legend>
          <label className="check-row">
            <input type="radio" name="loops" value="loop" defaultChecked={b.loops} />
            Le bloc boucle : retour à la séance 1, charges recalculées sur le 1RM du moment
          </label>
          <label className="check-row">
            <input type="radio" name="loops" value="stop" defaultChecked={!b.loops} />
            Le bloc s’arrête : la dernière séance se répète
          </label>
        </fieldset>
        <div className="field">
          <label htmlFor="rest">Repos entre les séries (s)</label>
          <input id="rest" name="rest" type="number" min={0} max={900} step={15} defaultValue={b.rest_sec} required />
        </div>
        <div className="field">
          <label htmlFor="notes">Consignes du bloc (facultatif)</label>
          <input id="notes" name="notes" defaultValue={b.notes ?? ''} placeholder="Ex. : squat barre basse, ceinture à partir de 85 %" />
        </div>
        <div className="row wrap">
          <button type="submit" className="primary">Enregistrer</button>
          <button type="button" onClick={duplicateBlock}>Dupliquer</button>
          <DeleteButton label="Supprimer le bloc" onClick={() => setRemoving('block')} />
        </div>
      </form>

      <section className="stack" aria-labelledby="fb-steps">
        <div className="row between wrap">
          <h2 id="fb-steps">Séances du bloc</h2>
          <span className="muted small">{names.get(b.exercise_id)?.name}</span>
        </div>
        <p className="hint">
          L’athlète fait la séance 1 la première fois qu’il fait l’exercice, puis la 2 la fois suivante, etc.
          Les charges en % du 1RM se calculent au démarrage de sa séance.
        </p>
        <ol className="plain-list stack">
          {steps.map((s, i) => (
            <li key={i} className="card stack force-step">
              <div className="row between wrap">
                <h3>
                  Séance {i + 1}
                  {s.test_1rm && <span className="specialty-tag force force-test-tag">Test 1RM</span>}
                </h3>
                <div className="row">
                  <button type="button" className="icon-button" aria-label={`Monter la séance ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="icon-button" aria-label={`Descendre la séance ${i + 1}`} disabled={i === last - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" aria-label={`Modifier la séance ${i + 1}`} onClick={() => setEditing(i)}>Modifier</button>
                  <button type="button" aria-label={`Dupliquer la séance ${i + 1}`} disabled={last >= MAX_STEPS}
                    onClick={() => saveSteps([...steps.slice(0, i + 1), structuredClone(s), ...steps.slice(i + 1)])}>Dupliquer</button>
                  <DeleteButton small label={`Supprimer la séance ${i + 1}`} disabled={last === 1} onClick={() => setRemoving(i)} />
                </div>
              </div>
              <ul className="plain-list small force-step-lines">
                {forcePlanLines(s.set_plan).map((line, li) => <li key={li}>{line}</li>)}
                {s.set_plan.some((p) => isPrepKind(p.kind)) && <li className="muted">+ échauffement</li>}
              </ul>
              {s.notes && <p className="muted small">{s.notes}</p>}
            </li>
          ))}
        </ol>
        <p className="hint">
          Après la séance {last} : {b.loops ? 'retour à la séance 1 (nouveau tour).' : `la séance ${last} se répète.`}
        </p>
        <div className="row wrap">
          <button type="button" disabled={last >= MAX_STEPS}
            onClick={() => saveSteps([...steps, structuredClone({ ...(steps.at(-1) ?? defaultStep()), test_1rm: false })])}>+ Ajouter une séance</button>
          <button type="button" disabled={last >= MAX_STEPS} onClick={() => saveSteps([...steps, testStep()])}>+ Ajouter une séance test 1RM</button>
        </div>
      </section>

      <BlockAthletes block={b} onError={setError} />

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing !== null ? `Séance ${editing + 1}` : ''} lightDismiss={false}>
        {editing !== null && steps[editing] && (
          <StepForm key={editing} step={steps[editing]}
            onSave={async (step) => { if (await saveSteps(steps.map((s, i) => (i === editing ? step : s)))) setEditing(null) }} />
        )}
      </Dialog>

      <ConfirmDialog open={removing !== null} confirmLabel="Supprimer"
        title={removing === 'block' ? 'Supprimer le bloc ?' : `Supprimer la séance ${typeof removing === 'number' ? removing + 1 : ''} ?`}
        message={removing === 'block'
          ? 'Le bloc est retiré des séances où il est programmé (l’exercice y reste avec son réglage de base). L’historique des athlètes est conservé.'
          : 'Les séances suivantes remontent d’un cran.'}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const r = removing
          setRemoving(null)
          if (r === 'block') {
            const { error } = await supabase.from('force_blocks').delete().eq('id', b.id)
            if (error) return setError(error.message)
            await queryClient.invalidateQueries({ queryKey: ['force-blocks'] })
            navigate('/blocs-force')
          } else if (typeof r === 'number') {
            await saveSteps(steps.filter((_, i) => i !== r))
          }
        }} />
    </div>
  )
}

/** Séries d'une séance du bloc. */
function StepForm({ step, onSave }: { step: ForceBlockStep; onSave: (step: ForceBlockStep) => unknown }) {
  const [rows, setRows] = useState<RowState[]>(() => step.set_plan.map((s) => toRow(s)))
  const [count, setCount] = useState(String(step.set_plan.length))
  const [notes, setNotes] = useState(step.notes ?? '')
  const [test, setTest] = useState(step.test_1rm)
  const [error, setError] = useState<string | null>(null)

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = parseRows(rows, false)
    if (typeof parsed === 'string') return setError(parsed)
    onSave({ set_plan: parsed, notes: notes.trim() || null, test_1rm: test })
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="field inline">
        <label htmlFor="fs-sets">Séries</label>
        <input id="fs-sets" type="number" min={1} max={20} required value={count}
          onChange={(e) => {
            setCount(e.target.value)
            setRows((list) => resizeRows(list, Number(e.target.value), list[0]))
          }} />
      </div>
      <SetPlanEditor rows={rows} cardio={false} specialty="force" max={undefined} assigned={false} legend="Séries de la séance"
        onPatch={(index, patch) => setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)))}
        onRows={(change) => {
          const next = change(rows)
          setRows(next)
          setCount(String(next.length))
        }} />
      <label className="check-row">
        <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />
        Séance test 1RM : l’athlète valide sa meilleure barre réussie, qui devient son 1RM testé
      </label>
      <div className="field">
        <label htmlFor="fs-notes">Consignes de la séance (facultatif)</label>
        <input id="fs-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex. : pause de 2 s en bas" />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary">Enregistrer</button>
    </form>
  )
}

/** Athlètes qui suivent le bloc : séances où il est programmé, prochaine séance du bloc (modifiable). */
function BlockAthletes({ block, onError }: { block: ForceBlock; onError: (m: string | null) => void }) {
  const queryClient = useQueryClient()
  const profiles = byId(useProfiles().data)
  const key = ['force-block-athletes', block.id]
  const data = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [uses, progress] = await Promise.all([
        supabase.from('workout_exercises').select('id, workouts!inner(name, programs!inner(id, name, program_athletes(athlete_id)))').eq('force_block_id', block.id),
        supabase.from('force_block_progress').select('*').eq('block_id', block.id),
      ])
      type Use = { id: string; workouts: { name: string; programs: { id: string; name: string; program_athletes: { athlete_id: string }[] } } }
      return { uses: unwrap(uses) as unknown as Use[], progress: unwrap(progress) as ForceBlockProgress[] }
    },
  })
  if (data.isPending || data.error) return null
  const { uses, progress } = data.data
  const athletes = new Map<string, { places: string[]; progress?: ForceBlockProgress }>()
  for (const u of uses) {
    for (const { athlete_id: athlete } of u.workouts.programs.program_athletes) {
      const entry = athletes.get(athlete) ?? { places: [] }
      const place = `${u.workouts.programs.name} › ${u.workouts.name}`
      if (!entry.places.includes(place)) entry.places.push(place)
      athletes.set(athlete, entry)
    }
  }
  for (const p of progress) athletes.set(p.athlete_id, { ...(athletes.get(p.athlete_id) ?? { places: [] }), progress: p })
  const templates = uses.filter((u) => u.workouts.programs.program_athletes.length === 0).length

  async function setStep(athleteId: string, step: number) {
    const { error } = await supabase.from('force_block_progress')
      .upsert({ athlete_id: athleteId, block_id: block.id, next_step: step, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,block_id' })
    onError(error ? error.message : null)
    await queryClient.invalidateQueries({ queryKey: key })
  }

  return (
    <section className="stack" aria-labelledby="fb-athletes">
      <h2 id="fb-athletes">Athlètes</h2>
      {athletes.size === 0 ? (
        <p className="muted small">
          Aucun athlète ne suit ce bloc. Ajoute-le dans une séance de programme : « + Ajouter un exercice », groupe « Blocs Force ».
          {templates > 0 && ` Il est déjà dans ${templates} séance${templates > 1 ? 's' : ''} de modèle.`}
        </p>
      ) : (
        <ul className="plain-list stack">
          {[...athletes.entries()].map(([athleteId, a]) => {
            const name = profiles.get(athleteId)?.full_name || 'Athlète'
            const next = stepToDo(block, a.progress)
            return (
              <li key={athleteId} className="card row between wrap">
                <span className="item-text">
                  <strong>{name}</strong>
                  <span className="muted small">
                    {a.places.length ? a.places.join(', ') : 'Plus programmé dans ses séances'}
                    {a.progress?.laps ? ` · ${a.progress.laps} tour${a.progress.laps > 1 ? 's' : ''} terminé${a.progress.laps > 1 ? 's' : ''}` : ''}
                  </span>
                </span>
                <label className="field inline">
                  <span>Prochaine séance</span>
                  <select aria-label={`Prochaine séance du bloc, ${name}`} value={next} onChange={(e) => setStep(athleteId, Number(e.target.value))}>
                    {block.steps.map((s, i) => (
                      <option key={i} value={i + 1}>{i + 1} / {block.steps.length}{s.test_1rm ? ' (test 1RM)' : ''}</option>
                    ))}
                  </select>
                </label>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
