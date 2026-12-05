import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useExercises, useProfiles } from '../lib/queries'
import { fetchGoogleSheet, readSheetFile, saveImportedProgram } from '../lib/programImport'
import { parseWorkbook, setsSummary, type ImportPlan } from '../lib/sheetImport'
import type { SheetData } from '../lib/xlsx'
import { BLOCK_GOAL_LABELS } from '../lib/blocks'
import { MUSCLE_LABELS } from '../lib/types'
import { useWideScreen } from '../lib/useMedia'
import { ErrorMessage, Loading } from '../components/Feedback'

/** Modèle Google Sheets à copier (Fichier > Créer une copie) */
const TEMPLATE_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1RBDqh7U0oE-Y2XmhEy3Mf4G2EwtYjNBLvODP2Fik86U/copy'
const TEMPLATE_XLSX = '/modele-programme-praug.xlsx'
const LINK_KEY = 'praug:import-sheet-url'

type Source = { kind: 'link'; link: string } | { kind: 'file'; file: File }

export default function ProgramImportPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const wide = useWideScreen()
  const exercises = useExercises()
  const profiles = useProfiles()
  const [link, setLink] = useState(() => localStorage.getItem(LINK_KEY) ?? '')
  const [source, setSource] = useState<Source | null>(null)
  const [sheets, setSheets] = useState<SheetData[] | null>(null)
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [copied, setCopied] = useState('')

  const plan = useMemo(() => (sheets && exercises.data ? parseWorkbook(sheets, exercises.data) : null), [sheets, exercises.data])

  async function read(next: Source) {
    setSource(next)
    setReading(true)
    setReadError(null)
    setSaveError(null)
    try {
      setSheets(next.kind === 'link' ? await fetchGoogleSheet(next.link) : await readSheetFile(next.file))
      if (next.kind === 'link') localStorage.setItem(LINK_KEY, next.link)
    } catch (e) {
      setSheets(null)
      setReadError(e instanceof Error ? e.message : String(e))
    } finally {
      setReading(false)
    }
  }

  function onLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void read({ kind: 'link', link: link.trim() })
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0]
    if (file) void read({ kind: 'file', file })
    e.currentTarget.value = ''
  }

  async function copyLibrary() {
    const names = (exercises.data ?? []).map((x) => x.name).join('\n')
    try {
      await navigator.clipboard.writeText(names)
      setCopied(`${exercises.data?.length ?? 0} exercices copiés : colle-les dans la colonne A de l’onglet Listes.`)
    } catch {
      setCopied('Copie impossible dans ce navigateur.')
    }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!plan) return
    const f = new FormData(e.currentTarget)
    setSaving(true)
    setSaveError(null)
    try {
      const id = await saveImportedProgram(plan, String(f.get('name')).trim(), String(f.get('athlete')) || null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['programs'] }),
        queryClient.invalidateQueries({ queryKey: ['exercises'] }),
      ])
      // Grille des semaines pour une programmation par blocs ; séances fixes sinon
      navigate(plan.workouts.some((w) => w.block !== null) && wide ? `/programmes/${id}/blocs` : `/programmes/${id}`)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  const defaultName = source?.kind === 'file' ? source.file.name.replace(/\.[^.]+$/, '') : 'Programme importé'

  return (
    <div className="stack-lg">
      <div className="stack-sm">
        <Link to="/programmes" className="muted small">← Programmes</Link>
        <h1>Importer un programme</h1>
        <p className="muted">Écris le programme dans le modèle de tableur, puis importe-le : l’app vérifie chaque ligne et te montre un aperçu avant de créer le programme.</p>
      </div>

      <section className="card stack">
        <h2>1. Le modèle</h2>
        <p className="muted small">Onglet Séances fixes : les séances qui se répètent, une ligne par exercice (et une ligne par série si tu veux les détailler). Onglet Bloc Force : des blocs Force réutilisables (un exercice, ses séances, boucle et test 1RM), reliés aux séances fixes par la colonne Bloc Force. Onglet Aide : le rôle de chaque colonne.</p>
        <div className="row wrap">
          <a className="button" href={TEMPLATE_SHEET_URL} target="_blank" rel="noreferrer">Copier le modèle Google Sheets</a>
          <a className="button" href={TEMPLATE_XLSX} download>Télécharger le modèle Excel</a>
          <button type="button" onClick={copyLibrary} disabled={!exercises.data}>Copier ma bibliothèque</button>
        </div>
        <p className="success small" role="status">{copied}</p>
      </section>

      <section className="card stack">
        <h2>2. Ton tableur</h2>
        <form onSubmit={onLink} className="stack-sm">
          <div className="field">
            <label htmlFor="imp-link">Lien du Google Sheets</label>
            <input id="imp-link" type="url" inputMode="url" placeholder="https://docs.google.com/spreadsheets/d/…" value={link}
              onChange={(e) => setLink(e.target.value)} required />
            <span className="hint">Tous les onglets sont lus. Le fichier doit être partagé « Tous les utilisateurs disposant du lien », en lecture.</span>
          </div>
          <div className="row wrap">
            <button type="submit" className="primary" disabled={reading}>{reading && source?.kind === 'link' ? 'Lecture…' : 'Lire le Google Sheets'}</button>
          </div>
        </form>
        <div className="field">
          <label htmlFor="imp-file">Ou un fichier Excel (.xlsx) ou CSV</label>
          <input id="imp-file" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} />
        </div>
        {reading && <Loading label="Lecture du tableur…" />}
        <ErrorMessage error={readError} />
        {exercises.isPending && sheets && <Loading label="Chargement de la bibliothèque…" />}
      </section>

      {plan && <Preview plan={plan} onReload={source ? () => void read(source) : undefined} reading={reading} />}

      {plan && plan.errors.length === 0 && (
        <section className="card stack">
          <h2>3. Créer le programme</h2>
          <form onSubmit={save} className="stack" key={defaultName}>
            <div className="field">
              <label htmlFor="imp-name">Nom du programme</label>
              <input id="imp-name" name="name" required defaultValue={defaultName} />
            </div>
            <div className="field">
              <label htmlFor="imp-athlete">Attribuer à</label>
              <select id="imp-athlete" name="athlete" defaultValue="">
                <option value="">Personne (modèle)</option>
                {profiles.data?.filter((p) => p.is_athlete).map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Sans nom'}</option>)}
              </select>
            </div>
            <ErrorMessage error={saveError} />
            <button type="submit" className="primary cta" disabled={saving}>{saving ? 'Création…' : 'Créer le programme'}</button>
          </form>
        </section>
      )}
    </div>
  )
}

