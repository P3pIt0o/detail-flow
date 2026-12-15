import { NextResponse } from "next/server"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { platformBlogCompanyId, publishDuePlatformPosts } from "@/lib/blog/platform"

export const dynamic = "force-dynamic"

/** L187 — publie à l'heure les articles programmés du blog de la plateforme (toutes les heures). */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied
  if (!platformBlogCompanyId()) return NextResponse.json({ ok: true, skipped: "not_configured" })
  try {
    return NextResponse.json({ ok: true, published: await publishDuePlatformPosts(new Date()) })
  } catch (e) {
    console.error("[cron/blog-scheduled] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  }
}
