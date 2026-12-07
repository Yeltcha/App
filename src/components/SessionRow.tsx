import { Link } from 'react-router'
import type { SessionSummary } from '../lib/types'
import { formatDuration, formatLongDate, formatMinutes, formatNumericDate, localDateOf } from '../lib/dates'
import { formatKg } from '../lib/numbers'
import { Icon } from './Icon'

interface Props {
  summary: SessionSummary
  gymName?: string
  detailed?: boolean
}

/** Une séance terminée, en ligne : nom et date à gauche, durée et séries à droite. */
export function SessionRow({ summary: s, gymName, detailed = false }: Props) {
  const showExtra = detailed && (Number(s.volume_kg) > 0 || s.rpe || gymName)
  return (
    <Link to={`/historique/${s.session_id}`} className="session-row">
      <span className="name">{s.name}</span>
      <span className="facts">
        <span className="fact">
          <b>{formatDuration(Date.parse(s.started_at), Date.parse(s.ended_at))}</b>
          <span>durée</span>
        </span>
        <span className="fact">
          <b>{s.sets_done}</b>
          <span>séries</span>
        </span>
      </span>
      <span className="date">{formatLongDate(localDateOf(s.started_at))}</span>
      {showExtra && (
        <span className="extra">
          {Number(s.volume_kg) > 0 && <span>{formatKg(Number(s.volume_kg))} soulevés</span>}
          {s.rpe && <span>RPE {s.rpe}</span>}
          {gymName && <span>{gymName}</span>}
        </span>
      )}
    </Link>
  )
}

interface FoldCardProps {
  summary: SessionSummary
  gymName?: string
  kinds?: string[]
  open: boolean
  onToggle: () => void
}

/**
 * Séance de l'historique en carte dépliable : nom, date, durée et séries toujours visibles ;
 * types, volume, RPE, salle et lien vers le détail au dépliage.
 */
export function SessionFoldCard({ summary: s, gymName, kinds = [], open, onToggle }: FoldCardProps) {
  const bodyId = `seance-${s.session_id}`
  return (
    <article className={`session-row session-fold${open ? ' open' : ''}`}>
      <button type="button" className="session-fold-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="name">{s.name}</span>
        <span className="facts">
          <span className="session-fold-figures">
            <span className="session-fold-sets"><b>{s.sets_done}</b> série{s.sets_done > 1 ? 's' : ''}</span>
            <span className="session-fold-minutes">{formatMinutes(Date.parse(s.started_at), Date.parse(s.ended_at))}</span>
          </span>
          <span className="session-fold-chevron" aria-hidden="true"><Icon name="chevron" /></span>
        </span>
        <time className="date" dateTime={localDateOf(s.started_at)}>{formatNumericDate(localDateOf(s.started_at))}</time>
      </button>
      <div id={bodyId} className="session-fold-body" hidden={!open}>
        {kinds.length > 0 && (
          <span className="session-kinds">
            {kinds.map((k) => <span key={k} className="kind-tag">{k}</span>)}
          </span>
        )}
        <span className="extra">
          {Number(s.volume_kg) > 0 && <span>{formatKg(Number(s.volume_kg))} soulevés</span>}
          {s.rpe && <span>RPE {s.rpe}</span>}
          {gymName && <span>{gymName}</span>}
        </span>
        <Link to={`/historique/${s.session_id}`} className="button session-fold-link"
          aria-label={`Voir la séance ${s.name} du ${formatLongDate(localDateOf(s.started_at))}`}>Voir la séance</Link>
      </div>
    </article>
  )
}
