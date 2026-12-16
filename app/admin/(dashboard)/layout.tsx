import type React from "react"
import { requireCompanyMember } from "@/lib/admin"
import { ALL_ROLES } from "@/lib/team/permissions"
import { AdminShell } from "@/components/admin/admin-shell"
import { buildEmployeeMainNav, buildMainNav, buildPlusGroups, canExportData, showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { hasEmployees } from "@/lib/team/invitations"
import { getFlowProfile } from "@/lib/flow/server"
import { resolvePublicLink } from "@/lib/admin/public-link"
import { getCustomSiteAdminProfile } from "@/lib/admin/custom-site-admin-profile"
import { resolveDashboardIntent } from "@/lib/onboarding/intent"
import { getSupportContacts, siteConfig } from "@/config/site"
import {
  buildWidgetPrimaryAction,
  resolveDashboardPrimaryMode,
  resolveSiteLinkUrl,
  type WidgetPrimaryAction,
} from "@/lib/admin/primary-action"
import { getPublicationFlags } from "@/lib/company/publication"
import { getBookingDistributionMode } from "@/lib/company/booking-distribution"
import { isBookingLinkAccessible } from "@/lib/company/publication-shared"
import { buildEmbedScriptSnippet } from "@/lib/embed/snippet"
import { getVapidPublicKey } from "@/lib/push/web-push"
import { isCompanyMember } from "@/lib/push/store"
import { hasVisibleOffers } from "@/lib/shop/store"
import { shopToday } from "@/lib/shop/types"
import { LaunchOfferDialog } from "@/components/admin/launch-offer-dialog"
import { loadAllInOfferDisplay } from "@/lib/billing/saas-admin"
import type { SubscriptionCheckoutStripeClient } from "@/lib/billing/subscription-checkout"
import { getStripe } from "@/lib/payments/stripe-client"
import { buildLaunchOfferFromDisplay, shouldShowLaunchOffer } from "@/lib/billing/launch-offer"
import type { LaunchOfferView } from "@/lib/billing/launch-offer"
import { findLaunchOfferCompany, isLaunchOfferDismissed } from "@/lib/billing/launch-offer-store"
import { createPgSubscriptionStore } from "@/lib/billing/subscription-server"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { recordAdminVisit } from "@/lib/relances/store"
import { isLaunchPeriod } from "@/lib/pricing/plans"

export const metadata = {
  title: "Espace pro",
  robots: { index: false, follow: false },
}

/**
 * Layout protégé du dashboard.
 * requireAdmin() redirige vers /admin/login si aucune session valide.
 * Les pages /admin/login et /admin/setup sont hors de ce groupe (non protégées).
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  // L93 : le Collaborateur entre ici (menu réduit) ; chaque page refuse par défaut s'il n'y est pas admis.
  const ctx = await requireCompanyMember(ALL_ROLES)
  const isEmployee = ctx.role === "EMPLOYEE" && !ctx.isSuperAdmin

  // Parcours résolu CÔTÉ SERVEUR : détermine l'entrée « web » du menu (Ma
  // réservation / Mon site / Page publique). customSiteKey non nul → null →
  // libellé « Page publique » historique (Spirit ACS, Rozan, Cleanyzer…).
  const onboardingIntent = resolveDashboardIntent({
    persisted: ctx.tenant.onboardingIntent,
    customSiteKey: ctx.tenant.customSiteKey,
  })

  // Entrées principales + rubriques de « Plus » — mêmes routes, mêmes règles
  // d'éligibilité (Spirit ACS, parcours web) : seule la présentation change.
  // Mode de distribution PERSISTÉ du tenant authentifié (jamais un slug client).
  const bookingDistributionMode = await getBookingDistributionMode(ctx.tenant.id)
  // L125 : Flow (droit vérifié côté serveur ; jamais pour Spirit ACS).
  const canFlow =
    showFlow({ customSiteKey: ctx.tenant.customSiteKey ?? null }) && (await canUseFeature(ctx.tenant.id, "flow"))
  const flowProfile = canFlow ? await getFlowProfile(ctx.tenant.id) : null
  const navOpts = {
    intent: onboardingIntent,
    customSiteKey: ctx.tenant.customSiteKey ?? null,
    bookingDistributionMode,
    canExport: canExportData(ctx),
    // L100 : droit lu côté serveur ; sans lui, « Campagnes pub » n'apparaît pas dans le menu.
    adCampaigns: await canUseFeature(ctx.tenant.id, "ad_campaigns"),
    flow: canFlow,
    // L111 : « Boutique » seulement s'il existe une offre visible (ne lève jamais : table absente → false).
    shop: await hasVisibleOffers(shopToday()),
    // L93 : « Équipe » avec le droit, ou tant qu'il reste un collaborateur à pouvoir retirer.
    team: (await canUseFeature(ctx.tenant.id, "team_members")) || (await hasEmployees(ctx.tenant.id)),
  }
  const mainNav = isEmployee ? buildEmployeeMainNav() : buildMainNav()
  const groups = isEmployee ? [] : buildPlusGroups(navOpts)

  // Meilleur lien PUBLIC réel (jamais d'URL technique) résolu côté serveur.
  const publicLink = resolvePublicLink({
    slug: ctx.tenant.slug,
    intent: onboardingIntent,
    customSiteKey: ctx.tenant.customSiteKey ?? null,
    status: ctx.tenant.status,
    rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
  })

  // Action principale : widget si bookingDistributionMode = "widget", sinon
  // comportement inchangé. Tout est résolu depuis le tenant serveur.
  let widgetAction: WidgetPrimaryAction | null = null
  // L102 : site sur mesure sans bouton de partage ; « Voir mon site » ouvre son
  // domaine, y compris en mode widget.
  const { hideShareActions } = getCustomSiteAdminProfile(ctx.tenant.customSiteKey)
  if (!hideShareActions && !isEmployee && resolveDashboardPrimaryMode(bookingDistributionMode) === "widget") {
    widgetAction = buildWidgetPrimaryAction({
      slug: ctx.tenant.slug,
      active: isBookingLinkAccessible(ctx.tenant.status, await getPublicationFlags(ctx.tenant.id)),
      scriptSnippet: buildEmbedScriptSnippet(ctx.tenant.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN),
      rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
    })
  }

  // L123 : un super-admin en assistance (non membre) ne s'abonne pas aux notifications.
  const canSubscribePush = !ctx.isSuperAdmin || (await isCompanyMember(ctx.tenant.id, ctx.user.id))

  // L168 : « dernière visite » (au plus une écriture par jour, jamais pour un super-admin ; ne lève jamais).
  if (!ctx.isSuperAdmin) await recordAdminVisit(ctx.tenant.id)

  // L158 : fenêtre « offre de lancement » (non abonnés, pendant le lancement, une seule fois). Ne lève jamais :
  // toute erreur de lecture est avalée pour ne pas casser l'espace admin.
  let launchOffer: LaunchOfferView | null = null
  try {
    const now = new Date()
    if (OFFRE_UNIQUE && isLaunchPeriod(now) && canSubscribePush && !isEmployee) {
      // Jamais une entreprise que le Checkout refuserait (abonnée, Lifetime, Fondateur).
      const company = await findLaunchOfferCompany(ctx.tenant.id, createPgSubscriptionStore())
      if (company) {
        const dismissed = await isLaunchOfferDismissed(ctx.tenant.id, ctx.user.id)
        // `company` n'est renvoyée que sans abonnement : `hasSubscription` est donc faux ici.
        if (shouldShowLaunchOffer({ now, singleOffer: OFFRE_UNIQUE, isMember: true, hasSubscription: false, dismissed })) {
          // Même éligibilité que le Checkout (règle L138) : jamais de prix promis qui ne serait pas facturé.
          const display = await loadAllInOfferDisplay(
            process.env,
            company,
            () => getStripe() as unknown as SubscriptionCheckoutStripeClient,
            now,
          )
          launchOffer = buildLaunchOfferFromDisplay(display)
        }
      }
    }
  } catch (error) {
    console.error("[offre-lancement] lecture impossible", error instanceof Error ? error.message : error)
  }

  return (
    <AdminShell
      widgetAction={widgetAction}
      brandName={siteConfig.brand.name}
      companyName={ctx.tenant.name || siteConfig.brand.name}
      adminName={ctx.user.name || ctx.user.email}
      isSuperAdmin={ctx.isSuperAdmin}
      mainNav={mainNav}
      groups={groups}
      hideShareActions={hideShareActions || isEmployee}
      pushPublicKey={getVapidPublicKey()}
      canSubscribePush={canSubscribePush && !isEmployee}
      flowHelp={
        canFlow && !isEmployee
          ? {
              spontaneous: flowProfile?.helpEnabled ?? true,
              companyName: ctx.tenant.name || "",
              support: getSupportContacts(),
            }
          : null
      }
      publicUrl={
        hideShareActions
          ? (publicLink?.url ?? null)
          : resolveSiteLinkUrl(bookingDistributionMode, publicLink?.url ?? null)
      }
    >
      {children}
      {launchOffer ? <LaunchOfferDialog offer={launchOffer} isOwner={ctx.role === "OWNER"} /> : null}
    </AdminShell>
  )
}
