/// <reference types="node" />
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  closestExercise, FIXED_COLUMNS, FORCE_COLUMNS, googleSheetExportUrl, parseCsv, parsePercent, parseProgramSheet, parseReps, parseRest,
  parseRpe, parseWorkbook, setsSummary, TEMPLATE_COLUMNS,
} from './sheetImport'
import { readXlsx } from './xlsx'

const library = [
  'Développé couché barre', 'Rowing barre', 'Squat barre', 'Développé épaules haltères', 'Élévations latérales',
  'Curl haltères incliné', 'Extension triceps poulie haute', 'Soulevé de terre jambes tendues', 'Leg curl',
  'Rameur', 'Tractions', 'Relevé de jambes suspendu',
].map((name, i) => ({ id: `ex${i}`, name }))

const HEADER = [...TEMPLATE_COLUMNS]
const cardioLibrary = [
  ...library.map((e) => (e.name === 'Rameur' ? { ...e, muscle_group: 'cardio' as const } : e)),
  { id: 'ski', name: 'SkiErg', muscle_group: 'cardio' as const },
  { id: 'velo', name: 'Vélo', muscle_group: 'cardio' as const },
]
/** Ligne du tableau à partir de colonnes nommées */
const line = (values: Partial<Record<(typeof TEMPLATE_COLUMNS)[number], string>>) => HEADER.map((h) => values[h] ?? '')

describe('lecture des valeurs', () => {
  it('reps', () => {
    expect(parseReps('8')).toEqual({ min: 8, max: null })
    expect(parseReps('8-10')).toEqual({ min: 8, max: 10 })
    expect(parseReps('6 à 8')).toEqual({ min: 6, max: 8 })
    expect(parseReps('10-8')).toBeUndefined()
    expect(parseReps('08/10/2026')).toBeUndefined()
  })
  it('repos', () => {
    expect(parseRest('90')).toBe(90)
    expect(parseRest('90 s')).toBe(90)
    expect(parseRest('1:30')).toBe(90)
    expect(parseRest('2 min')).toBe(120)
    expect(parseRest("2'30")).toBe(150)
    expect(parseRest('beaucoup')).toBeUndefined()
  })
  it('RPE et pourcentage', () => {
    expect(parseRpe('7,5')).toBe(7.5)
    expect(parseRpe('@8')).toBe(8)
    expect(parseRpe('7.3')).toBeUndefined()
    expect(parseRpe('5')).toBeUndefined()
    expect(parsePercent('-10 %')).toBe(10)
    expect(parsePercent('12,5')).toBe(12.5)
    expect(parsePercent('120')).toBeUndefined()
  })
  it('exercice le plus proche', () => {
    expect(closestExercise('Developpe couche', library)).toBe('Développé couché barre')
    expect(closestExercise('Squatt barre', library)).toBe('Squat barre')
    expect(closestExercise('Natation', library)).toBeNull()
  })
})

describe('CSV', () => {
  it('virgules, guillemets et retours à la ligne', () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,"2\n3",\n')).toEqual([['a', 'b, c', 'd "e"'], ['1', '2\n3', '']])
  })
  it('point-virgule (Excel en français)', () => {
    expect(parseCsv('Séance;Exercice\nPush;Dips')).toEqual([['Séance', 'Exercice'], ['Push', 'Dips']])
  })
})

describe('lien Google Sheets', () => {
  it('lien de partage : export Excel de tous les onglets', () => {
    expect(googleSheetExportUrl('https://docs.google.com/spreadsheets/d/AbC-12_x/edit?usp=sharing#gid=42'))
      .toBe('https://docs.google.com/spreadsheets/d/AbC-12_x/export?format=xlsx')
    expect(googleSheetExportUrl('https://docs.google.com/spreadsheets/d/AbC/edit'))
      .toBe('https://docs.google.com/spreadsheets/d/AbC/export?format=xlsx')
  })
  it('lien publié sur le Web', () => {
    expect(googleSheetExportUrl('https://docs.google.com/spreadsheets/d/e/2PACX-1v/pubhtml?gid=7&single=true'))
      .toBe('https://docs.google.com/spreadsheets/d/e/2PACX-1v/pub?output=xlsx')
  })
  it('autre adresse', () => {
    expect(googleSheetExportUrl('https://example.com/x.csv')).toBeNull()
    expect(googleSheetExportUrl('pas un lien')).toBeNull()
  })
})

