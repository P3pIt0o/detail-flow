import { safeEqual } from "./crypto"
import type { ProviderClient } from "./meta-client"
import { verifyOAuthState } from "./signing"

/**
 * L127 — retour de la connexion OAuth (dépendances injectées).
 * Refus si : `state` absent/falsifié/expiré, cookie anti-CSRF différent, utilisateur ou
 * entreprise du `state` différents du membre connecté (companyId issu de la garde serveur).
 */

export type OAuthFailure = "denied" | "state" | "company" | "provider"

export type OAuthResultInput = {
  code: string | null
  state: string | null
  error: string | null
  cookieNonce: string | null
  /** Membre connecté, obtenu côté serveur par la garde (jamais depuis l'URL). */
  member: { companyId: number; userId: string }
  redirectUri: string
  now: Date
}

export type SaveAccountInput = {
  companyId: number
  providerUserId: string
  username: string
  tokenCiphertext: string
  expiresAt: Date
  connectedByUserId: string
  now: Date
}

export type OAuthDeps = {
  client: ProviderClient
  encrypt(plain: string): string
  saveAccount(input: SaveAccountInput): Promise<void>
}

export async function completeOAuth(
  input: OAuthResultInput,
  deps: OAuthDeps,
): Promise<{ ok: true; username: string } | { ok: false; reason: OAuthFailure }> {
  const state = verifyOAuthState(input.state, input.now)
  if (!state || !input.cookieNonce || !safeEqual(state.nonce, input.cookieNonce)) return { ok: false, reason: "state" }
  if (state.companyId !== input.member.companyId || state.userId !== input.member.userId) {
    return { ok: false, reason: "company" }
  }
  if (input.error || !input.code || input.code.length > 2048) return { ok: false, reason: "denied" }

  try {
    const short = await deps.client.exchangeCode({ code: input.code.replace(/#_$/, ""), redirectUri: input.redirectUri })
    const long = await deps.client.longLived(short.accessToken)
    const profile = await deps.client.profile(long.accessToken)
    const expiresIn = long.expiresIn > 0 ? long.expiresIn : 60 * 24 * 3600
    await deps.saveAccount({
      companyId: input.member.companyId,
      providerUserId: profile.userId,
      username: profile.username.slice(0, 64),
      tokenCiphertext: deps.encrypt(long.accessToken),
      expiresAt: new Date(input.now.getTime() + expiresIn * 1000),
      connectedByUserId: input.member.userId,
      now: input.now,
    })
    return { ok: true, username: profile.username }
  } catch {
    return { ok: false, reason: "provider" }
  }
}
