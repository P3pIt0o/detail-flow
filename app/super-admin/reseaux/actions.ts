"use server"

import { revalidatePath } from "next/cache"
import { cookies } from "next/headers"
import { requireSuperAdmin } from "@/lib/admin"
import { encryptSecret } from "@/lib/flow/social/crypto"
import { finalizePick } from "@/lib/flow/social/pick"
import { ACCOUNT_MISMATCH, isSlot } from "@/lib/platform-social/model"
import { connectAccount, schedulePost } from "@/lib/platform-social/service"
import * as store from "@/lib/platform-social/store"

/** L182 — actions de Super-admin › Réseaux. Chaque action revérifie le super-admin côté serveur. */

type Done = { ok: true } | { ok: false; error: string }
const PAGE = "/super-admin/reseaux"

function done(ok: boolean, error: string): Done {
  revalidatePath(PAGE)
  return ok ? { ok: true } : { ok: false, error }
}

export async function scheduleAction(input: unknown): Promise<Done> {
  const admin = await requireSuperAdmin()
  const r = await schedulePost(input, admin.id)
  return done(r.ok, r.ok ? "" : r.error)
}

export async function cancelAction(postId: number): Promise<Done> {
  await requireSuperAdmin()
  return done(Number.isInteger(postId) && (await store.cancelPost(postId)), "Cette publication ne peut plus être annulée.")
}

export async function retryAction(postId: number): Promise<Done> {
  await requireSuperAdmin()
  return done(Number.isInteger(postId) && (await store.retryPost(postId, new Date())), "Cette publication ne peut pas être relancée.")
}

export async function disconnectAction(slot: string): Promise<Done> {
  await requireSuperAdmin()
  if (!isSlot(slot)) return { ok: false, error: "Compte inconnu." }
  await store.deleteAccount(slot)
  return done(true, "")
}

/** Plusieurs comptes reliés à la connexion Meta : enregistrer celui qui est choisi. */
export async function chooseAccountAction(slot: string, providerUserId: string): Promise<Done> {
  const admin = await requireSuperAdmin()
  if (!isSlot(slot)) return { ok: false, error: "Compte inconnu." }
  const jar = await cookies()
  const name = `platform_social_pick_${slot}`
  let refused = false
  const r = await finalizePick(
    { cookie: jar.get(name)?.value, member: { companyId: 0, userId: admin.id }, providerUserId, now: new Date() },
    {
      encrypt: (p) => encryptSecret(p),
      saveAccount: async (input) => {
        refused = !(await connectAccount(slot, input))
      },
    },
  )
  if (refused) return done(false, ACCOUNT_MISMATCH)
  if (r.ok) jar.set(name, "", { httpOnly: true, path: PAGE, maxAge: 0 })
  return done(r.ok, "Ce choix a expiré. Relancez la connexion.")
}
