import type { ExercisePreview } from '../lib/program'

/** Aperçu d'une séance : ses exercices dans l'ordre, chacun avec ses séries en bref (« 4 × 6–8 »). */
export function WorkoutPreview({ items, label, limit }: { items: ExercisePreview[]; label: string; limit?: number }) {
  if (items.length === 0) return <p className="workout-preview-empty">Aucun exercice pour l’instant</p>
  const shown = limit && items.length > limit ? items.slice(0, limit - 1) : items
  const rest = items.length - shown.length
  return (
    <ol className="workout-preview" aria-label={label}>
      {shown.map((item, i) => (
        <li key={i} className={item.superset ? 'superset' : undefined}>
          <span className="workout-preview-name">
            {item.superset && <span className="workout-preview-link" title="Enchaîné en superset avec l’exercice précédent">+ </span>}
            {item.name}
          </span>
          {item.sets && <span className="workout-preview-sets">{item.sets}</span>}
        </li>
      ))}
      {rest > 0 && <li className="workout-preview-more">et {rest} autre{rest > 1 ? 's' : ''} exercice{rest > 1 ? 's' : ''}</li>}
    </ol>
  )
}
