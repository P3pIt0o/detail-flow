/**
 * Marque et domaines d'envoi (fichier PUR). La prospection de Flow part d'un
 * sous-domaine DÉDIÉ (`FLOW_OUTREACH_DOMAIN`), jamais du domaine des e-mails de
 * réservation : sans lui, aucun e-mail de prospection ne part.
 */

type Env = Record<string, string | undefined>

const HOSTNAME = /^(?=.{4,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/

export function outreachDomain(env: Env = process.env): string | null {
  const domain = (env.FLOW_OUTREACH_DOMAIN ?? "").trim().toLowerCase()
  if (!HOSTNAME.test(domain)) return null
  const booking = (env.EMAIL_FROM ?? "").split("@").pop()?.replace(/>\s*$/, "").trim().toLowerCase()
  return booking === domain ? null : domain
}

export function outreachFromAddress(env: Env = process.env): string | null {
  const domain = outreachDomain(env)
  return domain ? `flow@${domain}` : null
}
