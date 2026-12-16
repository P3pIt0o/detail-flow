"use client"

import { useState, useTransition } from "react"
import { ExternalLink, Link2, Check, AlertCircle } from "lucide-react"
import { resetOwnerPasswordAction, setPublicationFlagAction } from "@/app/super-admin/actions"
import { Switch } from "@/components/ui/switch"
import { AccessRecap, buildShareBlock, copyToClipboard, type AccessInfo } from "@/components/super-admin/access-recap"
import { CompanyRowActions } from "@/components/super-admin/company-row-actions"
import { LicensePanel } from "@/components/super-admin/license-panel"
import { tenantAdminUrl, marketingOrigin } from "@/lib/tenant-shared"
import { isBookingLinkAccessible } from "@/lib/company/publication-shared"
import { PLAN_META } from "@/lib/licensing/registry"
import type { LicensePlan } from "@/lib/licensing/types"
import { listRegisteredCustomSites } from "@/lib/custom-sites/meta"
import { resolveTenantPublicPresentation } from "@/lib/super-admin/public-presentation"
import { attentionMessage, cardPublicUrl, companyInitials, contactHref, isCreatedToday, isLifetimeCompany, publicPageUrl } from "@/lib/super-admin/company-filters"

export type CompanyCardData = {
  id: number
  name: string
  slug: string
  status: string
  betaStartedAt: Date | null
  betaEndsAt: Date | null
  createdAt: Date
  ownerEmail: string | null
  phone?: string | null
  bookingCount: number
  ownerActivated: boolean
  licensePlan: string | null
  licenseGeneration: string | null
  billingMode: string | null
  subscriptionStatus: string | null
  serviceCount: number
  customSiteKey: string | null
  customSitePublished: boolean
  bookingLinkEnabled: boolean
  /** Parcours persisté (source de vérité du produit) ou null (legacy). */
  onboardingIntent: string | null
}

const STATUS_LABELS: Record<string, string> = {
  BETA: "Beta",
  ACTIVE: "Active",
  SUSPENDED: "Suspendue",
  ARCHIVED: "Archivée",
}

function statusClasses(status: string, expired: boolean): string {
  if (expired) return "bg-destructive/10 text-destructive"
  switch (status) {
    case "ACTIVE":
      return "bg-primary/10 text-primary"
    case "BETA":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400"
    case "SUSPENDED":
      return "bg-destructive/10 text-destructive"
    default:
      return "bg-muted text-muted-foreground"
  }
}

function fmtDate(d: Date | null): string {
  return d ? new Date(d).toLocaleDateString("fr-FR") : "—"
}

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"

