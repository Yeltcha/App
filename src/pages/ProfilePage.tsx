import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/auth'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useExercises } from '../lib/queries'
import { useViewedAthlete } from '../lib/athletes'
import { AthletePicker } from '../components/AthletePicker'
import { profileSummary, type BodyWeight, type ExerciseProgress, type Goal, type OneRepMax, type Profile } from '../lib/types'
import { formatKg, formatNumber, parseDecimal } from '../lib/numbers'
import { formatLongDate, formatShortDateYear, todayISO } from '../lib/dates'
import { LineChartCard } from '../components/LineChartCard'
import { ErrorMessage, Loading } from '../components/Feedback'
import { FoldAllButton, FoldSection } from '../components/FoldSection'
import { useFoldSections } from '../lib/foldSections'

export default function ProfilePage() {
  const { profile: me, refreshProfile } = useAuth()
  const [params] = useSearchParams()
  const view = useViewedAthlete()
  // Espace coach : le profil d'un athlète suivi (?athlete=), sinon le sien
  const wanted = view.coachView ? params.get('athlete') : null
  const athleteId = wanted && view.athletes.some((p) => p.id === wanted) ? wanted : me?.id
  const exercises = useExercises()
  const exerciseMap = byId(exercises.data)
  const queryClient = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState('')
  // Formulaire d'ajout affiché sous « 1RM et objectifs »
  const [adding, setAdding] = useState<'max' | 'goal'>('max')
  // Sections dépliables, repliées au départ : le résumé de chacune suffit pour lire la page
  const folds = useFoldSections('muscu:profil-sections', { infos: false, poids: false, max: false })

  const data = useQuery({
    queryKey: ['athlete-profile', athleteId],
    enabled: Boolean(athleteId),
    queryFn: async () => {
      const [p, weights, maxes, goals, progress] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', athleteId!).single(),
        supabase.from('body_weights').select('*').eq('athlete_id', athleteId!).order('measured_on'),
        supabase.from('one_rep_maxes').select('*').eq('athlete_id', athleteId!)
          .order('tested_on', { ascending: false }).order('created_at', { ascending: false }),
        supabase.from('goals').select('*').eq('athlete_id', athleteId!).order('created_at'),
        supabase.from('exercise_progress').select('exercise_id, estimated_1rm_kg').eq('athlete_id', athleteId!).not('estimated_1rm_kg', 'is', null),
      ])
      const profile = unwrap(p) as Profile
      const coach = profile.coach_id
        ? (await supabase.from('profiles').select('full_name').eq('id', profile.coach_id).maybeSingle()).data as { full_name: string } | null
        : null
      return {
        profile,
        coachName: coach?.full_name ?? null,
        weights: unwrap(weights) as BodyWeight[],
        maxes: unwrap(maxes) as OneRepMax[],
        goals: unwrap(goals) as Goal[],
        progress: unwrap(progress) as Pick<ExerciseProgress, 'exercise_id' | 'estimated_1rm_kg'>[],
      }
    },
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['athlete-profile', athleteId] })

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, message: string, form?: HTMLFormElement) {
    setError(null)
    setSaved('')
    const { error } = await action()
    if (error) {
      setError(error.message.includes('duplicate') ? 'Une mesure existe déjà pour cette date.' : error.message)
      return
    }
    form?.reset()
    setSaved(message)
    await refresh()
    await queryClient.invalidateQueries({ queryKey: ['stats', athleteId] })
  }

  if (data.isPending) return <Loading />
  if (data.error) return <ErrorMessage error={data.error} />
  const { profile, coachName, weights, maxes, goals, progress } = data.data
  // Une ligne par mouvement : dernier 1RM testé (la liste arrive du plus récent au plus ancien),
  // le test d'avant pour comparer, et les objectifs du même mouvement
  const maxesByExercise = new Map<string, OneRepMax[]>()
  for (const m of maxes) maxesByExercise.set(m.exercise_id, [...(maxesByExercise.get(m.exercise_id) ?? []), m])
  const bestEstimate = new Map<string, number>()
  for (const p of progress) bestEstimate.set(p.exercise_id, Math.max(bestEstimate.get(p.exercise_id) ?? 0, Number(p.estimated_1rm_kg)))
  const lifts = [...new Set([...maxesByExercise.keys(), ...goals.map((g) => g.exercise_id)])]
    .map((exerciseId) => {
      const [latest, previous] = maxesByExercise.get(exerciseId) ?? []
      const best = Math.max(0, bestEstimate.get(exerciseId) ?? 0, ...(maxesByExercise.get(exerciseId) ?? []).map((m) => Number(m.weight_kg)))
      return { exerciseId, latest, previous, best, goals: goals.filter((g) => g.exercise_id === exerciseId) }
    })
    .sort((a, b) => (exerciseMap.get(a.exerciseId)?.name ?? '').localeCompare(exerciseMap.get(b.exerciseId)?.name ?? '', 'fr'))
  const isMe = profile.id === me?.id
  const lastWeight = weights.at(-1)
  const openGoals = goals.filter((g) => !g.achieved_at).length
  const maxSummary = lifts.length === 0 ? 'Aucun 1RM ni objectif'
    : `${lifts.length} mouvement${lifts.length > 1 ? 's' : ''} suivi${lifts.length > 1 ? 's' : ''}${openGoals ? `, ${openGoals} objectif${openGoals > 1 ? 's' : ''} en cours` : ''}`

  function onProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const height = parseDecimal(String(f.get('height')))
    run(() => supabase.from('profiles').update({
      full_name: String(f.get('full_name')).trim(),
      birth_date: String(f.get('birth_date')) || null,
      height_cm: height,
    }).eq('id', profile.id), 'Profil enregistré.').then(() => isMe && refreshProfile())
  }

  function onWeight(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const weight = parseDecimal(String(f.get('weight')))
    const input = form.elements.namedItem('weight') as HTMLInputElement
    if (weight === null || weight < 20 || weight > 400) {
      input.setCustomValidity('Saisis un poids entre 20 et 400 kg, par exemple 78,4')
      input.reportValidity()
      return
    }
    run(() => supabase.from('body_weights').insert({ athlete_id: profile.id, weight_kg: weight, measured_on: String(f.get('date')) }), 'Poids enregistré.', form)
  }

  function onMax(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const weight = parseDecimal(String(f.get('max_weight')))
    const input = form.elements.namedItem('max_weight') as HTMLInputElement
    if (weight === null || weight <= 0) {
      input.setCustomValidity('Saisis une charge valide')
      input.reportValidity()
      return
    }
    run(() => supabase.from('one_rep_maxes').insert({
      athlete_id: profile.id, exercise_id: String(f.get('max_exercise')), weight_kg: weight, tested_on: String(f.get('max_date')),
    }), '1RM enregistré.', form)
  }

  function onGoal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const weight = parseDecimal(String(f.get('goal_weight')))
    const input = form.elements.namedItem('goal_weight') as HTMLInputElement
    if (weight === null || weight <= 0) {
      input.setCustomValidity('Saisis une charge valide')
      input.reportValidity()
      return
    }
    run(() => supabase.from('goals').insert({
      athlete_id: profile.id, exercise_id: String(f.get('goal_exercise')), target_1rm_kg: weight,
      target_date: String(f.get('goal_date')) || null,
    }), 'Objectif ajouté.', form)
  }

  const clearValidity = (e: FormEvent<HTMLInputElement>) => e.currentTarget.setCustomValidity('')
  const exerciseOptions = exercises.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)
  const today = todayISO()

  return (
    <div className="stack-lg" key={profile.id}>
      <h1>{isMe ? 'Mon profil' : `Profil de ${profile.full_name}`}</h1>
      {wanted && <AthletePicker athletes={view.athletes} value={athleteId} onChange={view.choose} />}
      <ErrorMessage error={error} />
      <p role="status" className="success">{saved}</p>

      <FoldAllButton allOpen={folds.allOpen()} onClick={(open) => folds.setAll(open)} />

      <FoldSection id="infos" title="Informations" open={folds.isOpen('infos')} onToggle={(o) => folds.setOpen('infos', o)}
        summary={coachName ? `Coach : ${coachName}` : `Profils : ${profileSummary(profile)}`}>
        <form onSubmit={onProfile} className="stack" aria-label="Informations">
          <p className="muted small">Profils : {profileSummary(profile)}</p>
          {profile.is_athlete && (
            <p className="coach-line">
              {coachName
                ? <>{isMe ? 'Ton coach' : 'Coach'} : <strong>{coachName}</strong></>
                : isMe && profile.is_autonomous ? 'Pas de coach : tu gères ta propre programmation.' : 'Pas de coach attribué.'}
            </p>
          )}
          <div className="field">
            <label htmlFor="full_name">Nom</label>
            <input id="full_name" name="full_name" defaultValue={profile.full_name} autoComplete="name" required />
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="birth_date">Date de naissance</label>
              <input id="birth_date" name="birth_date" type="date" defaultValue={profile.birth_date ?? ''} max={today} />
            </div>
            <div className="field">
              <label htmlFor="height">Taille (cm)</label>
              <input id="height" name="height" type="text" inputMode="decimal" defaultValue={profile.height_cm ?? ''} />
            </div>
          </div>
          <button type="submit" className="primary">Enregistrer</button>
        </form>
      </FoldSection>

      <FoldSection id="poids" title="Évolution du poids" open={folds.isOpen('poids')} onToggle={(o) => folds.setOpen('poids', o)}
        summary={lastWeight ? `Dernière pesée : ${formatKg(Number(lastWeight.weight_kg))}, le ${formatShortDateYear(lastWeight.measured_on)}` : 'Aucune pesée pour l’instant'}>
        <LineChartCard title="Poids de corps" unit="kg" points={weights.map((w) => ({ date: w.measured_on, value: Number(w.weight_kg) }))} />
        {isMe && <form onSubmit={onWeight} className="inline-form" aria-label="Ajouter une pesée">
          <div className="field">
            <label htmlFor="weight">Poids (kg)</label>
            <input id="weight" name="weight" type="text" inputMode="decimal" required onInput={clearValidity} />
          </div>
          <div className="field">
            <label htmlFor="date">Date</label>
            <input id="date" name="date" type="date" defaultValue={today} max={today} required />
          </div>
          <button type="submit">Ajouter</button>
        </form>}
      </FoldSection>

      <FoldSection id="max" title={isMe ? 'Mes 1RM et objectifs' : '1RM et objectifs'} open={folds.isOpen('max')} onToggle={(o) => folds.setOpen('max', o)}
        summary={maxSummary}>
        {lifts.length === 0 ? <p className="muted">Aucun 1RM ni objectif. Exemple : squat testé à 120 kg, objectif 150 kg.</p> : (
          <ul className="max-list">
            {lifts.map(({ exerciseId, latest, previous, best, goals: liftGoals }) => {
              const name = exerciseMap.get(exerciseId)?.name ?? 'Exercice'
              const estimated = !latest && best > 0
              return (
                <li key={exerciseId} className="max-row">
                  <div className="max-head">
                    <div className="max-info">
                      <span className="max-name">{name}</span>
                      <span className="muted small">
                        {latest ? <>Testé le {formatShortDateYear(latest.tested_on)}{previous && <> · avant : {formatKg(Number(previous.weight_kg))}</>}</>
                          : estimated ? 'Estimé à partir des séances' : 'Pas encore de 1RM'}
                      </span>
                    </div>
                    <span className="max-load">
                      {latest ? formatNumber(Number(latest.weight_kg)) : estimated ? `≈ ${formatNumber(best)}` : '–'}<span className="max-unit">kg</span>
                    </span>
                  </div>
                  {liftGoals.map((g) => {
                    const target = Number(g.target_1rm_kg)
                    const pct = Math.min(100, Math.round((best / target) * 100))
                    return (
                      <div key={g.id} className="max-goal">
                        {g.achieved_at ? (
                          <p className="small"><span className="badge">✓ Atteint</span> Objectif {formatKg(target)}, le {formatShortDateYear(g.achieved_at)}</p>
                        ) : (
                          <>
                            <label className="small" htmlFor={`goal-${g.id}`}>
                              Objectif {formatKg(target)} : {pct} %
                              {g.target_date && <span className="muted">, avant le {formatLongDate(g.target_date)}</span>}
                            </label>
                            <progress id={`goal-${g.id}`} max={100} value={pct}>{pct} %</progress>
                          </>
                        )}
                        <span className="row wrap">
                          {!g.achieved_at && (
                            <button type="button" onClick={() => run(() => supabase.from('goals').update({ achieved_at: today }).eq('id', g.id), 'Bravo, objectif atteint !')}>
                              Marquer atteint
                            </button>
                          )}
                          <button type="button" className="danger-link" aria-label={`Supprimer l’objectif ${formatKg(target)} en ${name}`} onClick={() => run(() => supabase.from('goals').delete().eq('id', g.id), 'Objectif supprimé.')}>
                            Supprimer
                          </button>
                        </span>
                      </div>
                    )
                  })}
                </li>
              )
            })}
          </ul>
        )}

        <fieldset className="segmented">
          <legend>Ajouter</legend>
          <label><input type="radio" name="adding" checked={adding === 'max'} onChange={() => setAdding('max')} />Un 1RM testé</label>
          <label><input type="radio" name="adding" checked={adding === 'goal'} onChange={() => setAdding('goal')} />Un objectif</label>
        </fieldset>
        {adding === 'max' ? (
          <form onSubmit={onMax} className="inline-form" aria-label="Ajouter un 1RM">
            <div className="field span-all">
              <label htmlFor="max_exercise">Exercice</label>
              <select id="max_exercise" name="max_exercise" required>{exerciseOptions}</select>
            </div>
            <div className="field">
              <label htmlFor="max_weight">Charge (kg)</label>
              <input id="max_weight" name="max_weight" type="text" inputMode="decimal" required onInput={clearValidity} />
            </div>
            <div className="field">
              <label htmlFor="max_date">Date du test</label>
              <input id="max_date" name="max_date" type="date" defaultValue={today} max={today} required />
            </div>
            <button type="submit">Ajouter</button>
          </form>
        ) : (
          <form onSubmit={onGoal} className="inline-form" aria-label="Ajouter un objectif">
            <div className="field span-all">
              <label htmlFor="goal_exercise">Exercice</label>
              <select id="goal_exercise" name="goal_exercise" required>{exerciseOptions}</select>
            </div>
            <div className="field">
              <label htmlFor="goal_weight">1RM visé (kg)</label>
              <input id="goal_weight" name="goal_weight" type="text" inputMode="decimal" required onInput={clearValidity} />
            </div>
            <div className="field">
              <label htmlFor="goal_date">Échéance (facultatif)</label>
              <input id="goal_date" name="goal_date" type="date" min={today} />
            </div>
            <button type="submit">Ajouter</button>
          </form>
        )}
      </FoldSection>

      {isMe && (
        <button type="button" onClick={() => supabase.auth.signOut()}>Se déconnecter</button>
      )}
    </div>
  )
}
