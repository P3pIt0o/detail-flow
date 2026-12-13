import "server-only"

import { checkRateLimit } from "@vercel/firewall"

/**
 * L178 — anti-abus de la demande de lien de connexion (action publique qui envoie un e-mail).
 * Règle Vercel Firewall à créer à la main, identifiant EXACT `FORMATION_LINK_RATE_LIMIT_ID` (seuil choisi
 * à la création). Deux clés : IP et e-mail. Fermée en cas de panne en production réelle.
 */
export const FORMATION_LINK_RATE_LIMIT_ID = "formation-link"

type Check = (id: string, opts: { headers: Headers; rateLimitKey?: string }) => Promise<{ rateLimited: boolean; error?: string }>

export async function isFormationLinkRateLimited(
  headers: Headers,
  email: string,
  deps: { check?: Check; env?: { NODE_ENV?: string; VERCEL_ENV?: string } } = {},
): Promise<boolean> {
  const check = deps.check ?? (checkRateLimit as unknown as Check)
  const env = deps.env ?? process.env
  const closed = env.NODE_ENV === "production" && env.VERCEL_ENV === "production"
  const ip = headers.get("x-real-ip")?.trim() || "inconnue"
  for (const rateLimitKey of [`ip|${ip}`, `email|${email}`]) {
    try {
      const { rateLimited, error } = await check(FORMATION_LINK_RATE_LIMIT_ID, { headers, rateLimitKey })
      // Règle absente ou mal nommée : la page dit « envoyé », seule cette ligne le signale.
      if (error && error !== "blocked") console.error(`[formation-link] limite de débit indisponible : ${error}`)
      if (rateLimited === true || error === "blocked" || (error && closed)) return true
    } catch (e) {
      console.error("[formation-link] limite de débit en échec", e)
      if (closed) return true
    }
  }
  return false
}
