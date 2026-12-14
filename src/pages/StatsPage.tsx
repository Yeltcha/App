import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useViewedAthlete } from '../lib/athletes'
import { AthletePicker } from '../components/AthletePicker'
import { supabase, unwrap } from '../lib/supabase'
import { selectAll } from '../lib/selectAll'
import { byId, useExercises } from '../lib/queries'
import type { ExerciseProgress, Goal, OneRepMax, SessionSummary } from '../lib/types'
import { average, formatKg, formatNumber } from '../lib/numbers'
import { formatDuration, localDateOf } from '../lib/dates'
import { LineChartCard } from '../components/LineChartCard'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { FoldSection } from '../components/FoldSection'
import { useFoldSections } from '../lib/foldSections'
import { best1RM } from '../lib/rpe'
import { dropShare } from '../lib/dropSet'
import { historyKey } from '../lib/lastSession'
import { gripKey, gripLabel, hasGrip, parseGripKey, type GripChoice } from '../lib/grips'

type Metric = 'estimated_1rm_kg' | 'top_weight_kg' | 'volume_kg'
const METRICS: { value: Metric; label: string }[] = [
  { value: 'estimated_1rm_kg', label: '1RM estimé' },
  { value: 'top_weight_kg', label: 'Charge max' },
  { value: 'volume_kg', label: 'Volume' },
]

