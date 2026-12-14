import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { requireSuperAdmin } from "@/lib/admin"
import { dailyCap, MAX_PARTNER_OFFERS, nextSendLabel, parisClock } from "@/lib/newsletter/campaign"
import { renderNewsletter, ticketParts } from "@/lib/newsletter/template"
import { pickFreshNews } from "@/lib/newsletter/news"
import { buildAudience } from "@/lib/newsletter/recipients"
import { newsletterConfig } from "@/lib/newsletter/send"
import { ADVICE_PACK, adviceStock, adviceToItem, pickAdvice } from "@/lib/newsletter/conseils"
import {
  countSendDaysSoFar,
  listNewsletterJournal,
  listScheduledCampaigns,
  newsletterStore,
  readNewsletterSettings,
} from "@/lib/newsletter/store"
import { NewsletterPanel, type NewsletterPanelData } from "@/components/super-admin/newsletter-panel"

export const dynamic = "force-dynamic"

export default async function SuperAdminNewsletterPage() {
  await requireSuperAdmin()
  const config = newsletterConfig()
  const settings = await readNewsletterSettings()
  const now = new Date()

  let data: NewsletterPanelData = {
    migrationApplied: settings.available,
    configReady: config.ready,
    missing: config.missing,
    problems: config.problems,
    paused: settings.paused,
    pausedReason: settings.reason,
    nextSend: nextSendLabel(now, true),
    freshCount: pickFreshNews([]).shown.length,
    dailyCap: dailyCap(0),
    stats: null,
    journal: [],
    advice: { stock: adviceStock([]), next: null, nextSend: "mardi, 10 h" },
    scheduled: [],
  }

  if (settings.available) {
    try {
      const [audience, sentIds, journal, sendDays, adviceIds, scheduled] = await Promise.all([
        newsletterStore.loadAudience(),
        newsletterStore.listSentNewsIds(),
        listNewsletterJournal(),
        countSendDaysSoFar(),
        newsletterStore.listSentAdviceIds!(),
        listScheduledCampaigns(),
      ])
      const next = pickAdvice(adviceIds)
      // Aperçu complet du prochain ticket (vue d'un compte ayant tous les droits, désinscription factice).
      const offers = ((await newsletterStore.listPartnerOffers?.(parisClock(now).dayKey)) ?? [])
        .slice(0, MAX_PARTNER_OFFERS)
        .map((o) => ({ block: "partner" as const, title: o.name, body: o.partnerName, code: o.promoCode, href: o.url }))
      const fresh = pickFreshNews(sentIds).shown
      const parts = ticketParts(fresh)
      const preview =
        next || fresh.length
          ? parts.map(
              (items, i) =>
                renderNewsletter({
                  items,
                  kind: "account",
                  source: null,
                  unsubscribeUrl: "#",
                  companyName: "Votre entreprise",
                  part: { index: i + 1, total: parts.length },
                  advice: next ? adviceToItem(next) : null,
                  offers,
                }).html,
            )
          : []
      const { recipients, stats } = buildAudience(audience)
      const journalWithPending = await Promise.all(
        journal.map(async (j) => {
          if (j.status !== "sending") return { ...j, pending: 0 }
          const done = await newsletterStore.listCampaignEmails(j.id)
          return { ...j, pending: recipients.filter((r) => !done.has(r.email)).length }
        }),
      )
      data = {
        ...data,
        freshCount: pickFreshNews(sentIds).shown.length,
        nextSend: nextSendLabel(now, sentIds.length === 0),
        dailyCap: dailyCap(sendDays),
        stats,
        journal: journalWithPending,
        advice: {
          stock: adviceStock(adviceIds),
          next: next ? { id: next.id, titre: next.titre } : null,
          nextSend: "mardi, 10 h",
          preview,
          toReview: ADVICE_PACK.filter((a) => !a.valide),
        },
        today: parisClock(now).dayKey,
        scheduled,
      }
    } catch {
      data = { ...data, migrationApplied: false }
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link
          href="/super-admin"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Retour au tableau de bord
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">Nouveautés par e-mail</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Chaque mardi à 10 h (Paris), aux comptes puis aux prospects ; premier envoi le jour de l&apos;activation (avant 21 h).
          Un seul ticket par semaine : le conseil de la semaine puis les nouveautés, même sans nouveauté. Au plus deux e-mails
          collectifs par semaine et par adresse.{config.prospectsNote ? ` ${config.prospectsNote}` : ""}
        </p>
      </div>
      <NewsletterPanel data={data} />
    </div>
  )
}
