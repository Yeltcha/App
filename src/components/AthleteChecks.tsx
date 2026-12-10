import type { Profile } from '../lib/types'

interface AthleteChecksProps {
  athletes: Profile[]
  /** Nom des cases dans le formulaire (une valeur par athlète coché) */
  name: string
  legend: string
  defaultChecked?: string[]
}

/** Choix des athlètes d'un programme : une case par athlète, aucune = modèle. */
export function AthleteChecks({ athletes, name, legend, defaultChecked = [] }: AthleteChecksProps) {
  return (
    <fieldset className="stack-sm athlete-checks">
      <legend>{legend}</legend>
      {athletes.length === 0 && <p className="hint">Aucun athlète pour l’instant.</p>}
      {athletes.map((p) => (
        <label key={p.id} className="check-row">
          <input type="checkbox" name={name} value={p.id} defaultChecked={defaultChecked.includes(p.id)} />
          {p.full_name || 'Sans nom'}
        </label>
      ))}
      <span className="hint">Sans athlète coché, le programme reste un modèle.</span>
    </fieldset>
  )
}

/** Athlète dont on affiche les charges et la progression, quand le programme en a plusieurs. */
export function FollowedAthlete({ athletes, value, onChange }: { athletes: { id: string; name: string }[]; value: string | null; onChange: (id: string) => void }) {
  if (athletes.length < 2) return null
  return (
    <div className="field followed-athlete">
      <label htmlFor="followed-athlete">Charges et suivi de</label>
      <select id="followed-athlete" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        {athletes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
  )
}
