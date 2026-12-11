import { createHash, timingSafeEqual } from "node:crypto"

const sha = (s: string) => createHash("sha256").update(s).digest()

/** Comparaison en temps constant ; false si la variable est absente/vide ou le jeton vide. */
export function verifyAcquisitionToken(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!expected || !provided) return false
  return timingSafeEqual(sha(provided), sha(expected))
}

/** Extrait un jeton `Authorization: Bearer …` (jamais depuis l'URL : éviter les logs). */
export function bearerFrom(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(\S+)$/i)
  return m ? m[1] : null
}
