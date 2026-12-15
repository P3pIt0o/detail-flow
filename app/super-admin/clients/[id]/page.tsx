import Link from "next/link"
import { notFound } from "next/navigation"
import { Check, ChevronLeft, Circle, ExternalLink, Mail } from "lucide-react"
import { requireSuperAdmin } from "@/lib/admin"
import { listCompanies, getCompanyDetail } from "@/lib/super-admin/queries"
import { loadRelanceData, loadSnapshots, relanceStore } from "@/lib/relances/store"
import { firstNameOf, nextRelance, shortDay } from "@/lib/relances/rules"
import { newsletterConfig } from "@/lib/newsletter/send"
import { canUseFeature } from "@/lib/licensing/enforce"
import { contactHref, isLifetimeCompany, isPaidCompany, publicPageUrl } from "@/lib/super-admin/company-filters"
import { marketingOrigin, tenantAdminUrl } from "@/lib/tenant-shared"
import { parisClock } from "@/lib/newsletter/campaign"
import { buttonVariants } from "@/components/ui/button"
import { CompanyCard } from "@/components/super-admin/company-card"
import { RelanceSwitch } from "@/components/super-admin/relance-switch"

export const dynamic = "force-dynamic"

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? null
const date = (d: Date) => new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })

export default async function FicheClient({ params }: { params: Promise<{ id: string }> }) {
  // Garde AVANT toute lecture : ni fiche ni historique sans super-admin.
  await requireSuperAdmin()
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) notFound()

  // shortcut: relit toute la liste pour une fiche ; une requête par entreprise au-delà de quelques centaines.
  const company = (await listCompanies()).find((c) => c.id === id)
  if (!company) notFound()
  const relanceData = await loadRelanceData(id)
  const [[snapshot], detail, canPayOnline, sendingEnabled] = await Promise.all([
    loadSnapshots(id, relanceData),
    getCompanyDetail(id),
    canUseFeature(id, "online_payments").catch(() => false),
    relanceStore.isSendingEnabled().then((on) => on && newsletterConfig().ready),
  ])
  if (!snapshot || !detail) notFound()

  const now = new Date()
  const account = relanceData.accounts.find((a) => a.companyId === id)
  const email = snapshot.ownerEmail ?? company.ownerEmail
  const firstName = firstNameOf(snapshot.ownerName)
  const message = contactHref(email, company.name, company.phone)
  const page = publicPageUrl(company.slug, marketingOrigin(ROOT_DOMAIN ?? undefined))
  const offer = isLifetimeCompany(company) ? "Lifetime" : isPaidCompany(company) ? "Payant" : "Gratuit"
  const next = nextRelance(snapshot, now)
  const steps: [string, boolean][] = [
    ["Compte activé", snapshot.activated],
    [snapshot.serviceCount === 0 && snapshot.bookingCount > 0 ? "Prestations" : `Prestations (${snapshot.serviceCount})`,snapshot.serviceCount > 0 || snapshot.bookingCount > 0],
    // Des réservations reçues valent « horaires faits », comme pour la relance.
    ["Horaires d'ouverture", snapshot.hoursDone || snapshot.bookingCount > 0],
    ["Première réservation", snapshot.bookingCount > 0],
    ...(canPayOnline
      ? ([["Paiement en ligne", detail.company.paymentsEnabled && detail.company.stripeChargesEnabled]] as [string, boolean][])
      : []),
  ]
  const link = "inline-flex min-h-11 items-center text-foreground underline underline-offset-4"

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Link href="/super-admin" className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden="true" /> Clients
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{company.name}</h1>
        {account?.fillRequestedAt && snapshot.serviceCount === 0 && (
          <p className="rounded-lg bg-primary/10 px-4 py-3 text-base font-semibold text-foreground" role="status">
            Demande : remplir ses prestations ({date(account.fillRequestedAt)})
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
          {firstName && <span>{firstName}</span>}
          {email && <a href={`mailto:${email}`} className={`${link} break-all`}>{email}</a>}
          {company.phone && <a href={`tel:${company.phone.replace(/[^\d+]/g, "")}`} className={link}>{company.phone}</a>}
          <span>créée le {date(company.createdAt)}</span>
          <span>{offer}</span>
          <a href={page} target="_blank" rel="noopener noreferrer" className={`${link} break-all`}>{page.replace(/^https:\/\//, "")}</a>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:flex">
        <a href={tenantAdminUrl(company.slug, ROOT_DOMAIN ?? undefined)} target="_blank" rel="noopener noreferrer" className={buttonVariants({ className: "min-h-11" })}>
          <ExternalLink className="size-4" aria-hidden="true" /> Ouvrir son admin
        </a>
        {message && (
          <a href={message} className={buttonVariants({ variant: "outline", className: "min-h-11" })}>
            <Mail className="size-4" aria-hidden="true" /> Lui écrire
          </a>
        )}
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">Où il en est</h2>
          <ul className="divide-y divide-border border-y border-border">
            {steps.map(([label, done]) => (
              <li key={label} className="flex min-h-11 items-center gap-3 text-base text-foreground">
                {done ? <Check className="size-5 text-primary" aria-hidden="true" /> : <Circle className="size-5 text-muted-foreground" aria-hidden="true" />}
                {label}
                <span className="sr-only">{done ? " : fait" : " : à faire"}</span>
              </li>
            ))}
            <li className="flex min-h-11 items-center text-base text-muted-foreground">
              Dernière visite : {snapshot.visitKnown ? date(snapshot.lastSeenAt) : snapshot.activated ? "inconnue" : "jamais"}
            </li>
          </ul>
        </section>

        <div className="flex min-w-0 flex-col gap-8">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">Relances automatiques</h2>
          {!relanceData.available ? (
            <p className="text-sm text-muted-foreground">Les relances ne sont pas encore installées : appliquez la migration.</p>
          ) : (
            <>
              <RelanceSwitch companyId={id} paused={snapshot.paused} />
              <p className="mt-2 text-base text-foreground">
                {snapshot.unsubscribed
                  ? "Adresse désinscrite : aucune relance ne partira."
                  : !sendingEnabled
                    ? "Envoi suspendu : aucune relance ne partira."
                    : next
                      ? `Prochaine relance : ${next.dayKey === parisClock(now).dayKey ? "aujourd'hui" : shortDay(next.dayKey)}`
                      : "Aucune relance prévue."}
              </p>
              {relanceData.sends.length > 0 && (
                <ul className="mt-2 divide-y divide-border border-y border-border">
                  {relanceData.sends.map((s) => (
                    <li key={s.id} className="py-3">
                      <p className="text-base text-foreground">{s.subject}</p>
                      <p className="text-sm text-muted-foreground">
                        {shortDay(s.dayKey)} · {s.status === "failed" ? "non envoyée" : s.status === "sending" ? "envoi non confirmé" : s.status === "complained" ? "signalée comme indésirable" : s.openedAt ? "envoyée, ouverte" : "envoyée"}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-foreground">Gestion</h2>
          <CompanyCard company={company} rootDomain={ROOT_DOMAIN} now={now.getTime()} onFiche />
        </section>
        </div>
      </div>
    </div>
  )
}
