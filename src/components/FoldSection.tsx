import type { ReactNode } from 'react'
import { Icon } from './Icon'

interface FoldSectionProps {
  id: string
  title: string
  /** Résumé d'une ligne, affiché sous le titre (utile surtout quand la section est repliée) */
  summary?: ReactNode
  open: boolean
  onToggle: (open: boolean) => void
  children: ReactNode
  /** Niveau du titre (2 par défaut ; 3 pour une section rangée sous un titre de niveau 2) */
  level?: 2 | 3
}

/**
 * Carte de verre dépliable (motif « accordéon ») : le titre est un bouton qui ouvre ou
 * ferme le contenu ; le résumé reste visible pour lire la page d'un coup d'œil.
 */
export function FoldSection({ id, title, summary, open, onToggle, children, level = 2 }: FoldSectionProps) {
  const bodyId = `${id}-contenu`
  const Heading = level === 3 ? 'h3' : 'h2'
  return (
    <section className={`card fold-section${open ? ' open' : ''}`} aria-labelledby={`${id}-titre`}>
      <Heading className="fold-section-head">
        <button type="button" id={`${id}-titre`} aria-expanded={open} aria-controls={bodyId} onClick={() => onToggle(!open)}>
          <span className="fold-section-text">
            <span className="fold-section-title">{title}</span>
            {summary && <span className="fold-section-summary">{summary}</span>}
          </span>
          <span className="fold-section-chevron" aria-hidden="true"><Icon name="chevron" /></span>
        </button>
      </Heading>
      <div id={bodyId} className="fold-section-body stack" hidden={!open}>
        {open && children}
      </div>
    </section>
  )
}

/** Lien « Tout déplier / Tout replier » au-dessus des sections. */
export function FoldAllButton({ allOpen, onClick }: { allOpen: boolean; onClick: (open: boolean) => void }) {
  return (
    <div className="fold-all fold-all-sections">
      <button type="button" className="link" onClick={() => onClick(!allOpen)}>{allOpen ? 'Tout replier' : 'Tout déplier'}</button>
    </div>
  )
}
