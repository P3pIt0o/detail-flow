import "server-only"

/**
 * L137 — « Flow s'en occupe » pour Instagram : une publication au plus par
 * semaine, au jour réglé, à partir des photos « après » d'une prestation jamais
 * publiée. En « Flow me demande avant », rien n'est programmé ici.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { rowsOf } from "@/lib/flow/automation/store"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { mediaPrefix } from "@/lib/flow/social/media-path"
import { blobMediaStore, type MediaStore } from "@/lib/flow/social/render"
import { createSocialPost } from "@/lib/flow/social/service"
import { getAccount } from "@/lib/flow/social/store"
import { parseVisitPhotoPath, type VisitPhoto } from "@/lib/visits/rules"
import type { AgentSettings } from "./settings-store"
import type { LocalNow } from "./service"

export type InstagramDeps = {
  ready: (companyId: number) => Promise<boolean>
  media: MediaStore
  create: typeof createSocialPost
}

const realDeps: InstagramDeps = {
  ready: async (companyId) => isSocialPublishingConfigured() && (await getAccount(companyId)) !== null,
  media: blobMediaStore,
  create: createSocialPost,
}

export async function runWeeklyPost(
  company: { id: number; timezone: string; city: string | null },
  settings: AgentSettings,
  clock: LocalNow,
  now: Date,
  deps: InstagramDeps = realDeps,
): Promise<boolean> {
  const day = ((clock.weekday + 6) % 7) + 1
  if (settings.paused || settings.modes.instagram !== "auto" || day !== settings.knobs.postDay || clock.minutes < 9 * 60) return false
  if (!(await deps.ready(company.id))) return false
  const recent = await db.execute(sql`
    SELECT 1 FROM flow_social_posts WHERE "companyId" = ${company.id} AND "createdByUserId" = 'flow'
      AND "createdAt" > ${new Date(now.getTime() - 6 * 86_400_000).toISOString()} LIMIT 1`)
  if (rowsOf(recent).length) return false
  const visit = rowsOf<{ id: number; photos: VisitPhoto[] | string }>(
    await db.execute(sql`
      SELECT b.id, v.photos FROM visit_reports v
      JOIN bookings b ON b.id = v."bookingId" AND b."companyId" = ${company.id}
      WHERE v."companyId" = ${company.id} AND b.status = 'completed' AND v.photos @> '[{"kind":"after"}]'::jsonb
        AND NOT EXISTS (SELECT 1 FROM flow_social_posts p WHERE p."companyId" = ${company.id} AND p."bookingId" = b.id)
      ORDER BY b.date DESC, b.id DESC LIMIT 1`),
  )[0]
  if (!visit) return false
  const photos = typeof visit.photos === "string" ? (JSON.parse(visit.photos) as VisitPhoto[]) : visit.photos
  // Instagram n'accepte que le JPEG ; le chemin est revérifié comme appartenant à l'entreprise.
  const photo = photos.find((p) => p.kind === "after" && /\.jpe?g$/i.test(p.pathname) && parseVisitPhotoPath(company.id, p.pathname))
  if (!photo) return false
  const target = `${mediaPrefix(company.id)}flow-${visit.id}.jpg`
  await deps.media.save(target, await deps.media.read(photo.pathname))
  const result = await deps.create(
    { companyId: company.id, userId: "flow", timezone: company.timezone, city: company.city },
    { mediaPaths: [target], format: "portrait", caption: "", when: "schedule", bookingId: visit.id },
    now,
  )
  return result.ok
}
