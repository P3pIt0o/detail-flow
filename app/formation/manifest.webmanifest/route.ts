import { FORMATION_MANIFEST } from "@/lib/formation/shell-data"

/**
 * L189 — Manifeste de l'appli « Formation DetailFlow », limitée à /formation.
 * Route physique : le middleware ignore les chemins avec un point, donc pas de réécriture vers /marketing.
 * Le manifeste de l'appli admin (`app/manifest.ts`) n'est pas touché.
 */
export function GET() {
  return new Response(JSON.stringify(FORMATION_MANIFEST), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  })
}
