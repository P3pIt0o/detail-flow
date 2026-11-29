/**
 * L127 — chemins des photos envoyées pour une publication (Blob privé).
 * Fichier PUR : importable côté navigateur (préfixe d'envoi) et serveur (contrôle).
 */

export const MEDIA_ROOT = "flow-social/"

const MEDIA_RX = /^flow-social\/company-(\d+)-[A-Za-z0-9._-]{1,200}$/

/** Préfixe imposé aux photos d'une entreprise. */
export function mediaPrefix(companyId: number): string {
  return `${MEDIA_ROOT}company-${companyId}-`
}

/** Entreprise propriétaire d'un chemin bien formé, sinon null. */
export function mediaCompanyId(pathname: string): number | null {
  if (typeof pathname !== "string" || pathname.includes("..")) return null
  const m = MEDIA_RX.exec(pathname)
  return m ? Number(m[1]) : null
}

/** Le chemin appartient-il à CETTE entreprise ? */
export function isCompanyMediaPath(companyId: number, pathname: string): boolean {
  return mediaCompanyId(pathname) === companyId && pathname.startsWith(mediaPrefix(companyId))
}
