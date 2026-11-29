import { getCompanyMemberContext } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { listProspects, prospectionSchemaReady } from "@/lib/prospection/store"
import { prospectsToCsv } from "@/lib/prospection/service"
import { STAGE_LABELS } from "@/lib/prospection/stages"
import { TARGETS, isProspectTarget } from "@/lib/prospection/targets"

export const dynamic = "force-dynamic"

/**
 * L121 — export CSV des prospects de l'entreprise de la SESSION (jamais d'un
 * paramètre). Gérant seulement, droit `pro_prospecting` revérifié.
 */
export async function GET() {
  const ctx = await getCompanyMemberContext()
  if (!ctx) return new Response("Non autorisé", { status: 401 })
  if (ctx.role === "EMPLOYEE" && !ctx.isSuperAdmin) return new Response("Non autorisé", { status: 403 })
  const companyId = ctx.tenant.id
  if (!(await canUseFeature(companyId, "pro_prospecting"))) return new Response("Non autorisé", { status: 403 })
  if (!(await prospectionSchemaReady())) return new Response("Indisponible", { status: 503 })
  const rows = await listProspects(companyId)
  const csv = prospectsToCsv(
    rows.map((p) => ({
      Nom: p.name,
      Type: p.target && isProspectTarget(p.target) ? TARGETS[p.target].label : null,
      SIRET: p.siret,
      Adresse: p.address,
      Contact: p.contactName,
      Téléphone: p.phone,
      "E-mail": p.email,
      Étape: STAGE_LABELS[p.stage] ?? p.stage,
      "Prochaine action": p.nextAction,
      Date: p.nextActionDate,
      Note: p.note,
    })),
  )
  return new Response(`﻿${csv}`, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="prospects.csv"',
      "cache-control": "no-store",
    },
  })
}
