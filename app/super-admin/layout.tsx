import type React from "react"
import Link from "next/link"
import { requireSuperAdmin } from "@/lib/admin"
import { ShieldCheck } from "lucide-react"

export const metadata = {
  title: "Super-administration — DetailFlow",
  robots: { index: false, follow: false },
}

// Dépend de la session : rendu dynamique.
export const dynamic = "force-dynamic"

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  // Garde plateforme : seul un compte user.superAdmin passe (sinon 404 neutre).
  const admin = await requireSuperAdmin()

  return (
    <div className="group/sa min-h-svh bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 sm:px-6">
          <Link href="/super-admin" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </span>
            <span>
              <span className="hidden sm:inline">DetailFlow · </span>Super-admin
            </span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link
              href="/super-admin/boutique"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Boutique
            </Link>
            <Link
              href="/super-admin/paiements"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Paiements
            </Link>
            <Link
              href="/super-admin/nouveautes"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Nouveautés
            </Link>
            <Link
              href="/super-admin/acquisition"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground group-has-[[data-page=acquisition]]/sa:text-foreground"
            >
              Acquisition
            </Link>
            <Link
              href="/super-admin/reseaux"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground group-has-[[data-page=reseaux]]/sa:text-foreground"
            >
              Réseaux
            </Link>
            <span className="hidden text-sm text-muted-foreground sm:inline">{admin.email}</span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  )
}
