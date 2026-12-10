import Link from "next/link"
import { Phone, Mail, MapPin } from "lucide-react"
import { siteConfig } from "@/config/site"
import { withTenant } from "@/lib/tenant-link"
import type { PublicContact } from "@/lib/public-contact"
import { Logo } from "./logo"
import { socialIconMap } from "@/components/icons/social-icons"
import { ReportProblemButton } from "@/components/report-problem-button"

type FooterProps = {
  /** Branding du tenant courant, transmis au logo et au copyright. */
  brandName?: string
  logoSrc?: string
  /** Slug du tenant courant : conserve ?tenant= sur les liens internes (aperçu). */
  tenantSlug?: string | null
  /** Coordonnées publiques réelles du tenant (jamais de données statiques). */
  contact?: PublicContact | null
  /**
   * Liens réseaux sociaux du tenant courant. Sur un site tenant, on utilise
   * exclusivement ces liens (jamais les liens statiques DetailFlow). Sur le
   * domaine racine (pas de tenant), on retombe sur siteConfig.social.
   */
  socialLinks?: Record<string, string> | null
  /** Court texte de présentation personnalisable (Paramètres > Site public). */
  footerText?: string
  /** Slogan personnalisable, affiché à la place du slogan par défaut si renseigné. */
  footerTagline?: string
  /** Affiche la signature discrète « Propulsé par DetailFlow » (opt-in par tenant). */
  showPoweredBy?: boolean
  /** L78 : lien « Blog » seulement s'il y a au moins un article publié. */
  showBlog?: boolean
}

export function Footer({
  brandName,
  logoSrc,
  tenantSlug = null,
  contact = null,
  socialLinks = null,
  footerText,
  footerTagline,
  showPoweredBy = false,
  showBlog = false,
}: FooterProps = {}) {
  const navItems: { href: string; label: string }[] = [...siteConfig.nav]
  if (showBlog) navItems.splice(Math.max(navItems.findIndex((i) => i.href === "/contact"), 0), 0, { href: "/blog", label: "Blog" })
  const year = new Date().getFullYear()
  // Site tenant → liens du tenant uniquement ; racine DetailFlow → liens statiques.
  const socialSource = socialLinks ?? (tenantSlug ? {} : siteConfig.social)
  const socials = Object.entries(socialSource).filter(([, url]) => Boolean(url))
  // Le slogan DetailFlow n'apparaît que hors contexte tenant.
  const tagline = footerTagline || (brandName || tenantSlug ? "" : siteConfig.brand.tagline)
  const displayName =brandName || siteConfig.brand.name

  return (
    <footer className="border-t border-border/60 bg-card/40">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          {/* Marque */}
          <div className="lg:col-span-1">
            <Logo brandName={brandName} logoSrc={logoSrc} href={withTenant("/", tenantSlug)} />
            {tagline && (
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">{tagline}</p>
            )}
            {footerText && (
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{footerText}</p>
            )}
            {socials.length > 0 && (
              <div className="mt-6 flex gap-3">
                {socials.map(([key, url]) => {
                  const Icon = socialIconMap[key as keyof typeof socialIconMap]
                  if (!Icon) return null
                  return (
                    <a
                      key={key}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={key}
                      className="flex size-9 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                    >
                      <Icon className="size-4" />
                    </a>
                  )
                })}
              </div>
            )}
          </div>

          {/* Navigation */}
          <nav aria-label="Pied de page — pages">
            <h2 className="text-sm font-semibold text-foreground">Navigation</h2>
            <ul className="mt-4 space-y-3">
              {navItems.map((item) => (
                <li key={item.href}>
                  <Link href={withTenant(item.href, tenantSlug)} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Légal */}
          <nav aria-label="Pied de page — informations légales">
            <h2 className="text-sm font-semibold text-foreground">Informations</h2>
            <ul className="mt-4 space-y-3">
              {siteConfig.legalNav.map((item) => (
                <li key={item.href}>
                  <Link href={withTenant(item.href, tenantSlug)} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Contact — coordonnées réelles du tenant uniquement */}
          <div>
            <h2 className="text-sm font-semibold text-foreground">Contact</h2>
            <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
              {contact?.phone && (
                <li>
                  <a href={`tel:${contact.phoneRaw ?? contact.phone}`} className="flex items-start gap-2 transition-colors hover:text-foreground">
                    <Phone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    {contact.phone}
                  </a>
                </li>
              )}
              {contact?.email && (
                <li>
                  <a href={`mailto:${contact.email}`} className="flex items-start gap-2 transition-colors hover:text-foreground">
                    <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    {contact.email}
                  </a>
                </li>
              )}
              {contact?.address && (
                <li className="flex items-start gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  {contact.address}
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border/60 pt-6 text-center text-sm text-muted-foreground sm:flex-row sm:text-left">
          <p>
            &copy; {year} {displayName}. Tous droits réservés.
          </p>
          <ReportProblemButton className="rounded-md border-none px-0 py-0 text-sm text-muted-foreground hover:bg-transparent hover:text-foreground" />
        </div>

        {showPoweredBy && (
          <p className="mt-6 text-center text-xs text-muted-foreground/70">
            Propulsé par{" "}
            <a
              href={siteConfig.seo.url}
              target="_blank"
              rel="noopener"
              className="font-semibold text-muted-foreground transition-colors hover:text-primary"
            >
              DetailFlow
            </a>
          </p>
        )}
      </div>
    </footer>
  )
}
