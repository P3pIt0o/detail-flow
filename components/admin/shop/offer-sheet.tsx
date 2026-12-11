"use client"

import { useEffect, useRef, useState } from "react"
import { ExternalLink, X } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { formatPrice } from "@/lib/format"
import type { VisibleOffer } from "@/lib/shop/store"
import { formatEndsOn, offerBadge, savingsCents, shopCategoryLabel } from "@/lib/shop/types"

const SWIPE_CLOSE_PX = 80

/**
 * L144 — fiche produit en feuille. Le bouton est un lien classique vers la route
 * de comptage (nouvel onglet, jamais préchargé) : l'adresse du fournisseur n'est
 * jamais exposée ici. Avec un code, le clic le copie d'abord (échec toléré).
 */
export function OfferSheet({
  offer,
  orderHref,
  imageSrc,
  onClose,
}: {
  offer: VisibleOffer | null
  orderHref: string
  imageSrc: string | null
  onClose: () => void
}) {
  const startY = useRef<number | null>(null)
  const codeRef = useRef<HTMLElement | null>(null)
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (!offer?.promoCode) return
    try {
      await navigator.clipboard.writeText(offer.promoCode)
      setCopied(true)
    } catch {
      const el = codeRef.current
      if (el) {
        const r = document.createRange()
        r.selectNodeContents(el)
        const s = window.getSelection()
        s?.removeAllRanges()
        s?.addRange(r)
      }
    }
  }

  const saving = offer ? savingsCents(offer.publicPriceCents, offer.memberPriceCents) : null
  const badge = offer ? offerBadge(offer) : null

  // « Copié » ne doit pas survivre à la fermeture : on le remet à zéro à chaque changement d'offre.
  useEffect(() => setCopied(false), [offer?.id])

  return (
    <Dialog open={offer !== null} onOpenChange={(o) => !o && onClose()}>
      {offer ? (
        <DialogContent
          showCloseButton={false}
          className="top-auto bottom-0 left-0 max-h-[90dvh] data-open:slide-in-from-bottom data-open:zoom-in-100 data-closed:slide-out-to-bottom data-closed:zoom-out-100 sm:data-open:slide-in-from-bottom-0 sm:data-open:zoom-in-95 sm:data-closed:slide-out-to-bottom-0 sm:data-closed:zoom-out-95 max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-b-none rounded-t-2xl p-0 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div
            className="flex touch-none justify-center pb-2 pt-3 sm:hidden"
            onPointerDown={(e) => (startY.current = e.clientY)}
            onPointerUp={(e) => {
              if (startY.current !== null && e.clientY - startY.current > SWIPE_CLOSE_PX) onClose()
              startY.current = null
            }}
            aria-hidden="true"
          >
            <span className="h-1.5 w-10 rounded-full bg-border" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="absolute right-2 top-2 inline-flex size-11 items-center justify-center rounded-full text-foreground hover:bg-muted"
          >
            <X className="size-5" aria-hidden="true" />
          </button>

          <div className="relative aspect-square max-h-72 w-full bg-white sm:aspect-[4/3]">
            {imageSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc} alt="" className="size-full object-contain p-3" />
            ) : null}
            {badge ? (
              <span className={`absolute left-3 top-3 rounded-md px-2 py-0.5 text-sm font-bold text-white ${badge === "Code promo" ? "bg-[#141821]" : "bg-[#0F7A47]"}`}>
                {badge}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 p-4">
            <div>
              <p className="text-sm text-muted-foreground">{offer.partnerName}</p>
              <DialogTitle className="mt-1 text-lg leading-snug font-semibold">{offer.name}</DialogTitle>
              <DialogDescription className="sr-only">Fiche du produit chez {offer.partnerName}</DialogDescription>
            </div>

            {offer.memberPriceCents !== null ? (
              <p className="text-2xl font-bold text-foreground">
                {formatPrice(offer.memberPriceCents)}
                {offer.publicPriceCents !== null ? (
                  <span className="ml-2 text-base font-normal text-muted-foreground line-through">
                    {formatPrice(offer.publicPriceCents)}
                  </span>
                ) : null}
              </p>
            ) : null}
            {saving !== null ? (
              <p className="self-start rounded-lg bg-emerald-500/15 px-3 py-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                Vous économisez {formatPrice(saving)}
              </p>
            ) : null}

            <dl className="divide-y divide-border text-sm">
              <div className="flex justify-between py-2">
                <dt className="text-muted-foreground">Rubrique</dt>
                <dd className="text-foreground">{shopCategoryLabel(offer.category)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-muted-foreground">Fournisseur</dt>
                <dd className="text-foreground">{offer.partnerName}</dd>
              </div>
              {offer.endsOn ? (
                <div className="flex justify-between py-2">
                  <dt className="text-muted-foreground">Offre valable</dt>
                  <dd className="text-foreground">jusqu&apos;au {formatEndsOn(offer.endsOn)}</dd>
                </div>
              ) : null}
              {offer.promoCode ? (
                <>
                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">Votre code</dt>
                    <dd className="flex items-center gap-2">
                      <code ref={codeRef} className="select-all font-mono text-base font-bold text-foreground">
                        {offer.promoCode}
                      </code>
                      <button
                        type="button"
                        onClick={copy}
                        className="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted"
                      >
                        {copied ? "Copié" : "Copier"}
                      </button>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">Comment faire</dt>
                    <dd className="text-right text-foreground">Collez le code au paiement</dd>
                  </div>
                </>
              ) : null}
            </dl>

            <a
              href={orderHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={offer.promoCode ? () => void copy() : undefined}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {offer.promoCode ? "Copier le code et commander" : `Commander chez ${offer.partnerName}`}
              <ExternalLink className="size-4" aria-hidden="true" />
            </a>
            <p className="text-center text-sm text-muted-foreground">
              {offer.promoCode
                ? "Le code est copié, le site du fournisseur s'ouvre."
                : `Commande, paiement et livraison chez ${offer.partnerName}.`}
            </p>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
