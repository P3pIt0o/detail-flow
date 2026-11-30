/**
 * L92 — Domaine personnalisé : règles PURES (aucun accès base, aucun réseau).
 * Importable depuis le middleware (runtime edge), le serveur et les tests.
 */
import { CUSTOM_DOMAIN_TENANTS, marketingOrigin, resolveHost } from "@/lib/tenant-shared"

/** Durée pendant laquelle un domaine reste servi après la perte du droit (décision de la fiche). */
export const CUSTOM_DOMAIN_GRACE_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

/** Valeur de `x-tenant-kind` posée par le middleware sur un domaine personnalisé. */
export const CUSTOM_DOMAIN_KIND = "custom-domain"

/** Cible CNAME donnée par Vercel pour un sous-domaine. */
export const VERCEL_CNAME_TARGET = "cname.vercel-dns.com"

/** Préfixe de l'enregistrement TXT de preuve de propriété propre à DetailFlow. */
export const VERIFICATION_TXT_PREFIX = "_detailflow"

export const CUSTOM_DOMAIN_STATUSES = ["PENDING", "ACTIVE", "DETACHED"] as const
export type CustomDomainStatus = (typeof CUSTOM_DOMAIN_STATUSES)[number]

/** Interrupteur général : coupé par défaut (toute valeur autre que "true"). */
export function customDomainsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CUSTOM_DOMAINS_ENABLED === "true"
}

/** Domaines (et leurs sous-domaines) jamais acceptés. */
function refusedApexes(rootDomain?: string): string[] {
  const list = ["detailflow.fr", "vercel.app", "vercel.run", "vusercontent.net", "vercel-dns.com", "localhost"]
  for (const apex of Object.keys(CUSTOM_DOMAIN_TENANTS)) list.push(apex)
  const root = (rootDomain ?? "").trim().toLowerCase()
  if (root) list.push(root)
  return list
}

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const TLD_RE = /^[a-z]{2,63}$/

/**
 * Suffixes publics à deux niveaux les plus courants (France et clientèle proche).
 * « monentreprise.asso.fr » est un domaine PRINCIPAL, pas un sous-domaine.
 */
const TWO_LEVEL_SUFFIXES = new Set([
  "asso.fr", "com.fr", "tm.fr", "nom.fr", "prd.fr", "presse.fr", "gouv.fr",
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk",
  "com.au", "net.au", "org.au", "co.nz", "co.za", "co.jp", "co.in", "co.il",
  "com.br", "com.mx", "com.ar", "com.tr", "com.es", "com.pt", "com.pl", "com.ro", "com.cn",
  "com.re", "co.ma", "com.tn", "com.dz", "co.ci", "com.sn",
])

/** Nombre de parties du domaine principal : 3 pour « monentreprise.asso.fr », sinon 2. */
function registrableLabelCount(labels: string[]): number {
  return labels.length >= 2 && TWO_LEVEL_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2
}

export type DomainInputResult = { ok: true; domain: string } | { ok: false; error: string }

/**
 * Nettoie et valide la saisie du pro. Accepte « https://Reservation.MonEntreprise.fr/ »
 * et renvoie « reservation.monentreprise.fr ». Sous-domaine uniquement (au moins une partie
 * devant le domaine principal, suffixes à deux niveaux comme « asso.fr » pris en compte).
 */
