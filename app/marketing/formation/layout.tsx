import type { Metadata, Viewport } from "next"

// L189 : l'appli Formation a son propre manifeste (portée /formation/) et sa couleur sombre.
export const metadata: Metadata = { manifest: "/formation/manifest.webmanifest" }
export const viewport: Viewport = { themeColor: "#070B16", colorScheme: "dark" }

export default function FormationLayout({ children }: { children: React.ReactNode }) {
  return children
}
