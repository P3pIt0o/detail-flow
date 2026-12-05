/** L137 — règles des adresses de prospection (fichier PUR). */
import { createHash } from "node:crypto"

/** Liste FERMÉE des adresses génériques d'entreprise : jamais d'adresse nominative. */
export const BUSINESS_LOCAL_PARTS = ["contact", "accueil", "info", "bonjour", "commercial", "agence", "atelier", "reservation", "secretariat"]

export const siteHost = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "")
  } catch {
    return null
  }
}

/** Adresse de la liste fermée ET au domaine exact du site du prospect. */
export function isBusinessAddress(email: string, website: string): boolean {
  const [local, domain, ...rest] = email.trim().toLowerCase().split("@")
  const host = siteHost(website)
  return rest.length === 0 && !!host && domain === host && BUSINESS_LOCAL_PARTS.includes(local)
}

export function extractEmails(html: string): string[] {
  const text = html.slice(0, 600_000).replace(/&#0*64;|&#x0*40;|%40/gi, "@")
  const found = text.match(/[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,5}/gi) ?? []
  return [...new Set(found.map((e) => e.toLowerCase()))]
}

/** Empreinte d'une adresse : seule forme enregistrée dans la liste commune de désinscription. */
export function emailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex")
}
