import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

/**
 * L90 — Liens signés des campagnes (désinscription « u », clic « c »). Fichier PUR
 * côté serveur (le secret est passé en argument) ; séparé de core.ts pour que
 * l'interface puisse réutiliser les règles sans embarquer node:crypto.
 */

export type TokenPurpose = "u" | "c"

/** Référence aléatoire du destinataire (aucune donnée personnelle dans les liens). */
export function newRecipientRef(): string {
  return randomBytes(12).toString("base64url")
}

export function isValidRef(ref: unknown): ref is string {
  return typeof ref === "string" && /^[A-Za-z0-9_-]{16}$/.test(ref)
}

function tokenPayload(purpose: TokenPurpose, companyId: number, ref: string): string {
  return `campaign:${purpose}:${companyId}:${ref}`
}

/** Jeton HMAC lié à l'usage (désinscription / clic), au tenant et au destinataire. */
export function makeCampaignToken(purpose: TokenPurpose, companyId: number, ref: string, secret: string): string {
  return createHmac("sha256", secret).update(tokenPayload(purpose, companyId, ref)).digest("base64url").slice(0, 32)
}

export function verifyCampaignToken(
  purpose: TokenPurpose,
  companyId: number,
  ref: string,
  token: unknown,
  secret: string,
): boolean {
  if (typeof token !== "string" || !token || !secret) return false
  const a = Buffer.from(makeCampaignToken(purpose, companyId, ref, secret))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function campaignLinkUrl(base: string, purpose: TokenPurpose, companyId: number, ref: string, secret: string): string {
  const path = purpose === "u" ? "desinscription" : "lien"
  const params = new URLSearchParams({ r: ref, t: makeCampaignToken(purpose, companyId, ref, secret) })
  return `${base}/api/campaigns/${path}?${params.toString()}`
}
