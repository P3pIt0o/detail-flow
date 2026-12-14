import {
  FB_DIALOG_URL,
  FB_GRAPH_API_BASE,
  FB_TOKEN_URL,
  getLoginMode,
  GRAPH_API_BASE,
  GRAPH_ROOT,
  OAUTH_AUTHORIZE_URL,
  OAUTH_SCOPES,
  OAUTH_TOKEN_URL,
  type LoginMode,
} from "./config"

/**
 * L127 — client de l'API officielle (Instagram API with Instagram Login).
 * L133 — avec `loginConfigId` : connexion « unifiée » (Facebook Login for Business), publication via
 * graph.facebook.com. Sans : comportement L127 strictement inchangé.
 * `fetch` injecté (simulé dans les tests). Le jeton n'est jamais journalisé ni renvoyé dans une erreur.
 */

export type InstagramAccountRef = { id: string; username: string }

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

/**
 * transient : réessayer plus tard · auth : reconnecter le compte · rejected : contenu refusé ·
 * unknown_outcome : la publication a pu partir (ne JAMAIS renvoyer seule).
 */
export type ProviderErrorKind = "transient" | "auth" | "rejected" | "unknown_outcome"

export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    public readonly code: string,
  ) {
    super(`provider_${kind}:${code}`)
    this.name = "ProviderError"
  }
}

const TRANSIENT_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 80001, 80002])

/** Classe une réponse d'erreur de l'API (sans recopier son message). */
export function classifyError(status: number, body: unknown): ProviderError {
  const err = (body as { error?: { code?: unknown; type?: unknown; is_transient?: unknown } } | null)?.error
  const code = typeof err?.code === "number" ? err.code : null
  const label = code !== null ? String(code) : `http_${status}`
  if (code === 190 || code === 102 || code === 10 || (code !== null && code >= 200 && code < 300)) {
    return new ProviderError("auth", label)
  }
  if (status === 401) return new ProviderError("auth", label)
  if (err?.is_transient === true || (code !== null && TRANSIENT_CODES.has(code)) || status === 429 || status >= 500) {
    return new ProviderError("transient", label)
  }
  return new ProviderError("rejected", label)
}

export type ContainerStatus = "FINISHED" | "IN_PROGRESS" | "ERROR" | "EXPIRED" | "PUBLISHED" | "UNKNOWN"

export type ProviderClient = ReturnType<typeof createProviderClient>

