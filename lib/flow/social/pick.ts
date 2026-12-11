import { MAX_PICK_ACCOUNTS, PICK_TTL_MS } from "./config"
import { decryptSecret, encryptSecret } from "./crypto"
import type { InstagramAccountRef } from "./meta-client"
import type { SaveAccountInput } from "./oauth"

/**
 * L133 — choix du compte Instagram en attente (connexion unifiée, plusieurs comptes reliés).
 * Tout tient dans un cookie httpOnly CHIFFRÉ (AES-GCM, clé « token » de L127) : entreprise, utilisateur,
 * jeton, expiration éventuelle, liste des comptes (10 max), validité 10 min. Seuls les noms des comptes
 * sont montrés au navigateur ; le jeton n'en sort jamais.
 */

type Env = Record<string, string | undefined>

/** Marqueur de format : un jeton stocké (texte brut chiffré) ne peut pas passer pour un choix. */
const KIND = "flow-pick-v1"

export type PendingPick = {
  companyId: number
  userId: string
  accessToken: string
  /** ms depuis l'époque, ou null (jeton sans expiration annoncée). */
  tokenExpiresAt: number | null
  accounts: InstagramAccountRef[]
  /** Fin de validité du choix (ms). */
  exp: number
}

export function sealPick(
  input: {
    companyId: number
    userId: string
    accessToken: string
    expiresAt: Date | null
    accounts: InstagramAccountRef[]
    now: Date
  },
  env: Env = process.env,
): string {
  const payload = {
    k: KIND,
    c: input.companyId,
    u: input.userId,
    t: input.accessToken,
    te: input.expiresAt ? input.expiresAt.getTime() : null,
    a: input.accounts.slice(0, MAX_PICK_ACCOUNTS).map((x) => ({ id: x.id, username: x.username })),
    exp: input.now.getTime() + PICK_TTL_MS,
  }
  return encryptSecret(JSON.stringify(payload), env)
}

/** null si absent, altéré, d'un autre format ou expiré (ne lève jamais). */
export function openPick(cookie: string | null | undefined, now: Date, env: Env = process.env): PendingPick | null {
  if (!cookie || typeof cookie !== "string" || cookie.length > 4096) return null
  const plain = decryptSecret(cookie, env)
  if (!plain) return null
  let d: Record<string, unknown>
  try {
    d = JSON.parse(plain) as Record<string, unknown>
  } catch {
    return null
  }
  if (!d || typeof d !== "object" || d.k !== KIND) return null
  if (typeof d.c !== "number" || !Number.isInteger(d.c) || typeof d.u !== "string" || !d.u) return null
  if (typeof d.t !== "string" || !d.t || typeof d.exp !== "number") return null
  if (d.te !== null && typeof d.te !== "number") return null
  if (now.getTime() > d.exp) return null
  if (!Array.isArray(d.a) || d.a.length === 0 || d.a.length > MAX_PICK_ACCOUNTS) return null
  const accounts: InstagramAccountRef[] = []
  for (const r of d.a) {
    const row = (r ?? {}) as Record<string, unknown>
    if (typeof row.id !== "string" || !row.id || typeof row.username !== "string" || !row.username) return null
    accounts.push({ id: row.id, username: row.username })
  }
  return { companyId: d.c, userId: d.u, accessToken: d.t, tokenExpiresAt: d.te as number | null, accounts, exp: d.exp }
}

/** Choix en attente lisible par CE membre (entreprise et utilisateur identiques), sinon null. */
export function openPickFor(
  cookie: string | null | undefined,
  member: { companyId: number; userId: string },
  now: Date,
  env: Env = process.env,
): PendingPick | null {
  const p = openPick(cookie, now, env)
  if (!p || p.companyId !== member.companyId || p.userId !== member.userId) return null
  return p
}

export type FinalizePickDeps = {
  encrypt(plain: string): string
  saveAccount(input: SaveAccountInput): Promise<void>
}

/**
 * Enregistre le compte choisi. Refus (« pick ») si le cookie est absent/altéré/expiré, d'une autre
 * entreprise ou d'un autre utilisateur que le membre connecté (garde serveur), ou si l'id n'est pas dans la liste.
 */
export async function finalizePick(
  input: {
    cookie: string | null | undefined
    member: { companyId: number; userId: string }
    providerUserId: unknown
    now: Date
  },
  deps: FinalizePickDeps,
): Promise<{ ok: true; username: string } | { ok: false; reason: "pick" }> {
  const pending = openPickFor(input.cookie, input.member, input.now)
  if (!pending || typeof input.providerUserId !== "string") return { ok: false, reason: "pick" }
  const chosen = pending.accounts.find((a) => a.id === input.providerUserId)
  if (!chosen) return { ok: false, reason: "pick" }
  await deps.saveAccount({
    companyId: input.member.companyId,
    providerUserId: chosen.id,
    username: chosen.username.slice(0, 64),
    tokenCiphertext: deps.encrypt(pending.accessToken),
    expiresAt: pending.tokenExpiresAt !== null ? new Date(pending.tokenExpiresAt) : null,
    connectedByUserId: input.member.userId,
    now: input.now,
  })
  return { ok: true, username: chosen.username }
}
