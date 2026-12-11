"use client"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

/**
 * L108 — Informations légales du tunnel, ouvertes en fenêtre par-dessus (sans
 * quitter le tunnel) depuis un lien discret à l'étape de paiement.
 * Rétractation : simple renvoi aux CGV du detailer, aucune affirmation juridique
 * tant que l'obligation n'est pas vérifiée (L221-25 éventuel : à confirmer par Clément).
 */
export type BookingLinkLegalInfo = {
  companyName: string
  cgv: string
  editor: { name: string; address: string | null; phone: string | null; email: string | null }
}

export const LEGAL_LINK_LABEL = "Conditions de vente, rétractation et données personnelles"

export function BookingLinkLegal({ info }: { info: BookingLinkLegalInfo }) {
  const { companyName, cgv, editor } = info
  return (
    <Dialog>
      <DialogTrigger className="mt-3 text-left text-xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground">
        {LEGAL_LINK_LABEL}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Informations légales</DialogTitle>
          <DialogDescription>{companyName}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-sm leading-relaxed text-foreground">
          <section>
            <h3 className="font-semibold">Conditions de vente</h3>
            <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
              {cgv || "Les conditions générales de vente ne sont pas encore renseignées."}
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Annulation et rétractation</h3>
            <p className="mt-1 text-muted-foreground">
              {cgv ? (
                <>
                  Les conditions d&apos;annulation et de rétractation sont celles des conditions de vente de {companyName}{" "}
                  ci-dessus. Pour toute question, contactez {companyName}. Pour connaître vos droits, consultez
                  service-public.fr.
                </>
              ) : (
                <>
                  Pour toute question sur l&apos;annulation ou la rétractation, contactez {companyName}. Pour connaître
                  vos droits, consultez service-public.fr.
                </>
              )}
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Données personnelles</h3>
            <p className="mt-1 text-muted-foreground">
              Les informations saisies sont notamment utilisées pour traiter votre réservation auprès de {companyName} et
              pour son suivi (confirmation, rappel, demande d&apos;avis). Pour y accéder, les rectifier ou les supprimer,
              contactez {editor.email ?? companyName}.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Mentions légales</h3>
            <p className="mt-1 text-muted-foreground">
              {editor.name}
              {editor.address && (
                <>
                  <br />
                  {editor.address}
                </>
              )}
              {editor.phone && (
                <>
                  <br />
                  Téléphone : {editor.phone}
                </>
              )}
              {editor.email && (
                <>
                  <br />
                  Email : {editor.email}
                </>
              )}
            </p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