describe('programme', () => {
  it('cycle simple : séances reprises de la ligne du dessus, séries identiques', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'Push', Exercice: 'développé couché barre', Séries: '4', Reps: '6-8', 'Charge (kg)': '80', 'Repos (s)': '2 min' }),
      line({ Exercice: 'Élévations latérales', Séries: '3', Reps: '12', RPE: '9', Tempo: '2 0 1 0' }),
      [],
      line({ Séance: 'Pull', Exercice: 'Tractions', Séries: '3', Reps: '8' }),
    ], library)
    expect(plan.errors).toEqual([])
    expect(plan.blocks).toEqual([])
    expect(plan.workouts.map((w) => [w.name, w.block, w.week, w.position, w.exercises.length])).toEqual([
      ['Push', null, null, 0, 2], ['Pull', null, null, 1, 1],
    ])
    expect(plan.workouts[0].exercises[0]).toMatchObject({
      exercise_id: 'ex0', name: 'Développé couché barre', target_sets: 4, rep_min: 6, rep_max: 8,
      target_weight_kg: 80, rest_sec: 120, set_plan: null, superset_with_previous: false,
    })
    expect(plan.workouts[0].exercises[1]).toMatchObject({ target_rpe: 9, tempo: '2-0-1-0', rest_sec: 90 })
  })

  it('blocs, semaines et séances par semaine', () => {
    const plan = parseProgramSheet([
      ['Programme de Léa'],
      HEADER,
      line({ Bloc: 'Hypertrophie', Objectif: 'hypertrophie', Semaine: '1', Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '8' }),
      line({ Séance: 'B', Exercice: 'Rowing barre', Séries: '3', Reps: '8' }),
      line({ Semaine: '2', Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '8' }),
      line({ Séance: 'B', Exercice: 'Rowing barre', Séries: '3', Reps: '8' }),
      line({ Séance: 'C', Exercice: 'Tractions', Séries: '3', Reps: '8' }),
      line({ Bloc: 'Décharge', Objectif: 'Décharge', Séance: 'Full', Exercice: 'Squat barre', Séries: '2', Reps: '5' }),
    ], library)
    expect(plan.errors).toEqual([])
    expect(plan.blocks).toEqual([
      { name: 'Hypertrophie', goal: 'hypertrophie', weeks: 2, sessions_per_week: 3 },
      { name: 'Décharge', goal: 'decharge', weeks: 1, sessions_per_week: 1 },
    ])
    expect(plan.workouts.map((w) => `${w.block}/${w.week}/${w.position} ${w.name}`)).toEqual([
      '0/1/0 A', '0/1/1 B', '0/2/0 A', '0/2/1 B', '0/2/2 C', '1/1/0 Full',
    ])
  })

  it('top set puis back-off en % sur les lignes sans exercice', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'Force', Exercice: 'Squat barre', 'Type de série': 'Échauffement', Séries: '2', Reps: '5', 'Charge (kg)': '60', 'Repos (s)': '240', Consignes: 'Monter progressivement' }),
      line({ 'Type de série': 'Top set', Séries: '1', Reps: '3', RPE: '8,5', Tempo: '31X0' }),
      line({ Séries: '3', Reps: '5', 'Back-off (%)': '10' }),
    ], library)
    expect(plan.errors).toEqual([])
    const squat = plan.workouts[0].exercises[0]
    expect(squat.set_plan?.map((s) => [s.kind, s.rep_min, s.target_weight_kg, s.target_rpe, s.backoff_pct, s.tempo])).toEqual([
      ['warmup', 5, 60, null, null, null],
      ['warmup', 5, 60, null, null, null],
      ['top', 3, null, 8.5, null, '3-1-X-0'],
      ['backoff', 5, null, null, 10, null],
      ['backoff', 5, null, null, 10, null],
      ['backoff', 5, null, null, 10, null],
    ])
    // Résumé : la première série de travail
    expect(squat).toMatchObject({ target_sets: 6, rep_min: 3, target_rpe: 8.5, tempo: '3-1-X-0', rest_sec: 240, notes: 'Monter progressivement' })
  })

  it('échauffement et montée en gamme en % de la charge de travail', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'A', Exercice: 'Squat barre', '% travail': '50', Séries: '1', Reps: '8' }),
      line({ 'Type de série': 'Montée en gamme', Séries: '2', Reps: '3', '% travail': '80 %', 'Charge (kg)': '100' }),
      line({ Séries: '3', Reps: '5', 'Charge (kg)': '120' }),
    ], library)
    expect(plan.errors).toEqual([])
    const squat = plan.workouts[0].exercises[0]
    expect(squat.set_plan?.map((s) => [s.kind, s.rep_min, s.target_weight_kg, s.work_pct])).toEqual([
      ['warmup', 8, null, 50], ['ramp', 3, null, 80], ['ramp', 3, null, 80],
      ['normal', 5, 120, null], ['normal', 5, 120, null], ['normal', 5, 120, null],
    ])
    expect(squat).toMatchObject({ target_sets: 6, rep_min: 5, target_weight_kg: 120 })
  })

  it('refuse un % de travail mal placé', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '5' }),
      line({ 'Type de série': 'Montée en gamme', Séries: '1', Reps: '3', '% travail': '80' }),
      line({ Exercice: 'Rowing barre', 'Type de série': 'Top set', Séries: '1', Reps: '5', '% travail': '150' }),
      line({ Exercice: 'Leg curl', 'Type de série': 'Top set', Séries: '1', Reps: '5', '% travail': '60' }),
    ], library)
    expect(plan.errors.map((e) => `${e.row} ${e.message}`)).toEqual([
      '3 Un échauffement ou une montée en gamme en % doit venir avant une série de travail du même exercice, dont il prend un pourcentage de la charge.',
      '4 % travail « 150 » invalide : un pourcentage de 5 à 100 (ex. 60).',
      '5 Le % de la charge de travail ne s’applique qu’à une série « Échauffement » ou « Montée en gamme ».',
    ])
  })

  it('supersets par lettre', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'Bras', Exercice: 'Curl haltères incliné', Superset: 'A1', Séries: '3', Reps: '10' }),
      line({ Exercice: 'Extension triceps poulie haute', Superset: 'A2', Séries: '3', Reps: '12' }),
      line({ Exercice: 'Élévations latérales', Superset: 'B', Séries: '3', Reps: '15' }),
      line({ Exercice: 'Rowing barre', Superset: 'oui', Séries: '3', Reps: '10' }),
      line({ Exercice: 'Leg curl', Séries: '3', Reps: '10' }),
    ], library)
    expect(plan.errors).toEqual([])
    expect(plan.workouts[0].exercises.map((e) => e.superset_with_previous)).toEqual([false, true, false, true, false])
  })

  it('crée un exercice inconnu quand son groupe est donné', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'Jambes', Exercice: 'Abduction machine', Séries: '3', Reps: '15', 'Groupe musculaire': 'Abducteurs' }),
      line({ Séance: 'Jambes 2', Exercice: 'abduction machine', Séries: '3', Reps: '15' }),
    ], library)
    expect(plan.errors).toEqual([])
    expect(plan.newExercises).toEqual([{ name: 'Abduction machine', muscle_group: 'abducteurs' }])
    expect(plan.workouts.map((w) => w.exercises[0])).toMatchObject([
      { exercise_id: null, newExercise: 'Abduction machine' }, { exercise_id: null, newExercise: 'Abduction machine' },
    ])
  })

  it('cardio : temps, distance, calories et watts par intervalle', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'Cardio', Exercice: 'SkiErg', Séries: '8', 'Distance (m)': '500', Temps: '1:45', 'Repos (s)': '90' }),
      line({ Exercice: 'Vélo', Spécialité: 'Cardio', 'Type de série': 'Échauffement', Temps: '5 min' }),
      line({ Séries: '10', Temps: '30 s', Watts: '300' }),
      line({ Exercice: 'Rameur', Calories: '20' }),
    ], cardioLibrary)
    expect(plan.errors).toEqual([])
    const [ski, velo, rameur] = plan.workouts[0].exercises
    expect(ski).toMatchObject({ specialty: 'cardio', target_sets: 8, rest_sec: 90 })
    expect(ski.set_plan?.[0]).toMatchObject({ distance_m: 500, duration_sec: 105, calories: null, watts: null, target_rpe: null })
    expect(setsSummary(ski)).toBe('8 × 500 m en 1:45')
    expect(setsSummary(velo)).toBe('1 × 5 min (échauffement) · 10 × 30 s à 300 W')
    expect(rameur).toMatchObject({ specialty: 'cardio', target_sets: 1 })
    expect(setsSummary(rameur)).toBe('1 × 20 cal')
  })

  it('cardio : erreurs', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '5', Temps: '1:00' }),
      line({ Exercice: 'SkiErg', Séries: '3' }),
      line({ Exercice: 'SkiErg', Watts: '250' }),
      line({ Exercice: 'SkiErg', Temps: 'vite' }),
      line({ Exercice: 'SkiErg', 'Type de série': 'Top set', Temps: '1:00' }),
    ], cardioLibrary)
    expect(plan.errors.map((e) => `${e.row} ${e.message}`)).toEqual([
      '2 Temps, Distance, Calories et Watts sont réservés aux exercices Cardio (colonne Spécialité).',
      '3 Cardio : indique au moins un objectif (temps, distance, calories ou watts) (colonnes Temps, Distance (m), Calories, Watts).',
      expect.stringMatching(/^4 Cardio : des watts se tiennent/),
      expect.stringMatching(/^5 Cardio : temps invalide/),
      '6 Type de série « Top set » : en cardio, seulement Série ou Échauffement.',
    ])
  })

  it('cardio : reps en minutes, sans charge ni RPE', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'Cardio', Exercice: 'Rameur', Séries: '1', Reps: '20', RPE: '7', Spécialité: 'cardio' }),
    ], library)
    expect(plan.errors).toEqual([])
    expect(plan.workouts[0].exercises[0]).toMatchObject({ specialty: 'cardio', rep_min: 20, target_rpe: null })
  })

  it('erreurs ligne par ligne', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Exercice: 'Squat barre', Séries: '3', Reps: '8' }),
      line({ Séance: 'A', Exercice: 'Squatt barre', Séries: '3', Reps: '8' }),
      line({ Exercice: 'Rowing barre', Séries: '30', Reps: '10/08/2026', RPE: '11', Tempo: '3-1', 'Repos (s)': 'long' }),
      line({ Exercice: 'Leg curl', Séries: '3', Reps: '10', 'Type de série': 'Série', 'Back-off (%)': '10' }),
      line({ Exercice: 'Tractions', 'Type de série': 'Back-off', Séries: '2', Reps: '8', 'Back-off (%)': '10' }),
      line({ Semaine: '2', Séance: 'B', Exercice: 'Tractions', Séries: '3', Reps: '8' }),
    ], library)
    const messages = plan.errors.map((e) => `${e.row} ${e.message}`)
    expect(messages[0]).toMatch(/^2 Séance manquante/)
    expect(messages[1]).toMatch(/^3 Exercice « Squatt barre » absent .* « Squat barre »/)
    expect(messages.filter((m) => m.startsWith('4 '))).toHaveLength(5)
    expect(messages.find((m) => m.startsWith('4 Répétitions'))).toMatch(/date/)
    expect(messages.some((m) => m.startsWith('5 Le back-off en %'))).toBe(true)
    expect(messages.some((m) => m.startsWith('6 Un back-off en % doit venir après'))).toBe(true)
    expect(messages.some((m) => m.startsWith('7 Une semaine est indiquée sans bloc'))).toBe(true)
  })

  it('sans en-tête', () => {
    expect(parseProgramSheet([['Exercices', 'Groupes musculaires']], library).errors[0].message).toMatch(/En-tête introuvable/)
  })
})

