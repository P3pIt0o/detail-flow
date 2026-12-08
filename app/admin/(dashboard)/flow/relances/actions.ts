"use server"

/**
 * L91 — Relances automatiques. Gérant seul ; `companyId` vient UNIQUEMENT de la session
 * (requireCompanyMember), jamais du navigateur. Le droit `automations` est revérifié côté serveur.
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { resetAutomationBody, saveAutomationRule, saveMaintenanceDelay, type RuleResult } from "@/lib/automations/service"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]

async function managed(fn: (companyId: number) => Promise<RuleResult>): Promise<RuleResult> {
  const { tenant } = await requireCompanyMember(MANAGERS)
  const r = await fn(tenant.id)
  revalidatePath("/admin/flow/reglages")
  return r
}

export async function saveAutomationRuleAction(input: { type: unknown; enabled: unknown; delay?: unknown; body?: unknown }): Promise<RuleResult> {
  return managed((companyId) => saveAutomationRule(companyId, { type: input?.type, enabled: input?.enabled, delay: input?.delay, body: input?.body }))
}

export async function resetAutomationBodyAction(type: unknown): Promise<RuleResult> {
  return managed((companyId) => resetAutomationBody(companyId, type))
}

export async function saveMaintenanceDelayAction(serviceId: unknown, months: unknown): Promise<RuleResult> {
  return managed((companyId) => saveMaintenanceDelay(companyId, serviceId, months))
}
