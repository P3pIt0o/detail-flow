"use client"

import { useActionState, useState, useTransition } from "react"
import { upload } from "@vercel/blob/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  importPartnerPhotosAction,
  saveProductAction,
  savePartnerAction,
  setPartnerActiveAction,
  setProductActiveAction,
  type ShopActionState,
} from "@/app/super-admin/boutique/actions"
import type { AdminPartner, AdminProduct } from "@/lib/shop/store"
import type { PartnerAccessRow } from "@/lib/shop/partner"
import { PartnerAccessItem } from "@/components/super-admin/partner-access"
import {
  SHOP_CATEGORIES,
  SHOP_IMAGE_MAX_BYTES,
  SHOP_IMAGE_TYPES,
  bpsToInput,
  centsToInput,
  formatDiscount,
  formatEndsOn,
  isOfferVisible,
  shopCategoryLabel,
} from "@/lib/shop/types"
import { formatPrice } from "@/lib/format"

/**
 * L111 — formulaires du catalogue de la boutique (super-admin).
 * « Modifier » remplit le formulaire ; on désactive, on ne supprime pas.
 */

const fieldClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function Feedback({ state }: { state: ShopActionState | null }) {
  if (!state) return null
  return state.ok ? (
    <p role="status" className="text-sm text-emerald-600">
      {state.message}
    </p>
  ) : (
    <p role="alert" className="text-sm text-destructive">
      {state.error}
    </p>
  )
}

function useToggle() {
  const [pending, start] = useTransition()
  const [state, setState] = useState<ShopActionState | null>(null)
  const run = (fn: () => Promise<ShopActionState>) => start(async () => setState(await fn()))
  return { pending, state, run }
}

/* ------------------------------ Partenaires ------------------------------- */