describe('modèle Excel livré (séances fixes et bloc Force)', () => {
  const sheets = readXlsx(readFileSync(resolve(process.cwd(), 'public/modele-programme-praug.xlsx')))

  it('a les onglets et les colonnes attendus', () => {
    expect(sheets.map((s) => s.name)).toEqual(['Séances fixes', 'Bloc Force', 'Aide', 'Listes'])
    expect(sheets[0].rows[0]).toEqual([...FIXED_COLUMNS])
    expect(sheets[1].rows[0]).toEqual([...FORCE_COLUMNS])
  })

  it('son exemple s’importe sans erreur', () => {
    const exercises = sheets[3].rows.slice(1).map((r, i) => ({ id: `id${i}`, name: r[0] })).filter((e) => e.name)
    const plan = parseWorkbook(sheets, exercises)
    expect(plan.errors).toEqual([])
    expect(plan.workouts.map((w) => [w.name, w.block, w.exercises.length])).toEqual([['Haut', null, 7], ['Bas', null, 6]])
    expect(plan.blocks).toEqual([])
    expect(plan.forcePlans).toEqual([])
    expect(plan.forceBlocks.map((b) => [b.name, b.exercise, b.loops, b.rest_sec, b.steps.length])).toEqual([
      ['Squat 4 séances', 'Squat barre', true, 240, 4],
      ['Développé couché RPE', 'Développé couché barre', false, 180, 3],
    ])
    const [haut, bas] = plan.workouts
    // Bodybuilding : RPE 10 par défaut, détail série par série
    expect(haut.exercises[1].set_plan?.map((s) => [s.kind, s.rep_min, s.target_weight_kg, s.target_rpe, s.work_pct])).toEqual([
      ['warmup', 12, 40, null, null], ['ramp', 6, null, null, 80], ['normal', 8, null, 10, null], ['normal', 8, null, 10, null], ['normal', 8, null, 10, null],
    ])
    expect(plan.forceBlocks[1].steps[0].set_plan.slice(0, 2)).toMatchObject([{ kind: 'warmup', rep_min: 8, work_pct: 50 }, { kind: 'ramp', rep_min: 3, work_pct: 80 }])
    expect(bas.exercises[2].set_plan?.map((s) => s.target_rpe)).toEqual([9, 10, 10])
    // Exercices Force : ils suivent leur bloc, réglage de base = séance 1 du bloc
    expect(haut.exercises[0]).toMatchObject({ specialty: 'force', forceBlock: 1, rest_sec: 180 })
    expect(bas.exercises[0]).toMatchObject({ specialty: 'force', forceBlock: 0, rest_sec: 240 })
    expect(bas.exercises[0].set_plan?.map((s) => s.kind)).toEqual(['warmup', 'warmup', 'top', 'backoff', 'backoff', 'backoff'])
    const squat = plan.forceBlocks[0]
    expect(squat.steps[1].set_plan[2]).toMatchObject({ kind: 'top', rep_min: 3, pct_1rm: 87.5 })
    expect(squat.steps[1].set_plan[0]).toMatchObject({ kind: 'warmup', pct_1rm: 60 })
    expect(squat.steps.map((st) => st.test_1rm)).toEqual([false, false, false, true])
    expect(squat.steps[3]).toMatchObject({ notes: 'Valide ta meilleure barre réussie en fin de séance' })
    expect(squat.steps[3].set_plan.map((st) => st.pct_1rm)).toEqual([70, 85, 92.5, 100])
    expect(plan.forceBlocks[1].steps[2].set_plan[2]).toMatchObject({ kind: 'top', rep_min: 3, target_rpe: 9 })
    // Cardio : objectifs en distance, temps et watts
    expect(setsSummary(haut.exercises[6])).toBe('6 × 250 m')
    expect(setsSummary(bas.exercises[4])).toBe('10 × 30 s à 300 W')
    expect(bas.exercises[5]).toMatchObject({ specialty: 'cardio', rest_sec: 0, set_plan: [{ duration_sec: 600 }] })
  })
})

