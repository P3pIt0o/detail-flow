import type { Metadata } from "next"
import Link from "next/link"
import { AUTOMATIONS_FEATURE } from "@/lib/automations/store"
import { notFound } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { outreachDomain } from "@/lib/brand"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { automationExamples } from "@/lib/flow/agent/examples"
import { flowSchemaReady, getFlowCompany, listServiceFollowups } from "@/lib/flow/automation/store"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { KNOB_CHOICES, type AutomationKey, type KnobKey } from "@/lib/flow/agent/settings"
import { agentGate, agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { listOutreach } from "@/lib/flow/agent/outreach"
import { currentPlan, loadSettings, recentFollowups } from "@/lib/flow/agent/service"
import { getLotDSettings } from "@/lib/notifications/settings-store"
import { REVIEW_OFFSET_CHOICES } from "@/lib/notifications/schedule"
import { AgentSettingsScreen } from "@/components/flow/agent-settings"
import { GapCard } from "@/components/flow/daily-brief"
import { getGapView } from "@/lib/flow/gaps/run"
import { GAP_MAX_CHOICES, GAP_PER_WEEK_CHOICES } from "@/lib/flow/gaps/rules"
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadEngineJournal } from "@/lib/flow/engine/store"
import { rhythmDiscountCents } from "@/lib/flow/engine/rhythm"
import { rhythmMessage } from "@/lib/flow/automation/messages"
import { formatEuros, todayInTz } from "@/lib/flow/automation/rules"
import { getConsoPack } from "@/lib/flow/pack"
import { isConsoEnabled } from "@/lib/flow/conso-store"
import { PRODUCTS_FEATURE } from "@/lib/flow/store"
import { getFlowTipsPack } from "@/lib/flow/packs"
import { tipsSetting as tipsSettingOf } from "@/lib/flow/tips/service"
import { TipsSetting } from "@/components/flow/tips-setting"

export const metadata: Metadata = { title: "Ce que Flow fait pour moi" }
export const dynamic = "force-dynamic"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const KNOB_OF: Partial<Record<AutomationKey, KnobKey>> = { prospecting: "perDay", followups: "idleMonths", weather: "slots", instagram: "postDay", plan: "planHour" }
/** L153 — ordre de l'aperçu : les automatisations clients d'abord. */
const ORDER: AutomationKey[] = ["followups", "weather", "reviews", "prospecting", "instagram", "plan"]
const STATUS: Record<string, string> = { pending: "en attente", sending: "envoi en cours", sent: "envoyé", failed: "échec", dismissed: "annulé" }

