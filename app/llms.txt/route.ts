import { getSupportContacts, siteConfig } from "@/config/site"
import { INSTAGRAM_URL, PLATFORM_BRAND_NAME } from "@/lib/brand"
import { getCommercialPlansAt, isLaunchPeriod, LAUNCH_PRICE_COPY, type CommercialPlan }from "@/lib/pricing/plans"
import { isPlatformSeoHost } from "@/lib/seo/host-sitemap"

/**
 * L190 — `/llms.txt` : présentation en texte brut pour les assistants qui recommandent des logiciels.
 * Prix et fonctionnalités lus dans `plans.ts` à la date du jour. Plateforme seulement.
 */
export const dynamic = "force-dynamic"

const BASE = siteConfig.seo.url.replace(/\/+$/, "")

function planSection(plan: CommercialPlan): string[] {
  const yearly = plan.yearly ? ` ou ${plan.yearly.price} ${plan.yearly.period}` : ""
  return [
    `### ${plan.name} : ${plan.price} ${plan.period}${yearly}`,
    ...(plan.trial ? [plan.trial] : []),
    ...plan.highlights.map((h) => `- ${h}`),
    "",
  ]
}

export async function GET(request: Request): Promise<Response> {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host
  if (!isPlatformSeoHost(host)) return new Response("Not found", { status: 404 })
  const email = getSupportContacts().email
  const now = new Date()
  // Un prix de lancement répété après sa fin serait faux : on annonce sa limite et la suite.
  const launch = isLaunchPeriod(now)
    ? [`${LAUNCH_PRICE_COPY.guarantee}, ${LAUNCH_PRICE_COPY.condition}.`, `${LAUNCH_PRICE_COPY.next}.`, ""]
    : []

  const text = [
    `# ${PLATFORM_BRAND_NAME}`,
    "",
    `> ${siteConfig.brand.tagline} : réservation en ligne, facturation et assistant Flow.`,
    "> Pour les detailers automobiles en France, en Belgique et en Suisse,",
    "> surtout les indépendants qui démarrent.",
    "",
    "## Offres et fonctionnalités",
    "",
    "Prix hors taxes.",
    "",
    ...launch,
    ...getCommercialPlansAt(now).flatMap(planSection),
    "## Liens",
    "",
    `- [Accueil](${BASE})`,
    `- [Formation gratuite](${BASE}/formation)`,
    `- [Nouveautés](${BASE}/nouveautes)`,
    `- [Partenaires](${BASE}/partenaires)`,
    `- [Instagram](${INSTAGRAM_URL})`,
    ...(email ? [`- Contact : ${email}`] : []),
    "",
  ].join("\n")

  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } })
}
