/** Marque Praug et barre chargée, communes aux pages de connexion. */
export function AuthBrand() {
  return (
    <div className="row between">
      <span className="brand auth-brand">Praug</span>
      <span className="auth-plates" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span>
    </div>
  )
}
