"use client"

import { Button } from "@/components/ui/button"
import { signOut } from "@/lib/auth-client"

export function PartnerSignOut() {
  return (
    <Button
      type="button"
      variant="ghost"
      className="min-h-11"
      onClick={() => void signOut().then(() => window.location.assign("/partenaire"))}
    >
      Se déconnecter
    </Button>
  )
}
