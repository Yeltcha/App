/**
 * Prise d'un exercice : le sens des mains et l'écartement, tous deux facultatifs.
 * Un tirage vertical en pronation large et le même en supination serrée n'ont pas les mêmes charges :
 * chaque prise a son propre historique (voir historyKey).
 */

/** Sens de la prise */
export type Grip = 'pronation' | 'supination' | 'neutre' | 'mixte'

/** Écartement des mains */
export type GripWidth = 'serree' | 'epaules' | 'large'

export const GRIP_LABELS: Record<Grip, string> = {
  pronation: 'Pronation',
  supination: 'Supination',
  neutre: 'Neutre',
  mixte: 'Mixte',
}

export const GRIP_WIDTH_LABELS: Record<GripWidth, string> = {
  serree: 'Serrée',
  epaules: 'Largeur d’épaules',
  large: 'Large',
}

/** Aide courte pour le choix du sens de la prise */
export const GRIP_HINTS: Record<Grip, string> = {
  pronation: 'paumes vers le bas ou vers l’avant',
  supination: 'paumes vers le haut ou vers soi',
  neutre: 'paumes face à face (prise marteau)',
  mixte: 'une main en pronation, l’autre en supination',
}

export const GRIPS = Object.keys(GRIP_LABELS) as Grip[]
export const GRIP_WIDTHS = Object.keys(GRIP_WIDTH_LABELS) as GripWidth[]

/** Prise choisie (programmation ou séance) ; null = non précisé */
export interface GripChoice {
  grip?: Grip | null
  grip_width?: GripWidth | null
}

export const isGrip = (value: unknown): value is Grip => GRIPS.includes(value as Grip)
export const isGripWidth = (value: unknown): value is GripWidth => GRIP_WIDTHS.includes(value as GripWidth)

/** Prise précisée (sens ou écartement) */
export const hasGrip = (g: GripChoice | null | undefined) => Boolean(g?.grip || g?.grip_width)

/**
 * « Pronation · large », « Supination · serrée », « Prise neutre », « Prise large » ;
 * vide sans prise précisée.
 */
export function gripLabel(g: GripChoice | null | undefined): string {
  const grip = g?.grip ? GRIP_LABELS[g.grip] : ''
  const width = g?.grip_width ? GRIP_WIDTH_LABELS[g.grip_width] : ''
  if (grip && width) return `${grip} · ${width.toLocaleLowerCase('fr')}`
  if (grip) return `Prise ${grip.toLocaleLowerCase('fr')}`
  if (width) return `Prise ${width.toLocaleLowerCase('fr')}`
  return ''
}

/** Partie de la clé d'historique propre à la prise (vide sans prise précisée) */
export const gripKey = (g: GripChoice | null | undefined) =>
  hasGrip(g) ? `${g?.grip ?? ''}/${g?.grip_width ?? ''}` : ''

/** Relit une prise depuis sa clé (paramètre d'adresse des stats) */
export function parseGripKey(key: string | null | undefined): GripChoice {
  const [grip, width] = (key ?? '').split('/')
  return { grip: isGrip(grip) ? grip : null, grip_width: isGripWidth(width) ? width : null }
}

/** Prise d'une ligne, pour la recopier sur une nouvelle série (seulement si précisée) */
export function gripOf(g: GripChoice): GripChoice {
  return {
    ...(g.grip ? { grip: g.grip } : {}),
    ...(g.grip_width ? { grip_width: g.grip_width } : {}),
  }
}
