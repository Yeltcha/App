import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useGyms, useProfiles } from '../lib/queries'
import type { Program, Workout } from '../lib/types'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { CollapseButton } from '../components/Icon'
import { useCollapsed } from '../lib/collapsed'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { WorkoutBody, WorkoutNameForm } from '../components/WorkoutPlan'
import { ForceBlockPanel } from '../components/ForceBlockPanel'
import { copyProgramContent, reorder, useProgramData, useReferenceMaxes } from '../lib/planning'

export default function ProgramEditPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { mode, profile: me } = useAuth()
  // Espace athlète (autonome) : le programme est forcément pour soi
  const own = mode === 'athlete'
  const profiles = useProfiles(!own)
  const gyms = useGyms()
  const folded = useCollapsed(`praug:programme-replie:${id}`)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [addingWorkout, setAddingWorkout] = useState(false)
  // Séance en cours de renommage (id)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; message: string; action: () => Promise<void> } | null>(null)
  const [duplicating, setDuplicating] = useState(false)

  const key = ['program', id]
  const data = useProgramData(id)
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const athleteId = data.data?.program.athlete_id ?? null
  const maxes = useReferenceMaxes(athleteId)

  async function check(result: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await result
    if (error) {
      setError(error.message)
      return false
    }
    setError(null)
    return true
  }

  if (data.isPending) return <Loading />
  if (data.error) return <ErrorMessage error={data.error} />
  const { program, blocks, workouts, forcePlans } = data.data
  // Séances fixes (aucune rangée dans un bloc) : les blocs servent au bloc Force
  const fixedMode = workouts.every((w) => !w.block_id)
  const forceMode = fixedMode && blocks.length > 0
  const blockNames = new Map(blocks.map((b) => [b.id, b.name]))
  // Séances hors bloc, seules à se réordonner ici
  const loose = workouts.filter((w) => !w.block_id)
  // Numéro de chaque séance dans le cycle (les séances bonus n'en ont pas)
  const cycleNumbers = new Map(workouts.filter((w) => !w.is_bonus).map((w, i) => [w.id, i + 1]))

  async function saveProgram(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const ok = await check(supabase.from('programs').update({
      name: String(f.get('name')).trim(),
      description: String(f.get('description')).trim() || null,
      athlete_id: own ? me!.id : String(f.get('athlete')) || null,
      is_active: f.get('active') === 'on',
    }).eq('id', program.id))
    if (ok) {
      setSaved('Programme enregistré.')
      await queryClient.invalidateQueries({ queryKey: ['programs'] })
      await refresh()
    }
  }

  async function addWorkout(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const position = loose.length ? Math.max(...loose.map((w) => w.position)) + 1 : 0
    if (await check(supabase.from('workouts').insert({
      program_id: program.id, name: String(f.get('w_name')).trim(), gym_id: String(f.get('w_gym')) || null, position,
      is_bonus: f.get('w_bonus') === 'on',
    }))) {
      setAddingWorkout(false)
      await refresh()
    }
  }

  // Réordonner les séances hors bloc (celles des blocs se rangent dans la grille par semaines)
  async function swap(list: Workout[], index: number, delta: -1 | 1) {
    setError(await reorder('workouts', list, index, delta))
    await refresh()
  }

  async function duplicate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const { data: copy, error } = await supabase.from('programs').insert({
      name: String(f.get('copy_name')).trim(), description: program.description, start_date: program.start_date, athlete_id: own ? me!.id : String(f.get('copy_athlete')) || null,
    }).select().single()
    if (error) return setError(error.message)
    const err = await copyProgramContent((copy as Program).id, blocks, workouts, forcePlans)
    if (err) return setError(err)
    setDuplicating(false)
    await queryClient.invalidateQueries({ queryKey: ['programs'] })
    navigate(`/programmes/${(copy as Program).id}`)
  }

  return (
    <div className="stack-lg" key={program.id}>
      <h1>{program.name}</h1>
      {own && program.created_by !== me?.id && <p className="muted">Ce programme a été préparé par ton coach : tu peux le suivre, mais pas le modifier.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <p role="status" className="success">{saved}</p>

      <form onSubmit={saveProgram} className="card stack" aria-labelledby="prog-info">
        <h2 id="prog-info">Paramètres</h2>
        <div className="field">
          <label htmlFor="name">Nom</label>
          <input id="name" name="name" defaultValue={program.name} required />
        </div>
        {!own && (
          <div className="field">
            <label htmlFor="athlete">Athlète</label>
            <select id="athlete" name="athlete" defaultValue={program.athlete_id ?? ''}>
              <option value="">Personne (modèle)</option>
              {profiles.data?.filter((p) => p.is_athlete).map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Sans nom'}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="description">Description</label>
          <textarea id="description" name="description" rows={2} defaultValue={program.description ?? ''} />
        </div>
        <label className="check-row">
          <input type="checkbox" name="active" defaultChecked={program.is_active} />
          Programme actif (sert à suggérer la prochaine séance)
        </label>
        <div className="row wrap">
          <button type="submit" className="primary">Enregistrer</button>
          <button type="button" onClick={() => setDuplicating(true)}>Dupliquer</button>
          <button type="button" className="danger-link" onClick={() => setConfirm({
            title: 'Supprimer le programme ?', message: 'Le programme et ses séances seront supprimés. L’historique des athlètes est conservé.',
            action: async () => {
              if (await check(supabase.from('programs').delete().eq('id', program.id))) {
                await queryClient.invalidateQueries({ queryKey: ['programs'] })
                navigate('/programmes')
              }
            },
          })}>Supprimer</button>
        </div>
      </form>

      <section className="stack" aria-labelledby="workouts-title">
        <div className="row between wrap">
          <h2 id="workouts-title">Séances du programme</h2>
          {!forceMode && <Link to={`/programmes/${program.id}/blocs`} className="button">Programmation par blocs</Link>}
          <button type="button" className="primary" onClick={() => setAddingWorkout(true)}>+ Ajouter une séance</button>
        </div>
        <div className="row between wrap">
          <p className="hint">
            {forceMode
              ? 'Séances fixes : l’athlète les enchaîne dans cet ordre, puis revient à la première. Chaque séance faite fait avancer ses exercices Force d’une étape dans le bloc Force. Les séances bonus restent hors du cycle.'
              : blocks.length > 0
              ? 'L’athlète suit les séances dans cet ordre : celles hors bloc, puis les blocs semaine par semaine. Organise les blocs dans la programmation par blocs, plus confortable sur ordinateur.'
              : 'L’ordre des séances définit le cycle : après la dernière, on revient à la première. Les séances bonus restent hors du cycle, à faire au plaisir. Pour une périodisation (blocs de plusieurs semaines), ouvre la programmation par blocs.'}
          </p>
          {workouts.length > 1 && (
            <button type="button" className="link" onClick={() => folded.setAll(folded.count ? [] : workouts.map((w) => w.id))}>
              {folded.count ? 'Tout déplier' : 'Tout replier'}
            </button>
          )}
        </div>
        {workouts.length === 0 && <Empty>Aucune séance. Ajoute par exemple « Push », « Pull » et « Legs ».</Empty>}
        <ol className="plain-list stack">
          {workouts.map((w) => (
            <li key={w.id} className={folded.isCollapsed(w.id) ? 'card stack collapsed' : 'card stack'}>
              <div className="row between wrap">
                <div className="item-text">
                  {renaming === w.id ? (
                    <WorkoutNameForm workout={w} onCancel={() => setRenaming(null)}
                      onSave={async (name) => {
                        if (await check(supabase.from('workouts').update({ name }).eq('id', w.id))) {
                          setRenaming(null)
                          await refresh()
                        }
                      }} />
                  ) : (
                    <h3>
                      {w.is_bonus ? <span className="bonus-tag">Bonus</span> : `${cycleNumbers.get(w.id)}. `}
                      {w.name}
                      {w.block_id && <span className="block-tag">{blockNames.get(w.block_id)} · S{w.week}</span>}
                    </h3>
                  )}
                  {folded.isCollapsed(w.id) && (
                    <span className="muted small">
                      {w.exercises.length} exercice{w.exercises.length > 1 ? 's' : ''}
                      {w.gym_id ? ` · ${gyms.data?.find((g) => g.id === w.gym_id)?.name ?? ''}` : ''}
                    </span>
                  )}
                </div>
                <div className="row">
                  <button type="button" className="icon-button" aria-label={`Renommer ${w.name}`} title="Renommer la séance"
                    onClick={() => setRenaming(w.id)}><span aria-hidden="true">✎</span></button>
                  <CollapseButton label={w.name} collapsed={folded.isCollapsed(w.id)} controls={`workout-body-${w.id}`} onToggle={() => folded.toggle(w.id)} />
                  {!w.block_id && (() => {
                    const i = loose.indexOf(w)
                    return (
                      <>
                        <button type="button" className="icon-button" aria-label={`Monter ${w.name}`} disabled={i === 0} onClick={() => swap(loose, i, -1)}>↑</button>
                        <button type="button" className="icon-button" aria-label={`Descendre ${w.name}`} disabled={i === loose.length - 1} onClick={() => swap(loose, i, 1)}>↓</button>
                      </>
                    )
                  })()}
                  <button type="button" className="icon-button" aria-label={`Supprimer ${w.name}`} onClick={() => setConfirm({
                    title: 'Supprimer la séance ?', message: `« ${w.name} » et ses exercices seront supprimés du programme.`,
                    action: async () => { if (await check(supabase.from('workouts').delete().eq('id', w.id))) await refresh() },
                  })}>✕</button>
                </div>
              </div>
              <div id={`workout-body-${w.id}`} className="stack" hidden={folded.isCollapsed(w.id)}>
                <WorkoutBody workout={w} gyms={gyms.data ?? []} maxes={maxes.data} assigned={Boolean(athleteId)}
                  forceBlock={forceMode} onChanged={refresh} onError={setError} />
              </div>
            </li>
          ))}
        </ol>
      </section>

      {fixedMode && (
        <ForceBlockPanel program={program} blocks={blocks} workouts={workouts} plans={forcePlans} maxes={maxes.data}
          check={check} onChanged={refresh} />
      )}

      <Dialog open={addingWorkout} onClose={() => setAddingWorkout(false)} title="Nouvelle séance">
        <form onSubmit={addWorkout} className="stack">
          <div className="field">
            <label htmlFor="w_name">Nom de la séance</label>
            <input id="w_name" name="w_name" required autoFocus placeholder="Push" />
          </div>
          <div className="field">
            <label htmlFor="w_gym">Salle de la séance</label>
            <select id="w_gym" name="w_gym" defaultValue="">
              <option value="">Aucune salle (sans machine)</option>
              {gyms.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
          <label className="check-row">
            <input type="checkbox" name="w_bonus" />
            Séance bonus : hors du cycle, à faire au plaisir
          </label>
          <button type="submit" className="primary">Ajouter</button>
        </form>
      </Dialog>

      <Dialog open={duplicating} onClose={() => setDuplicating(false)} title="Dupliquer le programme">
        <form onSubmit={duplicate} className="stack">
          <div className="field">
            <label htmlFor="copy_name">Nom de la copie</label>
            <input id="copy_name" name="copy_name" defaultValue={`${program.name} (copie)`} required autoFocus />
          </div>
          {!own && (
            <div className="field">
              <label htmlFor="copy_athlete">Attribuer à</label>
              <select id="copy_athlete" name="copy_athlete" defaultValue="">
                <option value="">Personne (modèle)</option>
                {profiles.data?.filter((p) => p.is_athlete).map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Sans nom'}</option>)}
              </select>
            </div>
          )}
          <button type="submit" className="primary">Dupliquer</button>
        </form>
      </Dialog>

      <ConfirmDialog open={confirm !== null} title={confirm?.title ?? ''} message={confirm?.message ?? ''} confirmLabel="Supprimer"
        onConfirm={async () => { const c = confirm; setConfirm(null); await c?.action() }} onCancel={() => setConfirm(null)} />
    </div>
  )
}

