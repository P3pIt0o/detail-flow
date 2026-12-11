"use server"

import { revalidatePath } from "next/cache"
import { cookies } from "next/headers"
import { requireCompanyMember } from "@/lib/admin"
import { getMetaConfig, PICK_COOKIE, PICK_COOKIE_PATH } from "@/lib/flow/social/config"
import { encryptSecret } from "@/lib/flow/social/crypto"
import { COMING_SOON, CONNECT_ERRORS } from "@/lib/flow/social/messages"
import { finalizePick } from "@/lib/flow/social/pick"
import { createSocialPost, retrySocialPost, type CreatePostInput, type CreatePostResult } from "@/lib/flow/social/service"
import { cancelPost, disconnectAccount, saveAccount, setAutoPublish } from "@/lib/flow/social/store"

/**
 * L127 — actions de Flow (publication). Réservées à OWNER et ADMIN (super-admin en assistance) :
 * `companyId` vient UNIQUEMENT de requireCompanyMember(), jamais du navigateur.
 */

const ROLES = ["OWNER", "ADMIN"] as const
type Result = { ok: true } | { ok: false; error: string }

function refresh() {
  revalidatePath("/admin/flow")
  revalidatePath("/admin/flow/instagram")
}

export async function createSocialPostAction(input: CreatePostInput): Promise<CreatePostResult> {
  const ctx = await requireCompanyMember([...ROLES])
  try {
    const res = await createSocialPost(
      {
        companyId: ctx.tenant.id,
        userId: ctx.user.id,
        timezone: ctx.tenant.timezone,
        city: ctx.tenant.city,
        brandColor: ctx.tenant.brandPrimary,
      },
      {
        mediaPaths: input?.mediaPaths,
        format: input?.format,
        caption: input?.caption,
        when: input?.when,
        bookingId: input?.bookingId,
        layout: input?.layout,
      },
    )
    refresh()
    return res
  } catch (e) {
    console.error("[flow-social] create_failed", { kind: e instanceof Error ? e.name : "unknown" })
    return { ok: false, error: "Enregistrement impossible. Réessayez." }
  }
}

export async function cancelSocialPostAction(postId: number): Promise<Result> {
  const ctx = await requireCompanyMember([...ROLES])
  if (!Number.isInteger(postId)) return { ok: false, error: "Publication introuvable." }
  const done = await cancelPost(ctx.tenant.id, postId)
  refresh()
  return done ? { ok: true } : { ok: false, error: "Cette publication ne peut plus être annulée." }
}

export async function retrySocialPostAction(postId: number): Promise<Result> {
  const ctx = await requireCompanyMember([...ROLES])
  if (!Number.isInteger(postId)) return { ok: false, error: "Publication introuvable." }
  const done = await retrySocialPost(ctx.tenant.id, postId)
  refresh()
  return done ? { ok: true } : { ok: false, error: "Impossible de réessayer cette publication." }
}

export async function setAutoPublishAction(value: boolean): Promise<Result> {
  const ctx = await requireCompanyMember([...ROLES])
  const done = await setAutoPublish(ctx.tenant.id, value === true)
  refresh()
  return done ? { ok: true } : { ok: false, error: "Connectez d'abord votre Instagram." }
}

/**
 * L133 — choix du compte Instagram (connexion unifiée, plusieurs comptes). Le cookie chiffré doit appartenir
 * au membre connecté (entreprise ET utilisateur issus de requireCompanyMember) et l'id être dans sa liste.
 */
export async function chooseInstagramAccountAction(providerUserId: string): Promise<Result> {
  const ctx = await requireCompanyMember([...ROLES])
  if (!getMetaConfig()) return { ok: false, error: COMING_SOON }
  const jar = await cookies()
  let res: Awaited<ReturnType<typeof finalizePick>>
  try {
    res = await finalizePick(
      {
        cookie: jar.get(PICK_COOKIE)?.value ?? null,
        member: { companyId: ctx.tenant.id, userId: ctx.user.id },
        providerUserId,
        now: new Date(),
      },
      { encrypt: (p) => encryptSecret(p), saveAccount },
    )
  } catch (e) {
    console.error("[flow-social] pick_failed", { kind: e instanceof Error ? e.name : "unknown" })
    return { ok: false, error: "Enregistrement impossible. Réessayez." }
  }
  if (!res.ok) return { ok: false, error: CONNECT_ERRORS.pick }
  jar.set(PICK_COOKIE, "", { httpOnly: true, path: PICK_COOKIE_PATH, maxAge: 0 })
  refresh()
  return { ok: true }
}

export async function disconnectSocialAction(): Promise<Result> {
  const ctx = await requireCompanyMember([...ROLES])
  await disconnectAccount(ctx.tenant.id)
  refresh()
  return { ok: true }
}