describe('séances fixes et bloc Force', () => {
  const FIXED = [...FIXED_COLUMNS]
  const FORCE = [...FORCE_COLUMNS]
  // Ancien onglet Bloc Force : par séance fixe et exercice
  const LEGACY = ['Bloc', 'Objectif', 'N° séance', 'Séance', 'Exercice', 'Type de série', 'Séries', 'Reps', 'Charge (kg)', '% 1RM', 'RPE', 'Back-off (%)', 'Tempo', 'Consignes'] as const
  const fixed = (v: Partial<Record<(typeof FIXED_COLUMNS)[number], string>>) => FIXED.map((h) => v[h] ?? '')
  const force = (v: Partial<Record<(typeof FORCE_COLUMNS)[number], string>>) => FORCE.map((h) => v[h] ?? '')
  const legacy = (v: Partial<Record<(typeof LEGACY)[number], string>>) => LEGACY.map((h) => v[h] ?? '')

  it('blocs Force réutilisables : exercice, boucle, test 1RM, reliés aux séances fixes', () => {
    const plan = parseWorkbook([
      { name: 'Séances fixes', rows: [
        FIXED,
        fixed({ Séance: 'A', Exercice: 'Squat barre', 'Bloc Force': 'Squat 3' }),
        fixed({ Exercice: 'Rowing barre', Séries: '3', Reps: '8' }),
        fixed({ Séance: 'B', Exercice: 'Squat barre', 'Bloc Force': 'squat 3', Séries: '5', Reps: '5' }),
      ] },
      { name: 'Bloc Force', rows: [
        FORCE,
        force({ Bloc: 'Squat 3', Exercice: 'Squat barre', Boucle: 'Oui', 'Repos (s)': '4 min', 'N° séance': '1', 'Type de série': 'Top set', Séries: '1', Reps: '3', '% 1RM': '85', Consignes: 'Technique' }),
        force({ Séries: '3', Reps: '5', 'Back-off (%)': '10' }),
        force({ 'N° séance': '2', Séries: '3', Reps: '3', '% 1RM': '90' }),
        force({ 'N° séance': '3', 'Test 1RM': 'Oui', 'Type de série': 'Échauffement', Séries: '1', Reps: '1', '% 1RM': '90' }),
        force({ 'Type de série': 'Top set', Séries: '1', Reps: '1', '% 1RM': '100' }),
        force({ Bloc: 'Banc', Exercice: 'Développé couché barre', 'N° séance': '1', Séries: '3', Reps: '5', RPE: '8' }),
      ] },
    ], library)
    expect(plan.errors).toEqual([])
    expect(plan.forcePlans).toEqual([])
    expect(plan.forceBlocks.map((b) => [b.name, b.exercise, b.loops, b.rest_sec, b.steps.length, b.steps.map((s) => s.test_1rm).join()])).toEqual([
      ['Squat 3', 'Squat barre', true, 240, 3, 'false,false,true'],
      ['Banc', 'Développé couché barre', false, 180, 1, 'false'],
    ])
    expect(plan.forceBlocks[0].steps[0]).toMatchObject({ notes: 'Technique' })
    expect(plan.forceBlocks[0].steps[0].set_plan.map((s) => s.kind)).toEqual(['top', 'backoff', 'backoff', 'backoff'])
    const [a, b] = plan.workouts
    // Les deux séances suivent le même bloc ; réglage de base = séance 1, repos du bloc
    expect(a.exercises[0]).toMatchObject({ specialty: 'force', forceBlock: 0, rest_sec: 240, set_plan: plan.forceBlocks[0].steps[0].set_plan })
    expect(a.exercises[0].noSets).toBeUndefined()
    expect(b.exercises[0]).toMatchObject({ specialty: 'force', forceBlock: 0 })
    expect(a.exercises[1].forceBlock).toBeUndefined()
  })

  it('blocs Force : erreurs situées par onglet', () => {
    const plan = parseWorkbook([
      { name: 'Séances fixes', rows: [
        FIXED,
        fixed({ Séance: 'A', Exercice: 'Squat barre', 'Bloc Force': 'Inconnu' }),
        fixed({ Exercice: 'Rowing barre', 'Bloc Force': 'Squat' }),
        fixed({ Exercice: 'Rameur', Spécialité: 'Cardio', 'Bloc Force': 'Squat', Séries: '1', Temps: '10 min' }),
      ] },
      { name: 'Bloc Force', rows: [
        FORCE,
        force({ Bloc: 'Squat', Exercice: 'Squat barre', Boucle: 'Peut-être', 'N° séance': '1', Séries: '3', Reps: '5' }),
        force({ Exercice: 'Rowing barre', Séries: '1', Reps: '5' }),
        force({ 'N° séance': '3', Séries: '3', Reps: '3' }),
        force({ Bloc: 'Vide', Exercice: 'Squat barre' }),
        force({ Bloc: 'Sans exercice', 'N° séance': '1', Séries: '3', Reps: '5' }),
      ] },
    ], library)
    const expected: [string, number, RegExp][] = [
      ['Séances fixes', 2, /Bloc Force .+Inconnu.+ absent/],
      ['Séances fixes', 3, /Bloc Force .+Squat.+ absent/],
      ['Séances fixes', 4, /Rameur.+ est un exercice cardio/],
      ['Bloc Force', 2, /Boucle .+Peut-être.+ invalide/],
      ['Bloc Force', 2, /séance n° 2 manquante/],
      ['Bloc Force', 3, /porte déjà sur Squat barre/],
      ['Bloc Force', 5, /Vide.+ : aucune séance/],
      ['Bloc Force', 6, /Sans exercice.+ : indique son exercice/],
    ]
    expect(plan.errors.map((e) => `${e.sheet} ${e.row}`)).toEqual(expected.map(([sheet, row]) => `${sheet} ${row}`))
    plan.errors.forEach((e, i) => expect(e.message).toMatch(expected[i][2]))
  })

  it('ancien onglet Bloc Force : un exercice programmé dans le bloc devient Force ; erreurs situées par onglet', () => {
    const plan = parseWorkbook([
      { name: 'Séances fixes', rows: [
        FIXED,
        fixed({ Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '5' }),
        fixed({ Exercice: 'Rowing barre', Spécialité: 'Force' }),
        fixed({ Exercice: 'Rameur', Spécialité: 'Cardio', Séries: '1', Reps: '10' }),
      ] },
      { name: 'Bloc Force', rows: [
        [...LEGACY],
        legacy({ Bloc: 'F', 'N° séance': '1', Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '3', '% 1RM': '85' }),
        legacy({ Séance: 'B', Exercice: 'Squat barre', Séries: '3', Reps: '3' }),
        legacy({ Séance: 'A', Exercice: 'Tractions', Séries: '3', Reps: '3' }),
        legacy({ Exercice: 'Rameur', Séries: '1', Reps: '3' }),
        legacy({ Exercice: 'Squat barre', Séries: '1', Reps: '3', '% 1RM': '150' }),
      ] },
    ], library)
    expect(plan.workouts[0].exercises[0]).toMatchObject({ specialty: 'force', target_sets: 3, set_plan: null })
    expect(plan.errors.map((e) => `${e.sheet} ${e.row} ${e.message.slice(0, 20)}`)).toEqual([
      'Séances fixes 3 Rowing barre est un ',
      'Bloc Force 3 Séance « B » absente',
      'Bloc Force 4 « Tractions » n’est ',
      'Bloc Force 5 « Rameur » est un ex',
      'Bloc Force 6 % du 1RM « 150 » inv',
    ])
  })

  it('Bloc Force : « N° séance » ou l’ancienne colonne « Semaine », écrits « 2 » ou « Séance 2 »', () => {
    const fixedTab = { name: 'Séances fixes', rows: [FIXED, fixed({ Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '5', Spécialité: 'Force' })] }
    for (const [header, value] of [['N° séance', 'Séance 2'], ['Semaine', 'Semaine 2'], ['N° séance', 'S2']]) {
      const plan = parseWorkbook([fixedTab, { name: 'Bloc Force', rows: [
        ['Bloc', header, 'Séance', 'Exercice', 'Séries', 'Reps', '% 1RM'],
        ['F', '1', 'A', 'Squat barre', '3', '5', '80'],
        ['F', value, 'A', 'Squat barre', '3', '3', '85'],
      ] }], library)
      expect(plan.errors).toEqual([])
      expect(plan.forcePlans.map((f) => f.week)).toEqual([1, 2])
    }
  })

  it('un classeur sans onglet Séances fixes est lu comme l’ancien modèle', () => {
    const plan = parseWorkbook([{ name: 'Programme', rows: [HEADER, line({ Séance: 'A', Exercice: 'Squat barre', Séries: '3', Reps: '5' })] }], library)
    expect(plan.errors).toEqual([])
    expect(plan.workouts[0].exercises[0]).toMatchObject({ specialty: 'bodybuilding', target_rpe: null })
  })
})

describe('résumé des séries', () => {
  it('regroupe les séries identiques', () => {
    const plan = parseProgramSheet([
      HEADER,
      line({ Séance: 'A', Exercice: 'Squat barre', 'Type de série': 'Échauffement', Séries: '2', Reps: '5', 'Charge (kg)': '60' }),
      line({ 'Type de série': 'Top set', Séries: '1', Reps: '3', RPE: '8' }),
      line({ Séries: '3', Reps: '5', 'Back-off (%)': '10' }),
      line({ Exercice: 'Rowing barre', Séries: '4', Reps: '8-10', RPE: '8', Tempo: '3-1-X-0' }),
    ], library)
    const [squat, row] = plan.workouts[0].exercises.map(setsSummary)
    expect(squat.replace(/\u202f/g, ' ')).toBe('2 × 5, 60 kg (échauffement) · 1 × 3 @ RPE 8 (top set) · 3 × 5, −10 % (back-off)')
    expect(row).toBe('4 × 8–10 @ RPE 8, tempo 3-1-X-0')
  })
})