/** Interrupteurs de publication seuls : le seul lien affiché reste celui de la carte. */
function PublicationSwitches({ company }: { company: CompanyCardData }) {
  const [pending, startTransition] = useTransition()
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  function toggle(key: "customSitePublished" | "bookingLinkEnabled", value: boolean) {
    startTransition(async () => {
      const res = await setPublicationFlagAction(company.id, key, value)
      setFeedback(res.ok ? { ok: true, text: res.message ?? "Enregistré." } : { ok: false, text: res.error })
    })
  }

  const row = (key: "customSitePublished" | "bookingLinkEnabled", label: string) => (
    <div className="flex items-center justify-between gap-3">
      <p className="font-medium text-foreground">{label}</p>
      <Switch checked={company[key]} disabled={pending} onCheckedChange={(v) => toggle(key, v)} aria-label={label} />
    </div>
  )

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-3 text-sm">
      {row("bookingLinkEnabled", "Lien de réservation actif")}
      {company.customSiteKey != null && row("customSitePublished", "Site personnalisé publié")}
      {feedback && !pending && (
        <p role={feedback.ok ? "status" : "alert"} className={`text-xs ${feedback.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {feedback.text}
        </p>
      )}
    </div>
  )
}

/**
 * Carte compacte d'une entreprise (super-admin) : tient dans la largeur d'un
 * téléphone. Actions principales visibles, le reste dans le menu « ⋯ ».
 * `now` vient du serveur (évite tout écart d'affichage à l'hydratation).
 */
export function CompanyCard({ company, rootDomain, now, onFiche }: { company: CompanyCardData; rootDomain: string | null; now: number; onFiche?: boolean }) {
  const [tempPassword, setTempPassword] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [accessCopied, setAccessCopied] = useState(false)
  const [resetting, startTransition] = useTransition()

  const expired = company.status === "BETA" && company.betaEndsAt != null && new Date(company.betaEndsAt).getTime() < now

  // Présentation publique CONTEXTUELLE (source de vérité : onboardingIntent).
  const presentation = resolveTenantPublicPresentation({
    slug: company.slug,
    onboardingIntent: company.onboardingIntent,
    customSiteKey: company.customSiteKey,
    rootDomain: rootDomain ?? undefined,
  })
  // Décision de Clément (09/12) : le lien affiché et copié est /r/<slug>.
  const shortLink = publicPageUrl(company.slug, marketingOrigin(rootDomain ?? undefined))
  // /r ne dépend pas du réglage « Lien de réservation actif » (réservé à /book) :
  // seules les entreprises suspendues ou archivées n'ont pas ce lien.
  const linkOpen = isBookingLinkAccessible(company.status, { ...company, bookingLinkEnabled: true })
  const publicUrl = cardPublicUrl(presentation.publicUrl, shortLink, linkOpen)
  const adminUrl = tenantAdminUrl(company.slug, rootDomain ?? undefined)

  const info: AccessInfo = {
    companyName: company.name,
    slug: company.slug,
    // Bloc d'accès : un compte avec un site garde l'adresse de son site.
    publicUrl: presentation.kind === "reservation" ? publicUrl : presentation.publicUrl,
    publicLabel: presentation.linkLabel,
    adminUrl,
    ownerEmail: company.ownerEmail ?? "—",
    tempPassword,
  }

  const message = contactHref(company.ownerEmail, company.name, company.phone)
  const alert = attentionMessage(company, now)

  function resetPassword() {
    if (resetting) return
    if (!window.confirm("Générer un nouveau mot de passe provisoire ? L'ancien ne fonctionnera plus.")) return
    setError(null)
    setDetailsOpen(true)
    startTransition(async () => {
      const res = await resetOwnerPasswordAction(company.id)
      if (res.ok) setTempPassword(res.tempPassword)
      else setError(res.error)
    })
  }

  async function copyLink() {
    const absolute = publicUrl.startsWith("http") ? publicUrl : `${window.location.origin}${publicUrl}`
    if (!(await copyToClipboard(absolute))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  async function copyAccess() {
    if (!(await copyToClipboard(buildShareBlock(info)))) return
    setAccessCopied(true)
    setTimeout(() => setAccessCopied(false), 1500)
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary"
          aria-hidden="true"
        >
          {companyInitials(company.name)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-foreground">{company.name}</h3>
          <p className="truncate font-mono text-xs text-muted-foreground">{company.slug}</p>
        </div>
        <CompanyRowActions
          companyId={company.id}
          companyName={company.name}
          status={company.status}
          customSiteKey={company.customSiteKey}
          customSiteOptions={listRegisteredCustomSites()}
          quick={{
            onCopyAccess: copyAccess,
            publicUrl,
            onOpenLicense: () => setDetailsOpen(true),
            onResetPassword: resetPassword,
          }}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {isCreatedToday(company, now) && <span className={`${chip} bg-primary text-primary-foreground`}>Nouveau aujourd&apos;hui</span>}
        {company.status !== "ACTIVE" && (
          <span className={`${chip} ${statusClasses(company.status, expired)}`}>
            {expired ? "Beta expirée" : (STATUS_LABELS[company.status] ?? company.status)}
          </span>
        )}
        <span className={`${chip} ${company.ownerActivated ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
          {company.ownerActivated ? "Compte activé" : "Jamais connecté"}
        </span>
        {company.licensePlan && (
          <span className={`${chip} bg-muted text-foreground`}>
            {PLAN_META[company.licensePlan as LicensePlan]?.label ?? company.licensePlan}
          </span>
        )}
        {isLifetimeCompany(company) && <span className={`${chip} bg-muted text-foreground`}>Lifetime</span>}
      </div>

      <div className="grid grid-cols-3 gap-2 text-sm">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Créée le</p>
          <p className="truncate font-medium text-foreground">{fmtDate(company.createdAt)}</p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Réservations</p>
          <p className="font-medium text-foreground">{company.bookingCount}</p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Site public</p>
          <p className="truncate font-medium text-foreground">{presentation.siteLabel}</p>
        </div>
      </div>

      {alert && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300" role="status">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{alert}</span>
        </p>
      )}

      {error && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {accessCopied && (
        <p className="text-sm text-muted-foreground" role="status">
          Accès copiés
        </p>
      )}

      {/* L168 : la fiche client a déjà « Ouvrir son admin » et « Lui écrire » en haut. */}
      {!onFiche && alert && message && (
        <a
          href={message}
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90"
        >
          Envoyer un message
        </a>
      )}

      <div className={`grid gap-2 ${onFiche ? "" : "grid-cols-2"}`}>
        {!onFiche && (
          <a
            href={adminUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${
              alert && message ? "border border-border text-foreground hover:bg-muted" : "bg-primary text-primary-foreground hover:opacity-90"
            }`}
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            Ouvrir son admin
          </a>
        )}
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted"
        >
          {copied ? <Check className="size-4 text-primary" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
          {copied ? "Lien copié" : "Copier le lien"}
        </button>
      </div>

      {/* Ouvert depuis le menu « ⋯ » : publication, licence et accès. */}
      {detailsOpen && (
        <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Publication, licence et accès</p>
            <button type="button" onClick={() => setDetailsOpen(false)} className="text-sm font-medium text-primary">
              Fermer
            </button>
          </div>
          <PublicationSwitches company={company} />
          {/* Licence & droits (chargé à la demande) */}
          <LicensePanel companyId={company.id} licensePlan={company.licensePlan} licenseGeneration={company.licenseGeneration} />
          <AccessRecap info={info} />
        </div>
      )}
    </div>
  )
}
