import { useId, type ReactNode } from 'react'
import type { WalletSkin } from '../lib/wallet'

/** Pile de cartes : on ne voit que le haut de chaque carte, comme dans un portefeuille. */
export function Wallet({ label, tall = false, children }: { label: string; tall?: boolean; children: ReactNode }) {
  return <ul className={tall ? 'wallet tall' : 'wallet'} aria-label={label}>{children}</ul>
}

interface WalletCardProps {
  /** Pastille ronde à gauche du titre (numéro, initiales…) */
  marker: string
  title: string
  /** Ligne sous le titre, toujours visible dans la pile */
  subtitle?: ReactNode
  /** Étiquette à droite du titre (« Conseillée ») */
  badge?: string
  skin: WalletSkin
  open: boolean
  onToggle: () => void
  /** Ce que montre la carte une fois sortie de la pile */
  children: ReactNode
}

/** Une carte de la pile : un appui sur son haut la sort de la pile et montre son contenu. */
export function WalletCard({ marker, title, subtitle, badge, skin, open, onToggle, children }: WalletCardProps) {
  const bodyId = useId()
  return (
    <li className={`wallet-card skin-${skin}${open ? ' open' : ''}`}>
      <button type="button" className="wallet-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="wallet-marker" aria-hidden="true">{marker}</span>
        <span className="wallet-title">
          <span className="wallet-name">{title}</span>
          {subtitle && <span className="wallet-subtitle">{subtitle}</span>}
        </span>
        {badge && <span className="wallet-badge">{badge}</span>}
      </button>
      <div className="wallet-body" id={bodyId} hidden={!open}>{children}</div>
    </li>
  )
}
