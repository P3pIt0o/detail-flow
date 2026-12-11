"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

const STORAGE_KEY = "df_vid"

/** Identifiant anonyme de navigateur, stable ~1 an. Aucune donnée personnelle. */
function getVisitorId(): string {
  try {
    let id = localStorage.getItem(STORAGE_KEY)
    if (!id) {
      id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`
      localStorage.setItem(STORAGE_KEY, id)
    }
    return id
  } catch {
    return ""
  }
}

/**
 * Tracker léger des pages publiques tenant. Monté UNIQUEMENT dans le layout
 * `(site)` → l'espace admin n'est jamais compté. L'appel est non bloquant
 * (keepalive) et n'impacte pas le rendu. Le companyId est résolu côté serveur
 * dans /api/track (jamais envoyé par le navigateur).
 *
 * `tenant` : slug public résolu côté serveur par le layout. Sans lui, un
 * `fetch("/api/track")` relatif perd le tenant sur le domaine racine (sous
 * `/p/<slug>` notamment). Sur sous-domaine et domaine personnalisé, le
 * middleware ignore ce paramètre : l'hôte reste prioritaire.
 */
export function SiteTracker({ tenant }: { tenant: string }) {
  const pathname = usePathname()

  useEffect(() => {
    // Aperçu affiché dans l'admin (`?preview=`) : pas une visite.
    // Mémorisé pour l'onglet : un clic sur un lien interne perd `?preview=`.
    try {
      if (new URLSearchParams(window.location.search).has("preview")) sessionStorage.setItem("df_preview", "1")
      if (sessionStorage.getItem("df_preview")) return
    } catch {
      if (new URLSearchParams(window.location.search).has("preview")) return
    }

    const visitorId = getVisitorId()
    // L100 — code de campagne lu dans l'adresse (utm_campaign), envoyé tel quel
    // et revérifié côté serveur. Jamais stocké (ni cookie ni stockage navigateur).
    let campaign: string | null = null
    try {
      campaign = new URLSearchParams(window.location.search).get("utm_campaign")
    } catch {
      campaign = null
    }
    if (!visitorId && !campaign) return

    const url = `/api/track?tenant=${encodeURIComponent(tenant)}`

    const controller = new AbortController()
    // Léger délai : évite de compter les prefetch/navigations instantanées et
    // les rebonds < 400ms qui ressemblent à du bruit.
    const t = setTimeout(() => {
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitorId, event: "pageview", ...(campaign ? { campaign } : {}) }),
        keepalive: true,
        signal: controller.signal,
      }).catch(() => {})
    }, 400)

    return () => {
      clearTimeout(t)
      controller.abort()
    }
  }, [pathname, tenant])

  return null
}
