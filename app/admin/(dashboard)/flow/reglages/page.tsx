import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { outreachDomain } from "@/lib/brand"
import { canUseFeature } from "@/lib/licensing/enforce"
import { withTenant } from "@/lib/tenant-link"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { buildClientPreviews, buildCheckinPreview } from "@/lib/flow/automation/previews"
import {
  flowSchemaReady,
  getFlowCompany,
  getFlowSettings,
  getFollowupOverrides,
  getOfferedSmsLeft,
  listServiceFollowups,
} from "@/lib/flow/automation/store"
import { gapMessage, rhythmMessage } from "@/lib/flow/automation/messages"
import { formatEuros } from "@/lib/flow/automation/rules"
import { automationExamples } from "@/lib/flow/agent/examples"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { KNOB_CHOICES, type KnobKey } from "@/lib/flow/agent/settings"
import { agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { listOutreach } from "@/lib/flow/agent/outreach"
import { currentPlan, loadSettings, recentFollowups } from "@/lib/flow/agent/service"
import { getLotDSettings } from "@/lib/notifications/settings-store"
import { REVIEW_OFFSET_CHOICES } from "@/lib/notifications/schedule"
import { automationSchemaReady, getRules } from "@/lib/automations/store"
import { AUTOMATION_TYPES, DEFAULT_BODIES, DELAY_CHOICES, effectiveDelay, type AutomationType } from "@/lib/automations/rules"
import { getGapView } from "@/lib/flow/gaps/run"
import { GAP_MAX_CHOICES, GAP_PER_WEEK_CHOICES } from "@/lib/flow/gaps/rules"
import { configuredRhythmCents } from "@/lib/flow/engine/rhythm"
import { PRODUCTS_FEATURE } from "@/lib/flow/store"
import { LINE_KEYS } from "@/lib/flow/lines"
import { loadLines } from "@/lib/flow/lines-store"
import {
  eachModeAvailable,
  flowSchemaReady as callsReady,
  getFlowSettings as getCallSettings,
  ownerSmsReady,
} from "@/lib/flow/calls-store"
import { ownerMobile } from "@/lib/flow/calls"
import { getVoiceProvider } from "@/lib/flow/voice"
import { getFlowPack } from "@/lib/flow/pack"
import { getFlowProfile } from "@/lib/flow/server"
import { loadDailyView } from "@/lib/flow/daily/service"
import { getFlowGuide, getFlowTipsPack } from "@/lib/flow/packs"
import { tipsSetting as tipsSettingOf } from "@/lib/flow/tips/service"
import { AutomationsScreen, type AutomationView } from "@/components/admin/automations/automations-screen"
import { AutomationSettings } from "@/components/flow/automation-settings"
import { FlowCallSettings } from "@/components/flow/call-settings"
import { DailySettingsRow, GapCard } from "@/components/flow/daily-brief"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowTabs } from "@/components/flow/flow-tabs"
import { TipsSetting } from "@/components/flow/tips-setting"
import {
  SentLists,
  ServiceDelays,
  SettingsLines,
  SettingsLink,
  WeeklyGoalSetting,
  type Knob,
  type LineExtra,
} from "@/components/flow/settings-view"

export const metadata: Metadata = { title: "Réglages de Flow" }
export const dynamic = "force-dynamic"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const STATUS: Record<string, string> = { pending: "en attente", sending: "envoi en cours", sent: "envoyé", failed: "échec", dismissed: "annulé" }
const HOURS = "9 h - 19 h"
const shell = "mx-auto flex w-full max-w-2xl flex-col gap-6"

