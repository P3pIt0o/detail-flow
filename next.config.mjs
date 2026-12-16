/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["@react-pdf/renderer", "pdf-lib"],
  /**
   * Factur-X : polices Lato et profil couleur lus sur disque au moment de la
   * génération (route PDF et envoi par e-mail depuis la page facture). On les
   * inclut explicitement dans les fonctions serveur concernées.
   */
  outputFileTracingIncludes: {
    "/api/factures/**": ["./public/facturx-assets/**"],
    "/admin/**": ["./public/facturx-assets/**", "./content/conseils/**"],
    /** L110 : bibliothèque du conseil du jour, lue sur disque (accueil et envoi du matin). */
    "/admin": ["./content/conseils/**"],
    "/api/cron/notifications": ["./content/conseils/**"],
    /** L178 : textes et polices des kits PDF, lus sur disque (route PDF et listes des kits). */
    "/api/formation/kits/**": ["./content/formation/**", "./public/facturx-assets/**"],
    "/marketing/formation": ["./content/formation/**"],
    "/marketing/formation/**": ["./content/formation/**"],
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  /**
   * Redirections 301 PERMANENTES — nettoyage SEO du regroupement Spirit ACS en
   * 6 familles. Les prestations « Entretien régulier » et « Moteur & échappement »
   * ne sont plus des pages autonomes : leur contenu a été fusionné dans la page
   * « Nettoyage intérieur & extérieur ». Chaque ancienne URL pointe DIRECTEMENT
   * vers sa destination finale (aucune chaîne de redirections). Next.js conserve
   * automatiquement la query string entrante (`?tenant=spirit-acs` en préversion).
   * Ces slugs n'ont jamais existé pour un autre tenant → redirection globale sûre.
   */
  /** Espace client abonnements : jamais en cache, jamais indexé, aucun Referer. */
  async headers() {
    const privateHeaders = [
      { key: "Cache-Control", value: "no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ]
    return [
      { source: "/abonnements/:path*", headers: privateHeaders },
      { source: "/abonnement-entretien/retour", headers: privateHeaders },
    ]
  },
  /**
   * L190 : sur la plateforme seulement, `/sitemap.xml` sert l'index (vitrine + pros).
   * `beforeFiles` : passe avant `app/sitemap.ts`. Les domaines des pros ne sont pas concernés.
   */
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/sitemap.xml",
          has: [{ type: "host", value: "(www\\.)?detailflow\\.fr" }],
          destination: "/sitemaps/index.xml",
        },
      ],
    }
  },
  async redirects() {
    return [
      {
        source: "/prestations/entretien-regulier",
        destination: "/prestations/nettoyage-automobile",
        permanent: true,
      },
      {
        source: "/prestations/nettoyage-moteur",
        destination: "/prestations/nettoyage-automobile",
        permanent: true,
      },
    ]
  },
}

export default nextConfig
