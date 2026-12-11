import "server-only"

/**
 * L92 — client minimal de l'API Vercel « domaines du projet ».
 * Jeton lu dans VERCEL_DOMAINS_TOKEN (jamais en dur, jamais renvoyé, jamais journalisé).
 * Toute erreur est ramenée à un code générique sans détail de la réponse.
 */

export type VercelResult<T = true> =
  | { ok: true; value: T }
  | { ok: false; error: "vercel_not_configured" | "vercel_error"; status?: number }

export type DomainState = { verified: boolean; misconfigured: boolean }

export interface VercelDomainsClient {
  addDomain(domain: string): Promise<VercelResult>
  getDomainState(domain: string): Promise<VercelResult<DomainState>>
  removeDomain(domain: string): Promise<VercelResult>
}

type Env = Record<string, string | undefined>
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const API = "https://api.vercel.com"
const TIMEOUT_MS = 10_000

function config(env: Env) {
  const token = env.VERCEL_DOMAINS_TOKEN?.trim()
  const projectId = env.VERCEL_DOMAINS_PROJECT_ID?.trim()
  const teamId = env.VERCEL_DOMAINS_TEAM_ID?.trim()
  if (!token || !projectId) return null
  return { token, projectId, teamId: teamId || null }
}

export function createVercelDomainsClient(env: Env = process.env, fetchImpl: FetchLike = fetch): VercelDomainsClient {
  const call = async (method: string, path: string, body?: unknown) => {
    const cfg = config(env)
    if (!cfg) return { configured: false as const }
    const url = new URL(`${API}${path.replace("{project}", encodeURIComponent(cfg.projectId))}`)
    if (cfg.teamId) url.searchParams.set("teamId", cfg.teamId)
    try {
      const res = await fetchImpl(url.toString(), {
        method,
        headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      })
      let json: Record<string, unknown> | null = null
      try {
        json = (await res.json()) as Record<string, unknown>
      } catch {
        json = null
      }
      return { configured: true as const, status: res.status, json }
    } catch (e) {
      console.error("[custom-domains] vercel_network_error", { kind: e instanceof Error ? e.name : "unknown" })
      return { configured: true as const, status: 0, json: null }
    }
  }

  const fail = (status: number): VercelResult<never> => {
    console.error("[custom-domains] vercel_error", { status })
    return { ok: false, error: "vercel_error", status }
  }
  const notConfigured: VercelResult<never> = { ok: false, error: "vercel_not_configured" }

  const getProjectDomain = async (domain: string) =>
    call("GET", `/v9/projects/{project}/domains/${encodeURIComponent(domain)}`)

  return {
    async addDomain(domain) {
      const r = await call("POST", "/v10/projects/{project}/domains", { name: domain })
      if (!r.configured) return notConfigured
      if (r.status >= 200 && r.status < 300) return { ok: true, value: true }
      if (r.status === 409) {
        // Déjà présent : accepté seulement s'il est attaché à CE projet.
        const existing = await getProjectDomain(domain)
        if (existing.configured && existing.status === 200) return { ok: true, value: true }
      }
      return fail(r.status)
    },

    async getDomainState(domain) {
      const project = await getProjectDomain(domain)
      if (!project.configured) return notConfigured
      if (project.status !== 200) return fail(project.status)
      const cfg = await call("GET", `/v6/domains/${encodeURIComponent(domain)}/config`)
      if (!cfg.configured) return notConfigured
      if (cfg.status !== 200) return fail(cfg.status)
      return {
        ok: true,
        value: {
          verified: project.json?.verified === true,
          misconfigured: cfg.json?.misconfigured !== false,
        },
      }
    },

    async removeDomain(domain) {
      const r = await call("DELETE", `/v9/projects/{project}/domains/${encodeURIComponent(domain)}`)
      if (!r.configured) return notConfigured
      if ((r.status >= 200 && r.status < 300) || r.status === 404) return { ok: true, value: true }
      return fail(r.status)
    },
  }
}