export function createProviderClient(opts: {
  appId: string
  appSecret: string
  /** L133 : identifiant de configuration Facebook Login for Business (connexion unifiée). */
  loginConfigId?: string | null
  fetch?: FetchLike
}) {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init))
  const mode: LoginMode = getLoginMode(opts)
  const unified = mode === "unified"
  /** Hôte des appels de publication et de statut. */
  const apiBase = unified ? FB_GRAPH_API_BASE : GRAPH_API_BASE

  async function call(url: string, init: RequestInit | undefined, onNetwork: ProviderErrorKind = "transient"): Promise<Record<string, unknown>> {
    let res: Response
    try {
      res = await doFetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000) })
    } catch {
      throw new ProviderError(onNetwork, "network")
    }
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      body = null
    }
    if (!res.ok) throw classifyError(res.status, body)
    if (!body || typeof body !== "object") throw new ProviderError(onNetwork, "bad_response")
    return body as Record<string, unknown>
  }

  function form(data: Record<string, string>): RequestInit {
    return {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(data).toString(),
    }
  }

  function str(v: unknown): string | null {
    if (typeof v === "string" && v) return v
    if (typeof v === "number") return String(v)
    return null
  }

  return {
    mode,

    authorizeUrl(input: { redirectUri: string; state: string }): string {
      if (unified) {
        // Facebook Login for Business : les droits viennent de la configuration (aucun `scope`).
        const q = new URLSearchParams({
          client_id: opts.appId,
          config_id: String(opts.loginConfigId),
          redirect_uri: input.redirectUri,
          response_type: "code",
          state: input.state,
        })
        return `${FB_DIALOG_URL}?${q.toString()}`
      }
      const q = new URLSearchParams({
        client_id: opts.appId,
        redirect_uri: input.redirectUri,
        response_type: "code",
        scope: OAUTH_SCOPES.join(","),
        state: input.state,
      })
      return `${OAUTH_AUTHORIZE_URL}?${q.toString()}`
    },

    async exchangeCode(input: { code: string; redirectUri: string }): Promise<{ accessToken: string; userId: string }> {
      const body = await call(
        OAUTH_TOKEN_URL,
        form({
          client_id: opts.appId,
          client_secret: opts.appSecret,
          grant_type: "authorization_code",
          redirect_uri: input.redirectUri,
          code: input.code,
        }),
      )
      const row = Array.isArray(body.data) ? (body.data[0] as Record<string, unknown>) : body
      const accessToken = str(row?.access_token)
      const userId = str(row?.user_id)
      if (!accessToken || !userId) throw new ProviderError("rejected", "bad_token_response")
      return { accessToken, userId }
    },

    /**
     * L133 — échange du code (connexion unifiée), appel serveur à serveur en GET (forme documentée par Meta).
     * L'adresse contient le secret de l'application : jamais journalisée. `expiresIn` null si Meta n'en renvoie pas.
     */
    async exchangeCodeUnified(input: { code: string; redirectUri: string }): Promise<{ accessToken: string; expiresIn: number | null }> {
      const q = new URLSearchParams({
        client_id: opts.appId,
        client_secret: opts.appSecret,
        redirect_uri: input.redirectUri,
        code: input.code,
      })
      const body = await call(`${FB_TOKEN_URL}?${q.toString()}`, undefined)
      const accessToken = str(body.access_token)
      if (!accessToken) throw new ProviderError("rejected", "bad_token_response")
      const expiresIn = Number(body.expires_in)
      return { accessToken, expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : null }
    },

    /** L133 — comptes Instagram reliés au jeton de la connexion unifiée (`/me/assigned_instagram_accounts`). */
    async assignedAccounts(token: string): Promise<InstagramAccountRef[]> {
      const q = new URLSearchParams({ fields: "id,username", access_token: token })
      const body = await call(`${FB_GRAPH_API_BASE}/me/assigned_instagram_accounts?${q.toString()}`, undefined)
      const rows = Array.isArray(body.data) ? body.data : []
      const out: InstagramAccountRef[] = []
      for (const r of rows) {
        const row = (r ?? {}) as Record<string, unknown>
        const id = str(row.id)
        const username = str(row.username)
        if (id && username && id.length <= 64 && !out.some((a) => a.id === id)) out.push({ id, username: username.slice(0, 64) })
      }
      return out
    },

    async longLived(shortToken: string): Promise<{ accessToken: string; expiresIn: number }> {
      const q = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: opts.appSecret, access_token: shortToken })
      const body = await call(`${GRAPH_ROOT}/access_token?${q.toString()}`, undefined)
      const accessToken = str(body.access_token)
      if (!accessToken) throw new ProviderError("rejected", "bad_token_response")
      return { accessToken, expiresIn: Number(body.expires_in) || 0 }
    },

    async refresh(token: string): Promise<{ accessToken: string; expiresIn: number }> {
      // L133 : aucun renouvellement Instagram en connexion unifiée (par sécurité, même si appelé).
      if (unified) throw new ProviderError("rejected", "refresh_unavailable")
      const q = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token })
      const body = await call(`${GRAPH_ROOT}/refresh_access_token?${q.toString()}`, undefined)
      const accessToken = str(body.access_token)
      if (!accessToken) throw new ProviderError("rejected", "bad_token_response")
      return { accessToken, expiresIn: Number(body.expires_in) || 0 }
    },

    async profile(token: string): Promise<{ userId: string; username: string }> {
      const q = new URLSearchParams({ fields: "user_id,username", access_token: token })
      const body = await call(`${GRAPH_API_BASE}/me?${q.toString()}`, undefined)
      const userId = str(body.user_id) ?? str(body.id)
      const username = str(body.username)
      if (!userId || !username) throw new ProviderError("rejected", "bad_profile")
      return { userId, username }
    },

    async createImage(
      token: string,
      accountUserId: string,
      input: { imageUrl: string; caption?: string; carouselItem?: boolean },
    ): Promise<string> {
      const data: Record<string, string> = { image_url: input.imageUrl, access_token: token }
      if (input.carouselItem) data.is_carousel_item = "true"
      else if (input.caption) data.caption = input.caption
      const body = await call(`${apiBase}/${encodeURIComponent(accountUserId)}/media`, form(data))
      const id = str(body.id)
      if (!id) throw new ProviderError("transient", "bad_container")
      return id
    },

    async createCarousel(token: string, accountUserId: string, input: { children: string[]; caption: string }): Promise<string> {
      const body = await call(
        `${apiBase}/${encodeURIComponent(accountUserId)}/media`,
        form({ media_type: "CAROUSEL", children: input.children.join(","), caption: input.caption, access_token: token }),
      )
      const id = str(body.id)
      if (!id) throw new ProviderError("transient", "bad_container")
      return id
    },

    /** L182 — conteneur générique (story, reel, identification) : mêmes règles d'erreur que ci-dessus. */
    async createMedia(token: string, accountUserId: string, params: Record<string, string>): Promise<string> {
      const body = await call(`${apiBase}/${encodeURIComponent(accountUserId)}/media`, form({ ...params, access_token: token }))
      const id = str(body.id)
      if (!id) throw new ProviderError("transient", "bad_container")
      return id
    },

    /** L182 — adresse publique d'une publication parue (null si Meta n'en donne pas). */
    async permalink(token: string, mediaId: string): Promise<string | null> {
      const q = new URLSearchParams({ fields: "permalink", access_token: token })
      const url = str((await call(`${apiBase}/${encodeURIComponent(mediaId)}?${q.toString()}`, undefined)).permalink)
      return url?.startsWith("https://www.instagram.com/") ? url : null
    },

    async containerStatus(token: string, containerId: string): Promise<ContainerStatus> {
      const q = new URLSearchParams({ fields: "status_code", access_token: token })
      const body = await call(`${apiBase}/${encodeURIComponent(containerId)}?${q.toString()}`, undefined)
      const s = str(body.status_code)
      return s === "FINISHED" || s === "IN_PROGRESS" || s === "ERROR" || s === "EXPIRED" || s === "PUBLISHED" ? s : "UNKNOWN"
    },

    /** Publication réelle : une coupure réseau ici = issue inconnue (jamais renvoyée seule). */
    async publish(token: string, accountUserId: string, containerId: string): Promise<string> {
      let body: Record<string, unknown>
      try {
        body = await call(
          `${apiBase}/${encodeURIComponent(accountUserId)}/media_publish`,
          form({ creation_id: containerId, access_token: token }),
          "unknown_outcome",
        )
      } catch (e) {
        if (e instanceof ProviderError && e.kind === "transient" && /^(http_5\d\d|1|2)$/.test(e.code)) {
          // Codes Meta 1 et 2 (erreur inconnue, service indisponible) : la publication a pu passer.
          throw new ProviderError("unknown_outcome", e.code)
        }
        throw e
      }
      const id = str(body.id)
      if (!id) throw new ProviderError("unknown_outcome", "bad_publish_response")
      return id
    },
  }
}
