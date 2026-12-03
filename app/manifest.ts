import type { MetadataRoute } from "next"
import { BRAND_ASSETS } from "@/lib/brand"

/**
 * Manifest PWA de DetailFlow (V1 : application admin installable).
 *
 * - `start_url: /admin` réutilise l'auth existante : connecté → dashboard,
 *   déconnecté → redirection vers /admin/login (aucune logique dupliquée).
 * - `display: standalone` ouvre l'app sans barre de navigateur.
 * - Couleurs alignées sur l'identité sombre actuelle (#0a0a12).
 * - Icône maskable pour un rendu propre sur Android.
 *
 * L123 : raccourcis (Agenda, Nouveau client) ; notifications et page hors
 * connexion via `public/sw.js` (portée /admin). Manifest par tenant : plus tard.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DetailFlow",
    short_name: "DetailFlow",
    description:
      "Espace professionnel DetailFlow : réservations, planning, clients, devis et factures.",
    start_url: "/admin",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0a12",
    theme_color: "#0a0a12",
    lang: "fr",
    categories: ["business", "productivity"],
    icons: [
      { src: BRAND_ASSETS.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: BRAND_ASSETS.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: BRAND_ASSETS.iconMaskable512, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // L123 : appui long sur l'icône. Pas de « Nouveau RDV » : aucun écran de
    // création de rendez-vous n'existe dans l'admin.
    shortcuts: [
      {
        name: "Agenda",
        short_name: "Agenda",
        url: "/admin/calendrier",
        icons: [{ src: BRAND_ASSETS.icon192, sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Nouveau client",
        short_name: "Nouveau client",
        url: "/admin/clients/new",
        icons: [{ src: BRAND_ASSETS.icon192, sizes: "192x192", type: "image/png" }],
      },
    ],
  }
}
