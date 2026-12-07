import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { getOfferedSmsLeft, listServiceFollowups } from "@/lib/flow/automation/store"
import { AUTOMATIONS_FEATURE, automationSchemaReady, getRules } from "@/lib/automations/store"
import { AUTOMATION_TYPES, DEFAULT_BODIES, DELAY_CHOICES, effectiveDelay } from "@/lib/automations/rules"
import { AutomationsScreen, type AutomationView } from "@/components/admin/automations/automations-screen"

export const metadata: Metadata = { title: "Relances automatiques" }
export const dynamic = "force-dynamic"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]

/** L91 — réglages des automatisations avancées (gérant seulement). `companyId` : session uniquement. */
export default async function AutomationsPage() {
  const { tenant } = await requireCompanyMember(MANAGERS)
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) notFound()
  const title = <h1 className="text-2xl font-bold tracking-tight text-foreground">Relances automatiques</h1>
  const allowed = await canUseFeature(tenant.id, AUTOMATIONS_FEATURE)
  if (!allowed) {
    return (
      <div className="mx-auto max-w-2xl">
        {title}
        <p className="mt-4 text-base text-muted-foreground">Les relances automatiques ne sont pas incluses dans votre formule.</p>
      </div>
    )
  }
  if (!(await automationSchemaReady())) {
    return (
      <div className="mx-auto max-w-2xl">
        {title}
        <p className="mt-4 text-base text-muted-foreground">Bientôt disponible.</p>
      </div>
    )
  }
  const [rules, services] = await Promise.all([getRules(tenant.id), listServiceFollowups(tenant.id)])
  const views: AutomationView[] = AUTOMATION_TYPES.map((type) => {
    const rule = rules.find((r) => r.type === type)
    return {
      type,
      enabled: rule?.enabled ?? false,
      delay: effectiveDelay(type, rule?.delay),
      delayChoices: [...DELAY_CHOICES[type]],
      body: rule?.body ?? DEFAULT_BODIES[type],
      customized: !!rule?.body,
    }
  })
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {title}
      <p className="text-base text-muted-foreground">
        Aucune relance n&apos;est activée d&apos;office. Chaque message part entre 9 h et 19 h et contient toujours un lien pour ne plus en recevoir.
      </p>
      <AutomationsScreen
        smsLeft={(await canUseFeature(tenant.id, "sms")) ? await getOfferedSmsLeft(tenant.id) : null}
        rules={views}
        choices={[...getAutomationPack().followupChoices]}
        services={services.map((s) => ({ id: s.id, name: s.name, months: s.months }))}
      />
    </div>
  )
}
