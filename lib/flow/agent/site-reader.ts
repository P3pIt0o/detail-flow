import "server-only"

/**
 * L137 — lecture de la page contact du site d'un prospect. L'adresse du site vient
 * d'une source externe : https seulement, aucune adresse IP écrite, toutes les
 * adresses résolues doivent être publiques et la connexion est FIXÉE sur
 * l'adresse vérifiée (pas de seconde résolution), redirections revérifiées.
 */
import { lookup } from "node:dns/promises"
import { request as httpsRequest } from "node:https"
import { BlockList, isIP } from "node:net"
import { extractEmails, isBusinessAddress, siteHost } from "./outreach-rules"

const blocked = new BlockList()
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4")
// IPv6 : seul l'unicast global (2000::/3) est admis, sans les plages de tunnel et de documentation.
const globalV6 = new BlockList()
globalV6.addSubnet("2000::", 3, "ipv6")
const tunnelsV6 = new BlockList()
tunnelsV6.addSubnet("2001::", 23, "ipv6")
tunnelsV6.addSubnet("2001:db8::", 32, "ipv6")
tunnelsV6.addSubnet("2002::", 16, "ipv6")

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip)
  if (family === 4) return !blocked.check(ip, "ipv4")
  if (family === 6) return globalV6.check(ip, "ipv6") && !tunnelsV6.check(ip, "ipv6")
  return false
}

export type PageResponse = { status: number; location: string | null; body: string }
export type SiteDeps = {
  resolve: (host: string) => Promise<string[]>
  request: (url: URL, address: string) => Promise<PageResponse>
}
export type RequestOptions = { accept: string; maxBytes: number }
export type RawResponse = { status: number; location: string | null; body: Buffer; truncated: boolean }
/** Même lecture protégée, en octets (L171 : photos de la boutique). */
export type NetDeps = {
  resolve: SiteDeps["resolve"]
  request: (url: URL, address: string, options: RequestOptions) => Promise<RawResponse>
}

const MAX_BYTES = 500_000
const TIMEOUT_MS = 5_000
const MAX_REDIRECTS = 3
const CONTACT_PATHS = ["/contact", "/", "/contactez-nous"]

function pinnedRequest(url: URL, address: string, { accept, maxBytes }: RequestOptions): Promise<RawResponse> {
  return new Promise((done, fail) => {
    const req = httpsRequest(
      url,
      {
        agent: false,
        headers: { accept, "user-agent": "FlowContactReader/1.0" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        lookup: (_host, options, callback) => {
          const family = isIP(address)
          if ((options as { all?: boolean }).all) (callback as unknown as (e: null, a: Array<{ address: string; family: number }>) => void)(null, [{ address, family }])
          else callback(null, address, family)
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        const finish = (truncated: boolean) =>
          done({ status: res.statusCode ?? 0, location: res.headers.location ?? null, body: Buffer.concat(chunks), truncated })
        res.on("data", (c: Buffer) => {
          chunks.push(c)
          size += c.length
          if (size >= maxBytes) {
            finish(true)
            req.destroy()
          }
        })
        res.on("end", () => finish(false))
        res.on("error", fail)
      },
    )
    req.on("error", fail)
    req.end()
  })
}

const resolveHost = async (host: string) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address)

export const realNet: NetDeps = { resolve: resolveHost, request: pinnedRequest }

const realDeps: SiteDeps = {
  resolve: resolveHost,
  request: async (url, address) => {
    const res = await pinnedRequest(url, address, { accept: "text/html", maxBytes: MAX_BYTES })
    return { status: res.status, location: res.location, body: res.body.toString("utf8") }
  },
}

function safeUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    const host = u.hostname.replace(/^\[|\]$/g, "")
    if (u.protocol !== "https:" || u.port || u.username || u.password || isIP(host) || !host.includes(".")) return null
    return u
  } catch {
    return null
  }
}

/**
 * Réponse finale d'une adresse https publique, redirections suivies sur le même
 * hôte seulement (`www.` ignoré) ; null sinon. Ne lève jamais.
 */
export async function followSameHost<R extends { status: number; location: string | null }>(
  raw: string,
  resolve: SiteDeps["resolve"],
  request: (url: URL, address: string) => Promise<R>,
): Promise<{ res: R; url: URL } | null> {
  const host = siteHost(raw)
  let url = safeUrl(raw)
  try {
    for (let i = 0; url && i <= MAX_REDIRECTS; i++) {
      if (siteHost(url.href) !== host) return null
      const addresses = await resolve(url.hostname)
      if (addresses.length === 0 || !addresses.every(isPublicAddress)) return null
      const res = await request(url, addresses[0])
      if (res.status >= 300 && res.status < 400 && res.location) {
        url = safeUrl(new URL(res.location, url).href)
        continue
      }
      return { res, url }
    }
  } catch {
    return null
  }
  return null
}

/** Contenu d'une page du site, ou null (adresse refusée, erreur, autre domaine). Ne lève jamais. */
export async function readSitePage(raw: string, deps: SiteDeps = realDeps): Promise<string | null> {
  const found = await followSameHost(raw, deps.resolve, deps.request)
  return found?.res.status === 200 ? found.res.body.slice(0, MAX_BYTES) : null
}

/** Première adresse d'entreprise trouvée sur 3 pages au plus ; sinon null. */
export async function findBusinessEmail(website: string, deps: SiteDeps = realDeps): Promise<string | null> {
  // Les fiches donnent souvent « http:// » : seule la version https est lue.
  const base = safeUrl(website.trim().replace(/^http:\/\//i, "https://"))
  if (!base) return null
  for (const path of CONTACT_PATHS) {
    const html = await readSitePage(new URL(path, base).href, deps)
    const email = html ? extractEmails(html).find((e) => isBusinessAddress(e, base.href)) : undefined
    if (email) return email
  }
  return null
}