export function normalizeDomainInput(raw: unknown, rootDomain?: string): DomainInputResult {
  if (typeof raw !== "string") return { ok: false, error: "Indiquez une adresse." }
  let v = raw.trim().toLowerCase()
  if (!v) return { ok: false, error: "Indiquez une adresse." }
  if (v.length > 300) return { ok: false, error: "Cette adresse est trop longue." }
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
  v = v.split(/[/?#]/)[0] ?? ""
  v = v.replace(/\.$/, "")
  if (v.includes("@")) return { ok: false, error: "Indiquez une adresse de site, pas un e-mail." }
  if (v.includes(":") || v.includes("[")) return { ok: false, error: "Indiquez une adresse sans numéro de port." }
  if (/[^\x00-\x7f]/.test(v)) {
    return { ok: false, error: "Les accents ne sont pas acceptés : utilisez l'adresse sans accent." }
  }
  if (v.length > 253) return { ok: false, error: "Cette adresse est trop longue." }
  const labels = v.split(".")
  if (labels.some((l) => !LABEL_RE.test(l))) return { ok: false, error: "Cette adresse n'est pas valide." }
  if (labels.every((l) => /^\d+$/.test(l))) return { ok: false, error: "Une adresse IP n'est pas acceptée." }
  if (!TLD_RE.test(labels[labels.length - 1])) return { ok: false, error: "Cette adresse n'est pas valide." }
  for (const apex of refusedApexes(rootDomain)) {
    if (v === apex || v.endsWith(`.${apex}`)) {
      return { ok: false, error: "Cette adresse ne peut pas être utilisée." }
    }
  }
  if (labels.length <= registrableLabelCount(labels)) {
    return {
      ok: false,
      error: "Indiquez un sous-domaine, par exemple reservation.monentreprise.fr : votre site et vos e-mails actuels ne changent pas.",
    }
  }
  return { ok: true, domain: v }
}

/** Nom relatif à saisir chez le vendeur du domaine (« reservation » pour reservation.monentreprise.fr). */
export function relativeRecordName(domain: string): string {
  const labels = domain.split(".")
  return labels.slice(0, -registrableLabelCount(labels)).join(".")
}

export type DnsRecord = { type: "CNAME" | "TXT"; name: string; fullName: string; value: string }

/** Les deux enregistrements à créer : le CNAME vers Vercel et le TXT de preuve. */
export function dnsRecordsFor(domain: string, token: string): DnsRecord[] {
  const rel = relativeRecordName(domain)
  return [
    { type: "CNAME", name: rel, fullName: domain, value: VERCEL_CNAME_TARGET },
    {
      type: "TXT",
      name: `${VERIFICATION_TXT_PREFIX}.${rel}`,
      fullName: `${VERIFICATION_TXT_PREFIX}.${domain}`,
      value: token,
    },
  ]
}

/** Fin du délai de grâce à partir de la date de perte du droit. */
export function graceEndsAt(lostAt: Date): Date {
  return new Date(lostAt.getTime() + CUSTOM_DOMAIN_GRACE_DAYS * DAY_MS)
}

/** Vrai tant que le domaine peut encore être servi (droit présent, ou perdu depuis moins de 30 jours). */
export function isWithinGrace(lostAt: Date | null | undefined, now: Date): boolean {
  if (!lostAt) return true
  return now.getTime() < graceEndsAt(lostAt).getTime()
}

/** Hôte nettoyé (minuscules, sans port ni point final). */
export function cleanHost(host: string | null | undefined): string {
  return (host ?? "").split(":")[0].trim().toLowerCase().replace(/\.$/, "")
}

/**
 * Hôte candidat « domaine personnalisé » : ni DetailFlow (racine, www, sous-domaines),
 * ni Preview/local, ni un domaine de la table fermée (Cleanyzer, Spirit). Sans domaine
 * racine configuré, aucun hôte n'est candidat (comportement historique conservé).
 * Fonction PURE : la vérification réelle se fait côté serveur dans la table des domaines.
 */
export function customDomainHost(host: string | null | undefined, rootDomain: string | undefined): string | null {
  const h = cleanHost(host)
  const root = (rootDomain ?? "").trim().toLowerCase()
  if (!h || !root) return null
  if (h === root || h === `www.${root}` || h.endsWith(`.${root}`)) return null
  if (resolveHost(h, root, null).kind !== "root") return null
  const valid = normalizeDomainInput(h, root)
  return valid.ok && valid.domain === h ? h : null
}

/** Chemins jamais servis sur le domaine d'un pro (décision 8). */
const REDIRECTED_PREFIXES = ["/admin", "/super-admin", "/demarrer", "/marketing", "/book", "/p"]

/**
 * Redirection vers detailflow.fr pour les chemins réservés, sinon null.
 * `?tenant=` est retiré (jamais pris en compte sur un domaine personnalisé).
 */
export function customDomainRedirect(
  pathname: string,
  searchParams: URLSearchParams,
  rootDomain: string | undefined,
): string | null {
  const prefix = REDIRECTED_PREFIXES.find((p) => pathname === p || pathname.startsWith(`${p}/`))
  if (!prefix) return null
  const rest = prefix === "/marketing" ? pathname.slice("/marketing".length) || "/" : pathname
  const target = new URL(`${marketingOrigin(rootDomain)}${rest}`)
  const params = new URLSearchParams(searchParams)
  params.delete("tenant")
  target.search = params.toString()
  return target.toString()
}
