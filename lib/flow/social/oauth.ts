import { MAX_PICK_ACCOUNTS } from "./config"
import { safeEqual } from "./crypto"
import type { InstagramAccountRef, ProviderClient } from "./meta-client"
import { verifyOAuthState } from "./signing"

/**
 * L127 — retour de la connexion OAuth (dépendances injectées).
 * Refus si : `state` absent/falsifié/expiré, cookie anti-CSRF différent, utilisateur ou
 * entreprise du `state` différents du membre connecté (companyId issu de la garde serveur).
 * L133 — connexion unifiée : mêmes contrôles, puis comptes reliés (un → enregistré ;
 * plusieurs → « choisir », rien d'enregistré ; aucun → `no_account`).
 */

export type OAuthFailure = "denied" | "state" | "company" | "provider" | "no_account"

/** L133 — plusieurs comptes : à présenter au pro (le jeton reste côté serveur, scellé dans un cookie chiffré). */
export type PickChoice = { accounts: InstagramAccountRef[]; accessToken: string; expiresAt: Date | null }

export type OAuthResult =
  | { ok: true; username: string }
  | { ok: true; choose: PickChoice }
  | { ok: false; reason: OAuthFailure }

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
  /** null : jeton sans expiration annoncée (connexion unifiée, L133). */
  expiresAt: Date | null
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
): Promise<OAuthResult> {
  const state = verifyOAuthState(input.state, input.now)
  if (!state || !input.cookieNonce || !safeEqual(state.nonce, input.cookieNonce)) return { ok: false, reason: "state" }
  if (state.companyId !== input.member.companyId || state.userId !== input.member.userId) {
    return { ok: false, reason: "company" }
  }
  if (input.error || !input.code || input.code.length > 2048) return { ok: false, reason: "denied" }

  if (deps.client.mode === "unified") return completeUnified({ ...input, code: input.code }, deps)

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

/** L133 — suite de la connexion unifiée (state, cookie et entreprise déjà vérifiés). */
async function completeUnified(input: OAuthResultInput & { code: string }, deps: OAuthDeps): Promise<OAuthResult> {
  let token: { accessToken: string; expiresIn: number | null }
  let accounts: InstagramAccountRef[]
  try {
    token = await deps.client.exchangeCodeUnified({ code: input.code.replace(/#_$/, ""), redirectUri: input.redirectUri })
    accounts = (await deps.client.assignedAccounts(token.accessToken)).slice(0, MAX_PICK_ACCOUNTS)
  } catch {
    return { ok: false, reason: "provider" }
  }
  const expiresAt = token.expiresIn ? new Date(input.now.getTime() + token.expiresIn * 1000) : null
  if (accounts.length === 0) return { ok: false, reason: "no_account" }
  if (accounts.length > 1) return { ok: true, choose: { accounts, accessToken: token.accessToken, expiresAt } }

  const [account] = accounts
  try {
    await deps.saveAccount({
      companyId: input.member.companyId,
      providerUserId: account.id,
      username: account.username.slice(0, 64),
      tokenCiphertext: deps.encrypt(token.accessToken),
      expiresAt,
      connectedByUserId: input.member.userId,
      now: input.now,
    })
  } catch {
    return { ok: false, reason: "provider" }
  }
  return { ok: true, username: account.username }
}