/** L156 — Flow, onglet « Réglages » (gérant seulement). `companyId` : session uniquement. */
export default async function FlowSettingsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember(MANAGERS)
  const company = ctx.tenant
  const tenant = (await searchParams).tenant ?? null
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()
  const companyId = company.id
  const tabs = <FlowTabs active="settings" tenant={tenant} />
  if (!(await canUseFeature(companyId, "flow"))) {
    return (
      <div className={shell}>
        {tabs}
        <p className="text-base text-muted-foreground">Flow n&apos;est pas disponible avec votre formule.</p>
      </div>
    )
  }

  const pro = (await flowSchemaReady()) ? await getFlowCompany(companyId) : null
  const services = pro ? await listServiceFollowups(companyId) : []
  const choices = [...getAutomationPack().followupChoices]

  // Tant que la migration L137 manque, les réglages L130 restent ici (rien de perdu).
  if (!pro || !(await agentSchemaReady())) {
    const chosen = pro ? await getFollowupOverrides(companyId) : new Map<number, number | null>()
    return (
      <div className={shell}>
        {tabs}
        {pro ? (
          <AutomationSettings
            initial={await getFlowSettings(companyId)}
            services={services.map((s) => ({
              id: s.id,
              name: s.name,
              months: s.months,
              proposed: !chosen.has(s.id) && getAutomationPack().defaultFollowupNeedsApproval(s.name),
            }))}
            previews={buildClientPreviews({ company: pro, serviceName: services.find((s) => s.months !== null)?.name })}
            choices={choices}
          />
        ) : (
          <p className="text-base text-muted-foreground">Bientôt disponible.</p>
        )}
      </div>
    )
  }

  const [view, settings, lotD, outreach, followups, advanced] = await Promise.all([
    loadLines(companyId),
    loadSettings(companyId),
    getLotDSettings(companyId),
    listOutreach(companyId),
    recentFollowups(companyId),
    automationSchemaReady(),
  ])
  const rules = advanced ? await getRules(companyId) : []
  const smsLeft = advanced && (await canUseFeature(companyId, "sms")) ? await getOfferedSmsLeft(companyId) : null
  const ruleViews: AutomationView[] = AUTOMATION_TYPES.map((type) => {
    const rule = rules.find((r) => r.type === type)
    return {
      type,
      enabled: rule?.enabled ?? false,
      delay: effectiveDelay(type, rule?.delay),
      delayChoices: [...DELAY_CHOICES[type]],
      body: rule?.body ?? DEFAULT_BODIES[type],
      customized: !!rule?.body,
      flowMessage: type === "maintenance" || type === "inactive" ? view.lines.followups.halves?.[type] : undefined,
    }
  })
  const editor = (types: AutomationType[], ownText?: "available" | "only_auto") => {
    const shown = ruleViews.filter((r) => types.includes(r.type))
    return advanced && shown.length ? (
      <AutomationsScreen key={shown.map((r) => `${r.type}:${r.body}`).join()} editorOnly ownText={ownText} smsLeft={smsLeft} rules={shown} choices={choices} services={[]} />
    ) : null
  }

  const pack = getAgentPack()
  const knob = (row: keyof typeof pack.rows, key: KnobKey): Knob => ({
    key: key as Knob["key"],
    label: pack.rows[row].knobLabel,
    value: settings.knobs[key],
    options: KNOB_CHOICES[key].map((value) => ({ value, label: pack.rows[row].knobOption(value) })),
  })
  const examples = automationExamples({ business: pro.name ?? "", city: pro.city ?? null, serviceName: services[0]?.name ?? "prestation" })
  // L152 : la carte lit ses propres réglages ; jamais en assistance.
  const gapView = ctx.isSuperAdmin ? null : await getGapView(companyId)
  const plan = await currentPlan(companyId, new Date(), pro.timezone).catch(() => null)
  const noPlan = view.lines.prospecting.state !== "off" && plan?.status !== "validated"
  const canProducts = await canUseFeature(companyId, PRODUCTS_FEATURE)

  // L153 — la réduction et le message de la relance au rythme sont montrés AVANT l'accord d'envoi.
  const price = services[0]?.priceCents ?? 0
  const discount = await configuredRhythmCents(companyId).catch(() => 0)
  const replaced = !view.lines.quote.locked && ruleViews.some((r) => r.type === "maintenance" && r.enabled)
  // Pas d'accord, ou réduction apparue ou augmentée depuis : pas d'envoi automatique avant « Autoriser ».
  const rhythmWaits = !replaced && settings.modes.followups === "auto" && (!settings.rhythmAuto || discount > (settings.rhythmCents ?? 0))
  const off = discount > 0 ? ` · avec votre réduction de jours creux de ${formatEuros(discount)}` : ""
  const sample = { name: "Julie", companyName: pro.name ?? "", vehicleLabel: "", dayLabel: "jeudi", times: ["10:00", "14:00"], bookingUrl: "votre lien de réservation", unsubscribeUrl: "lien de désinscription" }
  const rhythmExample = rhythmMessage({
    ...sample,
    serviceName: services[0]?.name ?? "prestation",
    price: discount > 0 && discount < price ? { priceCents: price, finalCents: price - discount } : null,
  }).text
  // Jours creux : message et réduction montrés même sans proposition (jamais d'offre à 0 €).
  const gapMax = gapView?.settings.maxCents ?? 0
  const gapService = services.find((s) => s.priceCents > gapMax)
  const gapExample =
    gapView?.proposal?.example ??
    (gapView && gapService
      ? gapMessage({ ...sample, serviceName: gapService.name, priceCents: gapService.priceCents, finalCents: gapService.priceCents - gapMax }).text
      : null)

  const extras: Partial<Record<(typeof LINE_KEYS)[number], LineExtra>> = {
    followups: {
      knob: knob("followups", "idleMonths"),
      example: { ...examples.followups, text: `${examples.followups.text}\n\nRelance au rythme du client :\n${rhythmExample}` },
      confirm: rhythmWaits ? `La relance au rythme du client attend votre accord.${discount > 0 ? ` Elle peut inclure votre réduction de jours creux de ${formatEuros(discount)}.` : ""}` : null,
      below: {
        knob: {
          key: "rhythmPerWeek",
          label: "Relances au rythme, par semaine",
          value: settings.knobs.rhythmPerWeek,
          options: KNOB_CHOICES.rhythmPerWeek.map((value) => ({ value, label: String(value) })),
        },
        limits: replaced
          ? "Votre relance automatique d'entretien remplace la relance au rythme du client."
          : `1 par client par mois · ${HOURS}${off}`,
      },
      node: (
        <>
          <ServiceDelays services={services.map((s) => ({ id: s.id, name: s.name, months: s.months }))} choices={choices} />
          {/* Textes personnels des relances : toujours à l'écran, activables quand la ligne envoie seule. */}
          {editor(
            ruleViews
              .filter((r) => (r.type === "maintenance" || r.type === "inactive") && (!view.lines.quote.locked || r.enabled || r.customized))
              .map((r) => r.type),
            view.lines.followups.state === "auto" ? "available" : "only_auto",
          )}
        </>
      ),
    },
    gaps: {
      limits: gapView
        ? `${gapView.settings.perWeek} offre${gapView.settings.perWeek > 1 ? "s" : ""} par semaine · 1 par client par mois · ${HOURS} · réduction de ${formatEuros(gapMax)}`
        : undefined,
      example: gapExample ? { text: gapExample } : undefined,
      node: gapView ? <GapCard view={gapView} maxChoices={GAP_MAX_CHOICES} perWeekChoices={GAP_PER_WEEK_CHOICES} settingsOnly /> : null,
    },
    reviews: {
      limits: `1 par client tous les 90 jours · ${HOURS}`,
      knob: {
        key: "review",
        label: pack.rows.reviews.knobLabel,
        value: lotD.reviewRequestOffsetHours,
        options: REVIEW_OFFSET_CHOICES.map((value) => ({ value, label: pack.rows.reviews.knobOption(value) })),
      },
      example: examples.reviews,
    },
    quote: { node: editor(["quote"]) },
    thanks: { node: editor(["thanks"]) },
    weather: { limits: `1 message par rendez-vous · ${HOURS}`, knob: knob("weather", "slots"), example: examples.weather },
    instagram: {
      knob: knob("instagram", "postDay"),
      example: examples.instagram,
      node: <SettingsLink href={withTenant("/admin/flow/instagram", tenant)}>Compte et publications Instagram</SettingsLink>,
    },
    stock: canProducts ? { limits: "Surconsommation et stock bas · Flow vous prévient", note: "Flow vous prévient seulement : rien n'est commandé." } : {},
    prospecting: {
      knob: knob("prospecting", "perDay"),
      example: examples.prospecting,
      note:
        outreachDomain() && noPlan
          ? "Aucun objectif de la semaine validé : Flow ne prépare pas de nouveaux e-mails tant que vous ne l'avez pas validé dans « Clients pros »."
          : null,
    },
  }

  // Autres réglages : ceux qui ne sont pas une ligne.
  const isOwner = ctx.isSuperAdmin || ctx.role === "OWNER"
  const calls =
    isOwner && (await callsReady())
      ? await Promise.all([getCallSettings(companyId), ownerSmsReady(companyId), eachModeAvailable()])
      : null
  const t = getFlowPack().calls
  const smsOnly = getVoiceProvider() == null
  // Jamais en assistance : charger le point du jour le créerait.
  const daily = ctx.isSuperAdmin
    ? null
    : await loadDailyView(companyId, { timezone: company.timezone, fallbackName: company.name ?? "", phone: company.phone })
  const tipsPack = getFlowTipsPack()
  const tips = await tipsSettingOf(companyId)

  return (
    <div className={shell}>
      {tabs}
      <SettingsLines
        lines={LINE_KEYS.map((k) => view.lines[k])}
        preset={view.preset}
        custom={view.custom}
        paused={view.paused}
        extras={extras}
      />
      <SentLists
        followups={followups.map((f) => ({
          id: f.id,
          name: f.name,
          date: f.sentAt.toLocaleDateString("fr-FR", { timeZone: pro.timezone || "Europe/Paris" }),
        }))}
        sent={outreach.slice(0, 50).map((o) => ({
          id: o.id,
          name: o.name,
          email: o.email,
          status: `${o.step === 2 ? "relance, " : ""}${STATUS[o.status] ?? o.status}`,
          replied: o.repliedAt !== null,
        }))}
      />
      <FlowPageView
        profile={await getFlowProfile(companyId)}
        dailySettings={
          daily?.memory.enabled ? (
            <DailySettingsRow enabled time={daily.memory.briefTime} sms={daily.memory.smsEnabled} smsPossible={daily.smsPossible} />
          ) : null
        }
        memoryHref={daily ? withTenant("/admin/flow/memoire", tenant) : null}
        practicesHref={ctx.isSuperAdmin ? null : withTenant("/admin/flow/bonnes-pratiques", tenant)}
        guideHref={ctx.isSuperAdmin ? null : withTenant("/admin/flow/guide", tenant)}
        guideLabel={getFlowGuide().texts.title}
      >
        <WeeklyGoalSetting
          label={pack.rows.plan.label}
          sentence={pack.rows.plan.sentence}
          mode={settings.modes.plan}
          knob={knob("plan", "planHour")}
        />
        {calls ? (
          <section className="flex flex-col gap-4">
            <header>
              <h2 className="text-base font-semibold text-foreground">{t.checkin.title}</h2>
              {calls[0].enabled && ownerMobile(company.phone) == null ? (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {t.checkin.noPhone}
                </p>
              ) : calls[0].enabled && !calls[1] ? (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {t.checkin.noSms}
                </p>
              ) : calls[0].enabled && smsOnly ? (
                <p className="mt-1 text-sm text-muted-foreground">{t.checkin.smsOnly}</p>
              ) : null}
            </header>
            <FlowCallSettings settings={calls[0]} eachAvailable={calls[2]} smsOnly={smsOnly} preview={buildCheckinPreview()} />
          </section>
        ) : isOwner ? (
          <p className="text-base text-muted-foreground">{t.settings.migrationPending}</p>
        ) : null}
        {tipsPack && tips.ready ? <TipsSetting enabled={tips.enabled} label={tipsPack.texts.settingLabel} sentence={tipsPack.texts.settingSentence} /> : null}
      </FlowPageView>
    </div>
  )
}