export default function StatsPage() {
  const [params, setParams] = useSearchParams()
  const view = useViewedAthlete()
  const { athleteId } = view
  const exercises = useExercises()
  const exerciseMap = byId(exercises.data)
  const queryClient = useQueryClient()
  const [metric, setMetric] = useState<Metric>('estimated_1rm_kg')
  const [now] = useState(() => Date.now())
  // Sections dépliables : les indicateurs ouverts au départ, le reste replié
  const folds = useFoldSections('muscu:stats-sections', { indicateurs: true, favoris: false, progression: false })

  const data = useQuery({
    queryKey: ['stats', athleteId],
    enabled: Boolean(athleteId),
    queryFn: async () => {
      const [summaries, progress, favorites, goals, maxes] = await Promise.all([
        selectAll((from, to) => supabase.from('session_summaries').select('*').eq('athlete_id', athleteId!)
          .order('started_at').order('session_id').range(from, to)),
        selectAll((from, to) => supabase.from('exercise_progress').select('*').eq('athlete_id', athleteId!)
          .order('started_at').order('session_id').order('exercise_id').order('machine_brand').order('grip').order('grip_width').range(from, to)),
        supabase.from('favorite_exercises').select('exercise_id').eq('athlete_id', athleteId!),
        supabase.from('goals').select('*').eq('athlete_id', athleteId!),
        supabase.from('one_rep_maxes').select('*').eq('athlete_id', athleteId!).order('tested_on').order('created_at'),
      ])
      return {
        summaries: summaries as SessionSummary[],
        progress: progress as ExerciseProgress[],
        favorites: new Set((unwrap(favorites) as { exercise_id: string }[]).map((f) => f.exercise_id)),
        goals: unwrap(goals) as Goal[],
        maxes: unwrap(maxes) as OneRepMax[],
      }
    },
  })

  // Courbes par exercice, par marque et par prise : une chest press Matrix et une Technogym ont chacune la leur,
  // comme un tirage vertical en pronation large et le même en supination serrée
  const trained = useMemo(() => {
    const entries = new Map<string, { key: string; exerciseId: string; brand: string | null; grip: GripChoice }>()
    for (const p of data.data?.progress ?? []) {
      const key = historyKey(p.exercise_id, p.machine_brand, p)
      if (!entries.has(key)) entries.set(key, { key, exerciseId: p.exercise_id, brand: p.machine_brand, grip: { grip: p.grip ?? null, grip_width: p.grip_width ?? null } })
    }
    const fav = data.data?.favorites ?? new Set()
    return [...entries.values()].sort((a, b) => Number(fav.has(b.exerciseId)) - Number(fav.has(a.exerciseId)) ||
      (exerciseMap.get(a.exerciseId)?.name ?? '').localeCompare(exerciseMap.get(b.exerciseId)?.name ?? '', 'fr') ||
      (a.brand === b.brand ? 0 : a.brand === null ? 1 : b.brand === null ? -1 : a.brand.localeCompare(b.brand, 'fr')) ||
      Number(hasGrip(a.grip)) - Number(hasGrip(b.grip)) || gripLabel(a.grip).localeCompare(gripLabel(b.grip), 'fr'))
  }, [data.data, exerciseMap])

  const wantedId = params.get('exercice')
  const wantedKey = wantedId ? historyKey(wantedId, params.get('marque'), parseGripKey(params.get('prise'))) : null
  const selected = trained.find((t) => t.key === wantedKey) ?? trained.find((t) => t.exerciseId === wantedId) ?? trained[0]
  const selectedId = selected?.exerciseId ?? ''
  /**
   * « Chest press (Matrix) », « Tirage vertical (pronation · large) » ; sans marque, « (marque non précisée) »
   * si l'exercice a aussi des séances avec marque, de même « (prise non précisée) » pour la prise.
   */
  const trainedLabel = (t: { exerciseId: string; brand: string | null; grip: GripChoice }) => {
    const name = exerciseMap.get(t.exerciseId)?.name ?? 'Exercice'
    const others = trained.filter((o) => o.exerciseId === t.exerciseId)
    const parts = [
      t.brand ?? (others.some((o) => o.brand) ? 'marque non précisée' : ''),
      hasGrip(t.grip) ? gripLabel(t.grip).toLocaleLowerCase('fr') : others.some((o) => hasGrip(o.grip)) ? 'prise non précisée' : '',
    ].filter(Boolean)
    return parts.length ? `${name} (${parts.join(' · ')})` : name
  }

  async function toggleFavorite(exerciseId: string) {
    if (!athleteId || !data.data) return
    if (data.data.favorites.has(exerciseId)) {
      await supabase.from('favorite_exercises').delete().eq('athlete_id', athleteId).eq('exercise_id', exerciseId)
    } else {
      await supabase.from('favorite_exercises').insert({ athlete_id: athleteId, exercise_id: exerciseId })
    }
    await queryClient.invalidateQueries({ queryKey: ['stats', athleteId] })
  }

  if (view.noAthlete) return <Empty>Aucun athlète suivi pour l’instant. Invite-en un depuis la page Athlètes.</Empty>
  if (data.isPending) return <Loading />
  if (data.error) return <ErrorMessage error={data.error} />
  const { summaries, progress, favorites, goals, maxes } = data.data

  const last30 = summaries.filter((s) => Date.parse(s.started_at) > now - 30 * 86_400_000)
  const avgDuration = average(summaries.map((s) => s.duration_sec))
  const avgRpe = average(summaries.flatMap((s) => (s.rpe ? [Number(s.rpe)] : [])))
  const avgVolume = average(summaries.map((s) => Number(s.volume_kg)))
  // Part du volume faite en drop sets, sur toutes les séances
  const volumeShare = dropShare(
    summaries.reduce((t, s) => t + Number(s.volume_kg), 0),
    summaries.reduce((t, s) => t + Number(s.drop_volume_kg ?? 0), 0),
  )

  const bestFor = (exerciseId: string) => best1RM(exerciseId, progress, maxes)
  // 1RM de la courbe choisie : celui de sa marque et de sa prise (les 1RM testés n'en ont pas, ils comptent sans marque ni prise)
  const bestSelected = selected
    ? best1RM(selected.exerciseId, progress.filter((p) => historyKey(p.exercise_id, p.machine_brand, p) === selected.key), selected.brand || hasGrip(selected.grip) ? [] : maxes)
    : 0

  const points = progress
    .filter((p) => selected && historyKey(p.exercise_id, p.machine_brand, p) === selected.key && p[metric] !== null)
    .map((p) => ({
      date: localDateOf(p.started_at),
      value: Number(p[metric]),
      // Volume : la part faite en drop sets, tracée à part
      ...(metric === 'volume_kg' ? { part: Number(p.drop_volume_kg ?? 0) } : {}),
    }))
  const goal = goals.find((g) => g.exercise_id === selectedId && !g.achieved_at)
  const featured = [...favorites].filter((id) => exerciseMap.has(id))
  /** Choix d'une courbe : l'exercice, et sa marque s'il en a une */
  const selectTrained = (key: string) => {
    const t = trained.find((x) => x.key === key)
    const next = new URLSearchParams(params)
    if (t) next.set('exercice', t.exerciseId)
    if (t?.brand) next.set('marque', t.brand)
    else next.delete('marque')
    if (t && hasGrip(t.grip)) next.set('prise', gripKey(t.grip))
    else next.delete('prise')
    setParams(next, { replace: true })
  }
  // Un exercice mis en avant ouvre sa courbe (sa première marque)
  const showProgress = (id: string) => {
    selectTrained(trained.find((t) => t.exerciseId === id)?.key ?? id)
    folds.setOpen('progression', true)
    requestAnimationFrame(() => document.getElementById('progression-titre')?.scrollIntoView({ block: 'start' }))
  }

  return (
    <div className="stack-lg">
      <h1>Statistiques</h1>
      {view.coachView && <AthletePicker athletes={view.athletes} value={athleteId} onChange={view.choose} />}

      <FoldSection id="indicateurs" title="Indicateurs" open={folds.isOpen('indicateurs')} onToggle={(o) => folds.setOpen('indicateurs', o)}
        summary={`${last30.length} séance${last30.length > 1 ? 's' : ''} sur les 30 derniers jours`}>
        <dl className="kpis">
          <div className="kpi"><dt>Séances (30 j)</dt><dd>{last30.length}</dd></div>
          <div className="kpi"><dt>Durée moyenne</dt><dd>{avgDuration === null ? '–' : formatDuration(0, avgDuration * 1000)}</dd></div>
          <div className="kpi"><dt>Intensité moyenne</dt><dd>{avgRpe === null ? '–' : `RPE ${formatNumber(avgRpe)}`}</dd></div>
          <div className="kpi">
            <dt>Volume moyen{volumeShare !== null && <span className="kpi-note">dont {volumeShare} % en drop sets</span>}</dt>
            <dd>{avgVolume === null ? '–' : formatKg(avgVolume)}</dd>
          </div>
        </dl>
      </FoldSection>

      {featured.length > 0 && (
        <FoldSection id="favoris" title="Exercices mis en avant" open={folds.isOpen('favoris')} onToggle={(o) => folds.setOpen('favoris', o)}
          summary={featured.length === 1 ? exerciseMap.get(featured[0])!.name : `${featured.length} exercices`}>
          <ul className="plain-list featured">
            {featured.map((id) => {
              const best = bestFor(id)
              const g = goals.find((x) => x.exercise_id === id && !x.achieved_at)
              const pct = g ? Math.min(100, Math.round((best / Number(g.target_1rm_kg)) * 100)) : null
              return (
                <li key={id} className="card">
                  <button type="button" className="link" onClick={() => showProgress(id)}>
                    <strong>{exerciseMap.get(id)!.name}</strong>
                  </button>
                  <p className="lead">{best > 0 ? formatKg(best) : '–'} <span className="muted small">1RM</span></p>
                  {g && pct !== null && (
                    <>
                      <label className="small" htmlFor={`goal-${id}`}>Objectif {formatKg(Number(g.target_1rm_kg))} : {pct} %</label>
                      <progress id={`goal-${id}`} max={100} value={pct}>{pct} %</progress>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </FoldSection>
      )}

      <FoldSection id="progression" title="Progression par exercice" open={folds.isOpen('progression')} onToggle={(o) => folds.setOpen('progression', o)}
        summary={selected && exerciseMap.get(selectedId) ? `${trainedLabel(selected)}, 1RM ${bestSelected > 0 ? formatKg(bestSelected) : '–'}` : 'Aucune séance terminée'}>
        {trained.length === 0 ? (
          <p className="muted">Termine une séance pour voir ta progression.</p>
        ) : (
          <>
            <div className="row wrap">
              <div className="field grow">
                <label htmlFor="exercise">Exercice</label>
                <select id="exercise" value={selected?.key ?? ''} onChange={(e) => selectTrained(e.target.value)}>
                  {trained.map((t) => (
                    <option key={t.key} value={t.key}>{favorites.has(t.exerciseId) ? '★ ' : ''}{trainedLabel(t)}</option>
                  ))}
                </select>
              </div>
              {!view.coachView && <button type="button" aria-pressed={favorites.has(selectedId)} onClick={() => toggleFavorite(selectedId)}>
                {favorites.has(selectedId) ? '★ Mis en avant' : '☆ Mettre en avant'}
              </button>}
            </div>
            <fieldset className="segmented">
              <legend>Mesure</legend>
              {METRICS.map((m) => (
                <label key={m.value}>
                  <input type="radio" name="metric" value={m.value} checked={metric === m.value} onChange={() => setMetric(m.value)} />
                  {m.label}
                </label>
              ))}
            </fieldset>
            <LineChartCard
              title={METRICS.find((m) => m.value === metric)!.label}
              unit="kg"
              points={points}
              partLabel={metric === 'volume_kg' ? 'Dont drop sets' : undefined}
              target={goal && metric === 'estimated_1rm_kg' ? { value: Number(goal.target_1rm_kg), label: `Objectif ${formatNumber(Number(goal.target_1rm_kg))} kg` } : undefined}
            />
          </>
        )}
      </FoldSection>
    </div>
  )
}
