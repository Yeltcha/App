const PATHS = {
  home: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  dumbbell: 'M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12',
  history: 'M12 7v5l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  building: 'M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M2 21h20M8 8h3M8 12h3M8 16h3',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  chevron: 'M6 9l6 6 6-6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20.5 20.5 16 16',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7M22 21a7 7 0 0 0-4-6.3',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

/** Bouton pour replier ou déplier un bloc. */
export function CollapseButton({ label, collapsed, controls, onToggle }: {
  label: string; collapsed: boolean; controls: string; onToggle: () => void
}) {
  return (
    <button type="button" className="icon-button collapse-button" aria-expanded={!collapsed} aria-controls={controls}
      aria-label={`${collapsed ? 'Déplier' : 'Replier'} ${label}`} onClick={onToggle}>
      <Icon name="chevron" />
    </button>
  )
}

/** Bouton Supprimer : rond en dégradé rouge-orange avec une croix blanche ; le libellé est lu et s'affiche au survol. */
export function DeleteButton({ label, onClick, disabled, small }: {
  label: string; onClick: () => void; disabled?: boolean; small?: boolean
}) {
  return (
    <button type="button" className={small ? 'delete-button small' : 'delete-button'} aria-label={label} title={label}
      disabled={disabled} onClick={onClick}>
      <Icon name="close" />
    </button>
  )
}
