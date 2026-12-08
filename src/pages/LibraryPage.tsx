import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { byId, useExerciseGyms, useExercises, useGyms } from '../lib/queries'
import { exerciseMuscles, groupByMuscle, matchesExercise, musclesLabel, setupLabel } from '../lib/machines'
import {
  MATERIAL_LABELS, MUSCLE_LABELS, MUSCLE_ZONES, POSITION_LABELS,
  type Exercise, type MachinePosition, type Material, type MuscleGroup,
} from '../lib/types'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { DeleteButton } from '../components/Icon'

function friendlyError(message: string) {
  if (message.includes('violates foreign key')) return 'Impossible : cet exercice est utilisé dans des séances ou des programmes.'
  if (message.includes('duplicate key')) return 'Un exercice porte déjà ce nom.'
  return message
}

/** Marques courantes proposées à la saisie, en plus de celles déjà utilisées. */
const COMMON_BRANDS = ['Technogym', 'Matrix', 'Hammer Strength', 'Life Fitness', 'Gym80', 'Panatta', 'Precor', 'Cybex', 'Nautilus', 'Concept2', 'Eleiko']

type SetupFilter = '' | 'machine' | 'libre'

/** Les exercices de la bibliothèque : chacun dit s'il se fait sur machine (et dans quelles salles) ou avec quel matériel. */
export default function LibraryPage() {
  const exercises = useExercises()
  const links = useExerciseGyms()
  const gyms = byId(useGyms().data)
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Exercise | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [filter, setFilter] = useState('')
  const [muscle, setMuscle] = useState<MuscleGroup | ''>('')
  const [setup, setSetup] = useState<SetupFilter>('')
  const [byMuscle, setByMuscle] = useState(false)
  const queryClient = useQueryClient()

  const q = filter.trim().toLocaleLowerCase('fr')
  const all = exercises.data ?? []
  const fitsSetup = (e: Exercise) => !setup || (setup === 'machine') === e.requires_equipment
  // Le filtre par muscle retient aussi les exercices qui le sollicitent en secondaire
  const list = all.filter((e) => matchesExercise(e, q) && (!muscle || exerciseMuscles(e).includes(muscle)) && fitsSetup(e))
  // On ne propose que les muscles qui ont au moins un exercice
  const present = new Set(all.flatMap(exerciseMuscles))
  const zones = MUSCLE_ZONES.map((z) => ({ ...z, muscles: z.muscles.filter((m) => present.has(m)) })).filter((z) => z.muscles.length > 0)

  async function remove(ex: Exercise) {
    setDeleting(null)
    const { error } = await supabase.from('exercises').delete().eq('id', ex.id)
    if (error) return setError(friendlyError(error.message))
    setError(null)
    await queryClient.invalidateQueries()
  }

  function card(ex: Exercise) {
    // Salles de la machine, avec la marque de chacune quand la machine en a plusieurs
    const several = (ex.brands?.length ?? 0) > 1
    const gymNames = ex.requires_equipment
      ? (links.data ?? []).filter((l) => l.exercise_id === ex.id && gyms.has(l.gym_id))
        .map((l) => `${gyms.get(l.gym_id)!.name}${several && l.brand ? ` (${l.brand})` : ''}`)
        .sort((a, b) => a.localeCompare(b, 'fr'))
      : []
    return (
      <li key={ex.id} className="card row between wrap">
        <span className="item-text">
          <strong>{ex.name}</strong>
          <span className="muted small">{musclesLabel(ex)}</span>
          <span className="exercise-setup small">
            <span className={ex.requires_equipment ? 'setup-tag is-machine' : 'setup-tag'}>{ex.requires_equipment ? 'Machine' : 'Sans machine'}</span>
            <span>{ex.requires_equipment ? setupLabel(ex) : ex.material ? MATERIAL_LABELS[ex.material] : 'Matériel non précisé'}</span>
            {ex.requires_equipment && (
              <span className="muted">{gymNames.length ? gymNames.join(', ') : 'Aucune salle'}</span>
            )}
          </span>
        </span>
        <span className="row">
          <button type="button" onClick={() => setEditing(ex)} aria-label={`Modifier l’exercice ${ex.name}`}>Modifier</button>
          <DeleteButton small label={`Supprimer l’exercice ${ex.name}`} onClick={() => setDeleting(ex)} />
        </span>
      </li>
    )
  }

  return (
    <div className="stack-lg library">
      <div className="row wrap between">
        <h1>Exercices</h1>
        <button type="button" className="primary" onClick={() => setEditing('new')}>+ Nouvel exercice</button>
      </div>
      <search>
        <label htmlFor="lib-search" className="visually-hidden">Rechercher un exercice</label>
        <input id="lib-search" type="search" placeholder="Rechercher un exercice ou un muscle…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </search>
      {all.length > 0 && (
        <div className="lib-filters">
          <div className="field">
            <label htmlFor="lib-muscle">Muscle</label>
            <select id="lib-muscle" value={muscle} onChange={(e) => setMuscle(e.target.value as MuscleGroup | '')}>
              <option value="">Tous les muscles</option>
              {zones.map((zone) => (
                <optgroup key={zone.label} label={zone.label}>
                  {zone.muscles.map((m) => <option key={m} value={m}>{MUSCLE_LABELS[m]}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="lib-setup">Machine</label>
            <select id="lib-setup" value={setup} onChange={(e) => setSetup(e.target.value as SetupFilter)}>
              <option value="">Tous les exercices</option>
              <option value="machine">Sur machine</option>
              <option value="libre">Sans machine</option>
            </select>
          </div>
          <div className="lib-sort">
            <span className="lib-sort-label" id="lib-sort-label">Trier par</span>
            <div className="segmented" role="group" aria-labelledby="lib-sort-label">
              <button type="button" aria-pressed={!byMuscle} onClick={() => setByMuscle(false)}>Nom</button>
              <button type="button" aria-pressed={byMuscle} onClick={() => setByMuscle(true)}>Muscle</button>
            </div>
          </div>
        </div>
      )}
      <ErrorMessage error={error} />
      {exercises.isPending && <Loading />}
      {exercises.data?.length === 0 && <Empty>La bibliothèque est vide. Ajoute ton premier exercice.</Empty>}
      {all.length > 0 && list.length === 0 && <Empty>Aucun exercice ne correspond.</Empty>}
      {byMuscle ? (
        groupByMuscle(list, { withSecondary: true }).filter((g) => !muscle || g.muscle === muscle).map((g) => (
          <section key={g.muscle} className="stack-sm" aria-labelledby={`muscle-${g.muscle}`}>
            <h2 className="muscle-heading" id={`muscle-${g.muscle}`}>
              {MUSCLE_LABELS[g.muscle]} <span className="muted">· {g.exercises.length + g.also.length}</span>
            </h2>
            {g.exercises.length > 0 && <ul className="plain-list stack">{g.exercises.map(card)}</ul>}
            {g.also.length > 0 && (
              <>
                <h3 className="muscle-subheading">En muscle annexe</h3>
                <ul className="plain-list stack" aria-label={`${MUSCLE_LABELS[g.muscle]} en muscle annexe`}>{g.also.map(card)}</ul>
              </>
            )}
          </section>
        ))
      ) : (
        <ul className="plain-list stack" aria-label="Exercices">{list.map(card)}</ul>
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nouvel exercice' : 'Modifier l’exercice'} lightDismiss={false}>
        {editing !== null && (
          <ExerciseForm key={editing === 'new' ? 'new' : editing.id} exercise={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)} onDelete={editing === 'new' ? undefined : () => { setDeleting(editing); setEditing(null) }} />
        )}
      </Dialog>
      <ConfirmDialog open={deleting !== null} title="Supprimer l’exercice ?" message={`« ${deleting?.name} » sera retiré de la bibliothèque.`}
        confirmLabel="Supprimer" onConfirm={() => deleting && remove(deleting)} onCancel={() => setDeleting(null)} />
    </div>
  )
}

const POSITIONS = Object.keys(POSITION_LABELS) as MachinePosition[]
const MATERIALS = Object.keys(MATERIAL_LABELS) as Material[]

/**
 * Fiche exercice, dans l'ordre :
 * nom → muscle principal → muscles annexes → machine ?
 *   oui : position → marque → salle(s)
 *   non : matériel (pas de salle)
 */
function ExerciseForm({ exercise, onDone, onDelete }: { exercise: Exercise | null; onDone: () => void; onDelete?: () => void }) {
  const queryClient = useQueryClient()
  const gyms = useGyms().data ?? []
  const allExercises = useExercises().data ?? []
  const links = useExerciseGyms().data ?? []
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [main, setMain] = useState<MuscleGroup>(exercise?.muscle_group ?? 'pectoraux')
  const [secondary, setSecondary] = useState<MuscleGroup[]>(exercise ? exerciseMuscles(exercise).slice(1) : [])
  // null : pas encore répondu (nouvel exercice)
  const [machine, setMachine] = useState<boolean | null>(exercise ? exercise.requires_equipment : null)
  const [position, setPosition] = useState<MachinePosition | null>(exercise?.machine_position ?? null)
  const [brands, setBrands] = useState<string[]>(exercise?.brands ?? [])
  const [brandDraft, setBrandDraft] = useState('')
  const savedLinks = exercise ? links.filter((l) => l.exercise_id === exercise.id) : []
  const savedGyms = savedLinks.map((l) => l.gym_id)
  const [gymIds, setGymIds] = useState<string[] | null>(null)
  const pickedGyms = (gymIds ?? savedGyms).filter((id) => gyms.some((g) => g.id === id))
  // Marque de la machine dans chaque salle (choisie quand la machine a plusieurs marques)
  const [gymBrands, setGymBrands] = useState<Record<string, string>>(() =>
    Object.fromEntries(savedLinks.filter((l) => l.brand).map((l) => [l.gym_id, l.brand!])))
  const [material, setMaterial] = useState<Material | null>(exercise?.material ?? null)
  const others = secondary.filter((m) => m !== main)
  const sameBrand = (a: string, b: string) => a.trim().toLocaleLowerCase('fr') === b.trim().toLocaleLowerCase('fr')
  const knownBrands = [...new Set([...allExercises.flatMap((e) => e.brands ?? []), ...COMMON_BRANDS])]
    .filter((b) => !brands.some((x) => sameBrand(x, b)))
    .sort((a, b) => a.localeCompare(b, 'fr'))
  /** Marque retenue dans une salle : celle choisie, ou la seule marque de la machine. */
  const brandAt = (gymId: string) => {
    const chosen = gymBrands[gymId]
    if (chosen && brands.some((b) => sameBrand(b, chosen))) return brands.find((b) => sameBrand(b, chosen))!
    return brands.length === 1 ? brands[0] : null
  }

  /** Ajoute la marque saisie (sans doublon). Renvoie la liste à jour. */
  function addBrand(): string[] {
    const name = brandDraft.trim()
    if (!name) return brands
    setBrandDraft('')
    if (brands.some((b) => sameBrand(b, name))) return brands
    const next = [...brands, name]
    setBrands(next)
    return next
  }
  const removeBrand = (name: string) => setBrands(brands.filter((b) => b !== name))

  const toggleMuscle = (m: MuscleGroup) => setSecondary((list) => (list.includes(m) ? list.filter((x) => x !== m) : [...list, m]))
  const toggleGym = (id: string) => setGymIds(pickedGyms.includes(id) ? pickedGyms.filter((x) => x !== id) : [...pickedGyms, id])

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (machine === null) return setError('Indique si l’exercice se fait sur une machine.')
    if (machine && !position) return setError('Choisis la position sur la machine : assis, debout ou allongé.')
    if (machine && gyms.length > 0 && pickedGyms.length === 0) return setError('Choisis au moins une salle où se trouve la machine.')
    if (!machine && !material) return setError('Choisis le matériel utilisé.')
    // Une marque encore dans le champ compte aussi
    const finalBrands = machine ? addBrand() : []
    const brandOf = (gymId: string) => {
      const chosen = gymBrands[gymId]
      const found = chosen ? finalBrands.find((b) => sameBrand(b, chosen)) : undefined
      return found ?? (finalBrands.length === 1 ? finalBrands[0] : null)
    }
    const missing = machine && finalBrands.length > 1 ? pickedGyms.find((g) => !brandOf(g)) : undefined
    if (missing) return setError(`Choisis la marque de la machine à ${gyms.find((g) => g.id === missing)?.name ?? 'cette salle'}.`)
    const values = {
      name: String(f.get('name')).trim(),
      muscle_group: main,
      // Dans l'ordre des zones du corps, sans le muscle principal
      secondary_muscles: MUSCLE_ZONES.flatMap((z) => z.muscles).filter((m) => others.includes(m)),
      requires_equipment: machine,
      machine_position: machine ? position : null,
      brands: finalBrands,
      material: machine ? null : material,
      description: String(f.get('description')).trim() || null,
    }
    setPending(true)
    setError(null)
    const result = exercise
      ? await supabase.from('exercises').update(values).eq('id', exercise.id).select().single()
      : await supabase.from('exercises').insert(values).select().single()
    if (result.error) {
      setPending(false)
      return setError(friendlyError(result.error.message))
    }
    // Salles de la machine (un exercice sans machine n'en a pas : la base les retire d'elle-même)
    const id = (result.data as Exercise).id
    const wanted = machine ? pickedGyms : []
    const removed = savedGyms.filter((g) => !wanted.includes(g))
    const results = await Promise.all([
      wanted.length
        ? supabase.from('exercise_gyms').upsert(wanted.map((gym_id) => ({ exercise_id: id, gym_id, brand: brandOf(gym_id) })), { onConflict: 'exercise_id,gym_id' })
        : null,
      removed.length ? supabase.from('exercise_gyms').delete().eq('exercise_id', id).in('gym_id', removed) : null,
    ])
    const failed = results.find((r) => r?.error)
    if (failed?.error) {
      setPending(false)
      return setError(failed.error.message)
    }
    await queryClient.invalidateQueries()
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack exercise-form">
      <div className="field">
        <label htmlFor="ex-name">Nom de l’exercice</label>
        <input id="ex-name" name="name" defaultValue={exercise?.name} required maxLength={80} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="ex-muscle">Muscle principal</label>
        <select id="ex-muscle" name="muscle_group" value={main} onChange={(e) => setMain(e.target.value as MuscleGroup)}>
          {MUSCLE_ZONES.map((zone) => (
            <optgroup key={zone.label} label={zone.label}>
              {zone.muscles.map((m) => <option key={m} value={m}>{MUSCLE_LABELS[m]}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <fieldset className="muscle-picker stack-sm" aria-describedby="ex-secondary-hint">
        <legend>Muscles annexes <span className="muted">(facultatif)</span></legend>
        <p className="hint" id="ex-secondary-hint" aria-live="polite">
          {others.length
            ? `En plus du principal : ${others.map((m) => MUSCLE_LABELS[m].toLocaleLowerCase('fr')).join(', ')}.`
            : 'Touche les muscles travaillés en plus du principal.'}
        </p>
        {MUSCLE_ZONES.map((zone) => (
          <div key={zone.label} className="muscle-zone">
            <span className="muscle-zone-label" id={`zone-${zone.label}`}>{zone.label}</span>
            <div className="muscle-chips" role="group" aria-labelledby={`zone-${zone.label}`}>
              {zone.muscles.filter((m) => m !== main).map((m) => (
                <button key={m} type="button" aria-pressed={others.includes(m)} onClick={() => toggleMuscle(m)}>
                  {MUSCLE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

      <fieldset className="segmented">
        <legend>Machine ?</legend>
        <label>
          <input type="radio" name="machine" checked={machine === true} onChange={() => setMachine(true)} />
          Oui
        </label>
        <label>
          <input type="radio" name="machine" checked={machine === false} onChange={() => setMachine(false)} />
          Non
        </label>
      </fieldset>

      {machine === true && (
        <div className="setup-branch stack" role="group" aria-label="Machine">
          <fieldset className="segmented">
            <legend>Position</legend>
            {POSITIONS.map((p) => (
              <label key={p}>
                <input type="radio" name="position" checked={position === p} onChange={() => setPosition(p)} />
                {POSITION_LABELS[p]}
              </label>
            ))}
          </fieldset>
          <fieldset className="muscle-picker stack-sm" aria-describedby="ex-brands-hint">
            <legend>Marque(s) <span className="muted">(facultatif)</span></legend>
            <p className="hint" id="ex-brands-hint">Une même machine peut exister en plusieurs marques selon la salle (ex. Matrix chez Basic-Fit, Technogym chez Fitness Park).</p>
            {brands.length > 0 && (
              <ul className="plain-list brand-chips" aria-label="Marques de la machine">
                {brands.map((b) => (
                  <li key={b}>
                    {b}
                    <DeleteButton small label={`Retirer la marque ${b}`} onClick={() => removeBrand(b)} />
                  </li>
                ))}
              </ul>
            )}
            <div className="row wrap end-items">
              <div className="field grow">
                <label htmlFor="ex-brand">{brands.length ? 'Autre marque' : 'Marque'}</label>
                <input id="ex-brand" list="ex-brands" value={brandDraft} onChange={(e) => setBrandDraft(e.target.value)} maxLength={60}
                  placeholder="Technogym" autoComplete="off"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBrand() } }} />
                <datalist id="ex-brands">{knownBrands.map((b) => <option key={b} value={b} />)}</datalist>
              </div>
              <button type="button" onClick={() => addBrand()} disabled={!brandDraft.trim()}>Ajouter la marque</button>
            </div>
          </fieldset>
          <fieldset className="muscle-picker stack-sm" aria-describedby="ex-gyms-hint">
            <legend>Salle(s) attachée(s)</legend>
            {gyms.length === 0 ? (
              <p className="hint" id="ex-gyms-hint">
                Aucune salle pour l’instant. Ajoute-les dans l’onglet <Link to="/salles">Salles</Link>, puis reviens les attacher.
              </p>
            ) : (
              <>
                <p className="hint" id="ex-gyms-hint">La machine n’est proposée en séance que dans les salles choisies.</p>
                <div className="muscle-chips" role="group" aria-label="Salles">
                  {gyms.map((g) => (
                    <button key={g.id} type="button" aria-pressed={pickedGyms.includes(g.id)} onClick={() => toggleGym(g.id)}>{g.name}</button>
                  ))}
                </div>
                {brands.length > 1 && pickedGyms.length > 0 && (
                  <div className="gym-brands stack-sm">
                    {gyms.filter((g) => pickedGyms.includes(g.id)).map((g) => (
                      <div key={g.id} className="field inline">
                        <label htmlFor={`ex-gym-brand-${g.id}`}>Marque à {g.name}</label>
                        <select id={`ex-gym-brand-${g.id}`} value={brandAt(g.id) ?? ''}
                          onChange={(e) => setGymBrands({ ...gymBrands, [g.id]: e.target.value })}>
                          <option value="" disabled>Choisir…</option>
                          {brands.map((b) => <option key={b} value={b}>{b}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </fieldset>
        </div>
      )}

      {machine === false && (
        <div className="setup-branch stack" role="group" aria-label="Sans machine">
          <fieldset className="segmented" aria-describedby="ex-material-hint">
            <legend>Matériel</legend>
            {MATERIALS.map((m) => (
              <label key={m}>
                <input type="radio" name="material" checked={material === m} onChange={() => setMaterial(m)} />
                {MATERIAL_LABELS[m]}
              </label>
            ))}
          </fieldset>
          <p className="hint" id="ex-material-hint">Pas de salle attachée : l’exercice est proposé dans toutes les salles.</p>
        </div>
      )}

      <div className="field">
        <label htmlFor="ex-desc">Consignes (facultatif)</label>
        <textarea id="ex-desc" name="description" rows={3} defaultValue={exercise?.description ?? ''} />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row between wrap">
        <button type="submit" className="primary" disabled={pending}>Enregistrer l’exercice</button>
        {onDelete && <button type="button" className="danger-link" onClick={onDelete}>Supprimer l’exercice</button>}
      </div>
    </form>
  )
}
