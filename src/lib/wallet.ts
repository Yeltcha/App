/** Teintes des cartes d'une pile, tour à tour dans le nuancier ; le soleil est réservé à la carte mise en avant */
export const WALLET_SKINS = ['vert', 'charbon', 'creme', 'foret'] as const
export type WalletSkin = typeof WALLET_SKINS[number] | 'soleil'
