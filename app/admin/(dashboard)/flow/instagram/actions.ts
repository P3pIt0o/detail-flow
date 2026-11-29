"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { createSocialPost, retrySocialPost, type CreatePostInput, type CreatePostResult } from "@/lib/flow/social/service"
import { cancelPost, disconnectAccount, setAutoPublish } from "@/lib/flow/social/store"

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

export async function disconnectSocialAction(): Promise<Result> {
  const ctx = await requireCompanyMember([...ROLES])
  await disconnectAccount(ctx.tenant.id)
  refresh()
  return { ok: true }
}