/** « Bloc Force, ligne 4 », « Ligne 4 » ou « Bloc Force » */
function issuePlace(e: ImportPlan['errors'][number]): string {
  if (e.sheet && e.row > 0) return `${e.sheet}, ligne ${e.row}`
  return e.sheet ?? (e.row > 0 ? `Ligne ${e.row}` : '')
}

function Preview({ plan, onReload, reading }: { plan: ImportPlan; onReload?: () => void; reading: boolean }) {
  const exerciseCount = plan.workouts.reduce((n, w) => n + w.exercises.length, 0)
  const reload = onReload && (
    <button type="button" onClick={onReload} disabled={reading}>{reading ? 'Lecture…' : 'Relire le tableur'}</button>
  )

  if (plan.errors.length) {
    return (
      <section className="card stack" aria-labelledby="imp-errors">
        <h2 id="imp-errors">À corriger dans le tableur</h2>
        <p className="muted small">{plan.errors.length} problème{plan.errors.length > 1 ? 's' : ''}. Corrige le tableur puis relis-le : rien n’est créé tant qu’il reste une erreur.</p>
        <ul className="stack-sm">
          {plan.errors.map((e, i) => (
            <li key={i}>{issuePlace(e) && <strong>{issuePlace(e)} : </strong>}{e.message}</li>
          ))}
        </ul>
        {reload && <div className="row">{reload}</div>}
      </section>
    )
  }

  const groups: { title: string; goal?: string; workouts: ImportPlan['workouts'] }[] = []
  for (const w of plan.workouts) {
    const title = w.block === null ? (plan.forcePlans.length || plan.forceBlocks.length ? 'Séances fixes' : 'Cycle de séances') : `${plan.blocks[w.block].name} · semaine ${w.week}`
    const last = groups.at(-1)
    if (last?.title === title) last.workouts.push(w)
    else groups.push({ title, goal: w.block === null ? undefined : BLOCK_GOAL_LABELS[plan.blocks[w.block].goal], workouts: [w] })
  }

  return (
    <section className="card stack" aria-labelledby="imp-preview">
      <div className="row between wrap">
        <h2 id="imp-preview">Aperçu</h2>
        {reload}
      </div>
      <p>
        {plan.blocks.length > 0 && <>{plan.blocks.length} bloc{plan.blocks.length > 1 ? 's' : ''}{plan.forcePlans.length ? ' Force' : ''} ({plan.blocks.reduce((n, b) => n + b.weeks, 0)} {plan.forcePlans.length ? 'séances de bloc' : 'semaines'}), </>}
        {plan.forceBlocks.length > 0 && <>{plan.forceBlocks.length} bloc{plan.forceBlocks.length > 1 ? 's' : ''} Force ({plan.forceBlocks.reduce((n, b) => n + b.steps.length, 0)} séances de bloc), </>}
        {plan.workouts.length} séance{plan.workouts.length > 1 ? 's' : ''}, {exerciseCount} exercice{exerciseCount > 1 ? 's' : ''}.
      </p>
      {plan.newExercises.length > 0 && (
        <p className="small">
          Nouveaux exercices ajoutés à la bibliothèque : {plan.newExercises.map((e) => `${e.name} (${MUSCLE_LABELS[e.muscle_group]})`).join(', ')}.
        </p>
      )}
      {plan.forcePlans.length > 0 && <ForcePreview plan={plan} />}
      {plan.forceBlocks.length > 0 && <ForceBlocksPreview plan={plan} />}
      {groups.map((g, i) => (
        <details key={i} open={i === 0}>
          <summary><strong>{g.title}</strong>{g.goal && <span className="muted"> · {g.goal}</span>} <span className="muted small">({g.workouts.length} séance{g.workouts.length > 1 ? 's' : ''})</span></summary>
          <div className="stack">
            {g.workouts.map((w, j) => (
              <article key={j} className="stack-sm">
                <h3 className="small-title">{w.name}</h3>
                <ol className="stack-sm">
                  {w.exercises.map((e, k) => (
                    <li key={k}>
                      {e.superset_with_previous && <span className="superset-tag">↳ superset </span>}
                      <strong>{e.name}</strong>
                      {e.newExercise && <> <span className="badge">nouveau</span></>}
                      {e.specialty === 'force' && <> <span className="badge">Force</span></>}
                      <span className="muted small"> · {e.forceBlock !== undefined ? `suit le bloc ${plan.forceBlocks[e.forceBlock].name}` : setsSummary(e)} · repos {e.rest_sec} s</span>
                      {e.notes && <div className="notes small">{e.notes}</div>}
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        </details>
      ))}
    </section>
  )
}

/** Bloc Force : séance par séance, les séries de chaque exercice Force */
function ForcePreview({ plan }: { plan: ImportPlan }) {
  const weeks: { title: string; goal: string; items: ImportPlan['forcePlans'] }[] = []
  const sorted = [...plan.forcePlans].sort((a, b) => a.block - b.block || a.week - b.week || a.workout - b.workout || a.exercise - b.exercise)
  for (const f of sorted) {
    const title = `${plan.blocks[f.block].name} · séance ${f.week}`
    const last = weeks.at(-1)
    if (last?.title === title) last.items.push(f)
    else weeks.push({ title, goal: BLOCK_GOAL_LABELS[plan.blocks[f.block].goal], items: [f] })
  }
  return (
    <div className="stack-sm">
      <h3>Bloc Force</h3>
      {weeks.map((w, i) => (
        <details key={i} open={i === 0}>
          <summary><strong>{w.title}</strong><span className="muted"> · {w.goal}</span></summary>
          <ul className="stack-sm">
            {w.items.map((f, j) => {
              const workout = plan.workouts[f.workout]
              const item = workout.exercises[f.exercise]
              return (
                <li key={j}>
                  <strong>{item.name}</strong> <span className="muted small">({workout.name})</span>
                  <span className="muted small"> · {setsSummary({ ...item, set_plan: f.set_plan })}</span>
                  {f.notes && <div className="notes small">{f.notes}</div>}
                </li>
              )
            })}
          </ul>
        </details>
      ))}
    </div>
  )
}

/** Blocs Force réutilisables : exercice, boucle, et les séries de chaque séance du bloc */
function ForceBlocksPreview({ plan }: { plan: ImportPlan }) {
  return (
    <div className="stack-sm">
      <h3>Blocs Force</h3>
      <p className="muted small">Créés dans la bibliothèque Blocs Force, réutilisables pour d’autres athlètes.</p>
      {plan.forceBlocks.map((b, i) => {
        const used = plan.workouts.filter((w) => w.exercises.some((e) => e.forceBlock === i)).map((w) => w.name)
        return (
          <details key={i} open={i === 0}>
            <summary>
              <strong>{b.name}</strong>
              <span className="muted"> · {b.exercise} · {b.steps.length} séance{b.steps.length > 1 ? 's' : ''}, {b.loops ? 'boucle' : 's’arrête à la fin'}, repos {b.rest_sec} s</span>
              <span className="muted small"> ({used.length ? `séance${used.length > 1 ? 's' : ''} ${used.join(', ')}` : 'utilisé dans aucune séance'})</span>
            </summary>
            <ol className="stack-sm">
              {b.steps.map((st, j) => (
                <li key={j}>
                  <strong>Séance {j + 1}</strong>{st.test_1rm && <> <span className="badge">Test 1RM</span></>}
                  <span className="muted small"> · {setsSummary({ specialty: 'force', set_plan: st.set_plan, target_sets: 1, rep_min: 1, rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null })}</span>
                  {st.notes && <div className="notes small">{st.notes}</div>}
                </li>
              ))}
            </ol>
          </details>
        )
      })}
    </div>
  )
}
