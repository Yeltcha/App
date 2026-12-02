import type { Profile } from '../lib/types'

/** Choix de l'athlète dans l'espace coach. */
export function AthletePicker({ athletes, value, onChange }: { athletes: Profile[]; value: string | undefined; onChange: (id: string) => void }) {
  return (
    <div className="field">
      <label htmlFor="athlete">Athlète</label>
      <select id="athlete" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        {athletes.map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Sans nom'}</option>)}
      </select>
    </div>
  )
}
