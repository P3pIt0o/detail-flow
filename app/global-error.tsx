"use client"

import { ERREUR_TEXTE, ERREUR_TITRE } from "@/components/error-screen"

// Remplace tout le layout : styles intégrés, aucune dépendance au CSS du site.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const bouton = {
    display: "flex",
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    fontSize: 16,
    fontWeight: 500,
    textDecoration: "none",
  } as const
  return (
    <html lang="fr">
      <body style={{ margin: 0, background: "#ffffff", color: "#151a24", fontFamily: "system-ui, sans-serif" }}>
        <main
          style={{
            minHeight: "100svh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 24, margin: 0 }}>{ERREUR_TITRE}</h1>
          <p style={{ maxWidth: 420, fontSize: 16, lineHeight: 1.5, color: "#5b6170" }}>{ERREUR_TEXTE}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, width: "100%", maxWidth: 320, marginTop: 24 }}>
            <button
              type="button"
              onClick={reset}
              style={{ ...bouton, border: 0, background: "#151a24", color: "#ffffff", cursor: "pointer" }}
            >
              Réessayer
            </button>
            <a href="/" style={{ ...bouton, color: "#151a24", textDecoration: "underline" }}>
              Retour à l&apos;accueil
            </a>
          </div>
          {error.digest ? (
            <p style={{ fontSize: 14, color: "#5b6170" }}>Référence à nous communiquer : {error.digest}</p>
          ) : null}
        </main>
      </body>
    </html>
  )
}