export function PartnersSection({
  partners,
  accesses,
  missingPhotoPartnerIds = [],
}: {
  partners: AdminPartner[]
  /** L172 : null tant que la migration des accès n'est pas appliquée. */
  accesses: PartnerAccessRow[] | null
  missingPhotoPartnerIds?: number[]
}) {
  const [editing, setEditing] = useState<AdminPartner | null>(null)
  const [state, action, saving] = useActionState(savePartnerAction, null)
  const toggle = useToggle()
  const photos = useToggle()
  const [importingId, setImportingId] = useState<number | null>(null)

  return (
    <div className="flex flex-col gap-3">
      <form
        key={editing?.id ?? "new"}
        action={action}
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end"
      >
        {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="partner-name">Nom du partenaire</Label>
          <Input id="partner-name" name="name" required maxLength={80} defaultValue={editing?.name ?? ""} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={saving}>
            {editing ? "Enregistrer" : "Ajouter le partenaire"}
          </Button>
          {editing ? (
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Annuler
            </Button>
          ) : null}
        </div>
      </form>
      <Feedback state={toggle.state ?? state} />
      {partners.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {partners.map((p) => (
            <li key={p.id} data-partner-card className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  <span className="text-base font-semibold text-foreground">{p.name}</span>
                  <span className="text-muted-foreground"> · {p.active ? "Actif" : "Désactivé"}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {missingPhotoPartnerIds.includes(p.id) ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 border-primary"
                      disabled={photos.pending}
                      onClick={() => {
                        setImportingId(p.id)
                        photos.run(() => importPartnerPhotosAction(p.id))
                      }}
                    >
                      {photos.pending && importingId === p.id ? "Récupération…" : "Récupérer les photos manquantes"}
                    </Button>
                  ) : null}
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => setEditing(p)}>
                    Modifier
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={toggle.pending}
                    onClick={() => toggle.run(() => setPartnerActiveAction(p.id, !p.active))}
                  >
                    {p.active ? "Désactiver" : "Réactiver"}
                  </Button>
                </div>
              </div>
              {accesses ? <PartnerAccessItem partner={p} accesses={accesses.filter((a) => a.partnerId === p.id)} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Aucun partenaire pour l&apos;instant.</p>
      )}
      <Feedback state={photos.pending ? null : photos.state} />
    </div>
  )
}

/* ------------------------------ Produits ---------------------------------- */

function productState(p: AdminProduct, today: string): string {
  if (!p.active) return "Désactivé"
  if (!p.partnerActive) return "Partenaire désactivé"
  return isOfferVisible({ active: p.active, partnerActive: p.partnerActive, endsOn: p.endsOn }, today) ? "En ligne" : "Expiré"
}

function offerSummary(p: AdminProduct): string {
  const parts: string[] = []
  if (p.memberPriceCents !== null) parts.push(formatPrice(p.memberPriceCents))
  if (p.discountBps !== null) parts.push(formatDiscount(p.discountBps))
  if (p.promoCode) parts.push(`code ${p.promoCode}`)
  return parts.join(" · ")
}

function PhotoField({ initial }: { initial: string | null }) {
  const [pathname, setPathname] = useState<string | null>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onFile(file: File | undefined) {
    setError(null)
    if (!file) return
    if (!(SHOP_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setError("Format accepté : JPEG, PNG ou WebP.")
      return
    }
    if (file.size > SHOP_IMAGE_MAX_BYTES) {
      setError("La photo dépasse 2 Mo.")
      return
    }
    setBusy(true)
    try {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"
      const blob = await upload(`shop/products/photo.${ext}`, file, {
        access: "private",
        handleUploadUrl: "/api/shop/image",
        contentType: file.type,
      })
      setPathname(blob.pathname)
    } catch {
      setError("La photo n'a pas pu être envoyée.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="product-photo">Photo (JPEG, PNG, WebP — 2 Mo, facultative)</Label>
      <input type="hidden" name="imagePathname" value={pathname ?? ""} />
      <input
        id="product-photo"
        type="file"
        accept={SHOP_IMAGE_TYPES.join(",")}
        disabled={busy}
        onChange={(e) => onFile(e.target.files?.[0])}
        className="text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm file:text-foreground"
      />
      <p className="text-xs text-muted-foreground">Photo du produit entier, de préférence sur fond blanc.</p>
      {busy ? <p className="text-xs text-muted-foreground">Envoi en cours…</p> : null}
      {pathname && !busy ? (
        <p className="flex items-center gap-3 text-xs text-muted-foreground">
          <a
            href={`/api/shop/image?admin=1&p=${encodeURIComponent(pathname)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            Voir la photo
          </a>
          <button type="button" className="underline" onClick={() => setPathname(null)}>
            Retirer la photo
          </button>
        </p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

export function ProductsSection({
  partners,
  products,
  today,
}: {
  partners: AdminPartner[]
  products: AdminProduct[]
  today: string
}) {
  const [editing, setEditing] = useState<AdminProduct | null>(null)
  const [state, action, saving] = useActionState(saveProductAction, null)
  const toggle = useToggle()
  // La ligne à jour : un import de photos lancé pendant l'édition ne doit pas être effacé à l'enregistrement.
  const e = editing && (products.find((p) => p.id === editing.id) ?? editing)

  return (
    <div className="flex flex-col gap-3">
      <form
        key={e?.id ?? "new"}
        action={action}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2"
      >
        {e ? <input type="hidden" name="id" value={e.id} /> : null}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-partner">Partenaire</Label>
          <select id="product-partner" name="partnerId" required defaultValue={e?.partnerId ?? ""} className={fieldClass}>
            <option value="" disabled>
              Choisir…
            </option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.active ? "" : " (désactivé)"}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-category">Rubrique</Label>
          <select id="product-category" name="category" required defaultValue={e?.category ?? "lavage"} className={fieldClass}>
            {SHOP_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-name">Nom du produit</Label>
          <Input id="product-name" name="name" required maxLength={120} defaultValue={e?.name ?? ""} />
        </div>
        <PhotoField key={e?.imagePathname ?? ""} initial={e?.imagePathname ?? null} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-public">Prix public (€, facultatif)</Label>
          <Input id="product-public" name="publicPrice" inputMode="decimal" defaultValue={centsToInput(e?.publicPriceCents ?? null)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-member">Prix DetailFlow (€)</Label>
          <Input id="product-member" name="memberPrice" inputMode="decimal" defaultValue={centsToInput(e?.memberPriceCents ?? null)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-discount">OU remise (%)</Label>
          <Input id="product-discount" name="discount" inputMode="decimal" defaultValue={bpsToInput(e?.discountBps ?? null)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-code">Code de réduction (facultatif)</Label>
          <Input id="product-code" name="promoCode" maxLength={40} defaultValue={e?.promoCode ?? ""} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-url">Lien chez le partenaire (https)</Label>
          <Input id="product-url" name="url" type="url" required placeholder="https://" defaultValue={e?.url ?? ""} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="product-ends">Date de fin (facultative, jour inclus)</Label>
          <Input id="product-ends" name="endsOn" type="date" defaultValue={e?.endsOn ?? ""} />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit" disabled={saving || partners.length === 0}>
            {e ? "Enregistrer les modifications" : "Enregistrer le produit"}
          </Button>
          {e ? (
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Annuler
            </Button>
          ) : null}
          {partners.length === 0 ? (
            <span className="text-sm text-muted-foreground">Ajoutez d&apos;abord un partenaire.</span>
          ) : null}
        </div>
      </form>
      <Feedback state={toggle.state ?? state} />
      {products.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-3 py-2 font-medium">Produit</th>
                <th className="px-3 py-2 font-medium">Partenaire</th>
                <th className="px-3 py-2 font-medium">Rubrique</th>
                <th className="px-3 py-2 font-medium">Offre</th>
                <th className="px-3 py-2 font-medium">Fin</th>
                <th className="px-3 py-2 font-medium">État</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="px-3 py-2 font-medium text-foreground">{p.name}</td>
                  <td className="px-3 py-2">{p.partnerName}</td>
                  <td className="px-3 py-2">{shopCategoryLabel(p.category)}</td>
                  <td className="px-3 py-2">{offerSummary(p)}</td>
                  <td className="px-3 py-2">{p.endsOn ? formatEndsOn(p.endsOn) : "—"}</td>
                  <td className="px-3 py-2">{productState(p, today)}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditing(p)}>
                        Modifier
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={toggle.pending}
                        onClick={() => toggle.run(() => setProductActiveAction(p.id, !p.active))}
                      >
                        {p.active ? "Désactiver" : "Réactiver"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Aucun produit pour l&apos;instant.</p>
      )}
    </div>
  )
}