/** L137 — réglages de Flow (gérant seulement). `companyId` : session uniquement. */
export default async function FlowSettingsPage() {
  const { tenant, isSuperAdmin } = await requireCompanyMember(MANAGERS)
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) notFound()
  const companyId = tenant.id
  const title = <h1 className="text-2xl font-bold tracking-tight text-foreground">Ce que Flow fait pour moi</h1>
  if (!(await flowSchemaReady()) || !(await agentSchemaReady())) {
    return (
      <div className="mx-auto max-w-2xl">
        {title}
        <p className="mt-4 text-base text-muted-foreground">Bientôt disponible.</p>
      </div>
    )
  }

  const [settings, lotD, services, company, outreach, followups] = await Promise.all([
    loadSettings(companyId),
    getLotDSettings(companyId),
    listServiceFollowups(companyId),
    getFlowCompany(companyId),
    listOutreach(companyId),
    recentFollowups(companyId),
  ])
  const plan = await currentPlan(companyId, new Date(), company?.timezone).catch(() => null)
  const noPlan = settings.modes.prospecting !== "off" && plan?.status !== "validated"
  const canProducts = await canUseFeature(companyId, PRODUCTS_FEATURE)
  const productsOn = canProducts ? await isConsoEnabled(companyId) : true
  const tipsPack = getFlowTipsPack()
  const tipsSetting = await tipsSettingOf(companyId)
  // L152 : droit `flow` vérifié côté serveur ; la carte « jours creux » vit aussi sur cet écran.
  const gapView = !isSuperAdmin && (await canUseFeature(companyId, "flow")) ?await getGapView(companyId) : null
  const pack = getAgentPack()
  const examples = automationExamples({ business: company?.name ?? "", city: company?.city ?? null, serviceName: services[0]?.name ?? "prestation" })
  // L153 — la même ligne pour chaque automatisation, avec ses limites ; un seul journal.
  const tz = company?.timezone || "Europe/Paris"
  const journal = await loadEngineJournal(companyId, tz, new Date(), { rhythm: settings.rhythmAuto, weather: settings.modes.weather === "auto" })
  const hours = "9 h - 19 h"
  // La réduction et le message de la relance au rythme sont montrés AVANT l'accord d'envoi.
  const price = services[0]?.priceCents ?? 0
  const discount = await rhythmDiscountCents(companyId, new Date(), todayInTz(new Date(), tz)).catch(() => 0)
  const rhythmExample = rhythmMessage({
    name: "Julie",
    companyName: company?.name ?? "",
    serviceName: services[0]?.name ?? "prestation",
    vehicleLabel: "",
    dayLabel: "jeudi",
    times: ["10:00", "14:00"],
    price: discount > 0 && discount < price ? { priceCents: price, finalCents: price - discount } : null,
    bookingUrl: "votre lien de réservation",
    unsubscribeUrl: "lien de désinscription",
  }).text
  const off = discount > 0 ? ` · avec votre réduction de jours creux de ${formatEuros(discount)}` : ""
  const limits: Partial<Record<AutomationKey, string>> = {
    followups: `Au rythme du client : ${settings.knobs.rhythmPerWeek} par semaine au plus · 1 par client par mois · ${hours}${off}`,
    weather: `1 message par rendez-vous · ${hours}`,
    reviews: `Demande d'avis · 1 par client tous les 90 jours · ${hours}`,
  }
  const gapRow = gapView
    ? {
        key: "gaps",
        label: "Jours creux",
        sentence: "Quand un jour reste à moitié vide, vos clients habituels reçoivent leur prestation habituelle à prix réduit.",
        limits: `${gapView.settings.perWeek} offre${gapView.settings.perWeek > 1 ? "s" : ""} par semaine · 1 par client par mois · ${hours}`,
        mode: gapView.settings.mode,
        knobLabel: "Offres par semaine, au plus",
        knob: gapView.settings.perWeek,
        options: GAP_PER_WEEK_CHOICES.map((value) => ({ value, label: String(value) })),
        example: { text: gapView.proposal?.example ?? "" },
        note: null,
      }
    : null
  const productsChoice = canProducts ? (await agentGate(companyId)).chosen : {}
  const productsRow = canProducts
    ? {
        key: "products",
        label: "Produits",
        sentence: getConsoPack().CONSO_TEXTS.settingSentence,
        limits: "Surconsommation et stock bas · Flow vous prévient",
        mode: !productsOn ? "off" : (productsChoice as Record<string, string>).products === "auto" ? "auto" : "ask",
        knobLabel: "",
        knob: 0,
        options: [],
        example: { text: "" },
        note: "Flow vous prévient seulement : rien n'est commandé.",
      }
    : null

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {title}
      <AgentSettingsScreen
        paused={settings.paused}
        choices={[...getAutomationPack().followupChoices]}
        services={services.map((s) => ({ id: s.id, name: s.name, months: s.months }))}
        journal={journal}
        rows={[...(gapRow ? [gapRow] : []), ...ORDER.map((key) => {
          const row = pack.rows[key]
          const knob = KNOB_OF[key]
          const values: readonly number[] = knob ? KNOB_CHOICES[knob] : REVIEW_OFFSET_CHOICES
          return {
            key,
            label: row.label,
            sentence: row.sentence,
            mode: settings.modes[key],
            knobLabel: row.knobLabel,
            knob: knob ? settings.knobs[knob] : lotD.reviewRequestOffsetHours,
            options: values.map((value) => ({ value, label: row.knobOption(value) })),
            example: key === "followups" ? { ...examples[key], text: `${examples[key].text}\n\nRelance au rythme du client :\n${rhythmExample}` } : examples[key],
            soon: key === "prospecting" && !outreachDomain(),
            note:
              key === "prospecting" && outreachDomain() && noPlan
                  ? "Aucun plan de la semaine validé : Flow ne prépare pas de nouveaux e-mails tant que vous n'avez pas validé le plan."
                  : key === "followups" && settings.modes.followups === "auto" && !settings.rhythmAuto
                    ? "La relance au rythme du client attend votre accord : touchez « Enregistrer » pour qu'elle parte seule."
                    : null,
            limits: limits[key],
            confirm: key === "followups" && settings.modes.followups === "auto" && !settings.rhythmAuto,
            extra:
              key === "followups"
                ? {
                    key: "rhythmPerWeek",
                    label: "Relances au rythme, par semaine",
                    value: settings.knobs.rhythmPerWeek,
                    options: KNOB_CHOICES.rhythmPerWeek.map((value) => ({ value, label: String(value) })),
                  }
                : undefined,
          }
        }).flatMap((r) => (r.key === "reviews" && productsRow ? [r, productsRow] : [r]))]}
        followups={followups.map((f) => ({
          id: f.id,
          name: f.name,
          date: f.sentAt.toLocaleDateString("fr-FR", { timeZone: company?.timezone || "Europe/Paris" }),
        }))}
        sent={outreach.slice(0, 50).map((o) => ({
          id: o.id,
          name: o.name,
          email: o.email,
          status: `${o.step === 2 ? "relance, " : ""}${STATUS[o.status] ?? o.status}`,
          replied: o.repliedAt !== null,
        }))}
      >
        {gapView ? <GapCard view={gapView} maxChoices={GAP_MAX_CHOICES} perWeekChoices={GAP_PER_WEEK_CHOICES} hideJournal /> : null}
      </AgentSettingsScreen>
      {tipsPack && tipsSetting.ready ? <TipsSetting enabled={tipsSetting.enabled} label={tipsPack.texts.settingLabel} sentence={tipsPack.texts.settingSentence} /> : null}
      {(await canUseFeature(companyId, AUTOMATIONS_FEATURE).catch(() => false)) ? (
        <Link href="/admin/flow/relances" className="rounded-2xl border border-border bg-card p-4 text-base font-semibold text-foreground">
          Relances automatiques : entretien, devis, clients inactifs, remerciement
        </Link>
      ) : null}
    </div>
  )
}
