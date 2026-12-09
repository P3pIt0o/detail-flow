"use client"

import { useEffect, useMemo, useState, useTransition } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Plus, Trash2, Save, FileCheck2, CircleCheck, Loader2, AlertCircle, Car, User } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { withTenant } from "@/lib/tenant-link"
import { formatMoney, getDisplayCurrencyCode } from "@/lib/format"
import {
  computeInvoice,
  LINE_KIND_LABEL,
  type InvoiceLineKind,
} from "@/lib/invoice/calc"
import {
  saveInvoiceDraft,
  issueInvoice,
  issueCreditNote,
  getInvoiceIssueReadiness,
  addInvoicePayment,
  deleteDraftInvoice,
  type SaveDraftInput,
} from "@/lib/invoice/actions"
import type { InvoiceRow, InvoiceItemRow } from "@/lib/invoice/queries"
import { CustomerIdentityFields, type CustomerIdentityValue } from "@/components/admin/customer-identity-fields"
import { normalizeTaxTreatment, resolveTaxCalculation } from "@/lib/invoice/tax-treatment"
import { creditNoteDiscountCents, type CreditDiscountBasis } from "@/lib/invoice/credit"

type LineState = {
  key: string
  kind: InvoiceLineKind
  label: string
  description: string
  quantity: number
  unitPriceCents: number
  // Avoirs uniquement : rattachement à la ligne de la facture d'origine.
  originalInvoiceItemId: number | null
}

const inputClass =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)
}

/** Convertit des euros saisis en centimes (tolère la virgule française). */
// Conversion saisie décimale <-> cents, identique quelle que soit la devise.
function unitsToCents(v: string): number {
  const n = Number.parseFloat(v.replace(",", "."))
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}
function centsToUnits(c: number): string {
  return (c / 100).toFixed(2)
}

export function InvoiceEditor({
  invoice,
  items,
  originalInvoice = null,
}: {
  invoice: InvoiceRow
  items: InvoiceItemRow[]
  originalInvoice?: InvoiceRow | null
}) {
  // Avoir (note de crédit) : on n'émet pas de paiement/acompte, on émet un avoir.
  const isCredit = invoice.documentType === "credit_note"
  // Aperçu du brouillon dans SA devise (CHF si brouillon CHF, EUR si NULL legacy).
  const money = (cents: number) => formatMoney(cents, invoice.currencyCode)
  // Code affiché dans les labels de saisie (visuel uniquement).
  const displayCurrency = getDisplayCurrencyCode(invoice.currencyCode)
  const router = useRouter()
  const searchParams = useSearchParams()
  // Conserve le tenant courant (slug) au retour vers la liste des factures.
  const tenantParam = searchParams.get("tenant")
  const [pending, startTransition] = useTransition()
  const [issuing, startIssue] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [ask, confirmDialog] = useConfirm()
  const [notice, setNotice] = useState<string | null>(null)
  // L107 : profil de facturation incomplet (bloquant) / QR-facture impossible (avertissement).
  const [readiness, setReadiness] = useState<{
    blockedMessage: string | null
    qrWarning: string | null
    creditBasis?: CreditDiscountBasis
  }>({
    blockedMessage: null,
    qrWarning: null,
  })
  // Relu après chaque enregistrement (updatedAt) : les champs manquants évoluent.
  useEffect(() => {
    let alive = true
    getInvoiceIssueReadiness(invoice.id)
      .then((r) => alive && setReadiness(r))
      .catch(() => alive && setError("Vérification avant émission impossible. Rechargez la page."))
    return () => {
      alive = false
    }
  }, [invoice.id, invoice.updatedAt])

  // -- État éditable ---------------------------------------------------------
  const [lines, setLines] = useState<LineState[]>(
    items.map((it) => ({
      key: String(it.id),
      kind: it.kind as InvoiceLineKind,
      label: it.label,
      description: it.description ?? "",
      quantity: it.quantity,
      unitPriceCents: it.unitPriceCents,
      originalInvoiceItemId: it.originalInvoiceItemId ?? null,
    })),
  )
  const [discountAmount, setDiscountAmount] = useState(centsToUnits(invoice.discountCents))
  const [vatEnabled, setVatEnabled] = useState(invoice.vatEnabled)
  const [vatRate, setVatRate] = useState(String(invoice.vatRate))
  // Traitement fiscal explicite (LOT 2B.4). "" = legacy / non défini.
  const [taxTreatment, setTaxTreatment] = useState(normalizeTaxTreatment(invoice.taxTreatment) ?? "")
  const [taxLegalMention, setTaxLegalMention] = useState(invoice.taxLegalMention ?? "")
  const [customerName, setCustomerName] = useState(invoice.customerName)
  const [customerEmail, setCustomerEmail] = useState(invoice.customerEmail ?? "")
  const [customerPhone, setCustomerPhone] = useState(invoice.customerPhone ?? "")
  const [customerAddress, setCustomerAddress] = useState(invoice.customerAddress ?? "")
  const [identity, setIdentity] = useState<CustomerIdentityValue>({
    customerType: invoice.customerType ?? "",
    country: invoice.customerCountry ?? "",
    legalRegistrationNumber: invoice.customerLegalRegistrationNumber ?? "",
    vatNumber: invoice.customerVatNumber ?? "",
  })
  const [vehicleTypeName, setVehicleTypeName] = useState(invoice.vehicleTypeName ?? "")
  const [vehicleBrand, setVehicleBrand] = useState(invoice.vehicleBrand ?? "")
  const [vehicleModel, setVehicleModel] = useState(invoice.vehicleModel ?? "")
  const [vehiclePlate, setVehiclePlate] = useState(invoice.vehiclePlate ?? "")
  const [serviceDate, setServiceDate] = useState(invoice.serviceDate ?? "")
  const [dueDate, setDueDate] = useState(invoice.dueDate ?? "")
  const [customerComment, setCustomerComment] = useState(invoice.customerComment ?? "")
  const [internalNote, setInternalNote] = useState(invoice.internalNote ?? "")

  // -- Traitement fiscal : résolution mécanique (identique au serveur) --------
  const effectiveTax = useMemo(
    () =>
      resolveTaxCalculation({
        taxTreatment: normalizeTaxTreatment(taxTreatment),
        legacyVatEnabled: vatEnabled,
        vatRate: Number.parseFloat(vatRate.replace(",", ".")) || 0,
      }),
    [taxTreatment, vatEnabled, vatRate],
  )

  // -- Recalcul live ---------------------------------------------------------
  // Avoir : la remise n'est pas saisie, elle suit les lignes créditées (comme le serveur).
  const discountCents = !isCredit
    ? unitsToCents(discountAmount)
    : readiness.creditBasis
      ? creditNoteDiscountCents(readiness.creditBasis, lines)
      : invoice.discountCents
  const totals = useMemo(
    () =>
      computeInvoice({
        lines: lines.map((l) => ({ kind: l.kind, quantity: l.quantity, unitPriceCents: l.unitPriceCents })),
        discountCents,
        vatEnabled: effectiveTax.vatEnabled,
        vatRate: effectiveTax.vatRate,
        depositCents: invoice.depositCents,
        paidCents: 0,
      }),
    [lines, discountCents, effectiveTax, invoice.depositCents],
  )

  // -- Manipulation des lignes ----------------------------------------------
  function updateLine(key: string, patch: Partial<LineState>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }
  function removeLine(key: string) {
    setLines((ls) => ls.filter((l) => l.key !== key))
  }
  function addLine(kind: InvoiceLineKind) {
    setLines((ls) => [...ls, { key: uid(), kind, label: "", description: "", quantity: 1, unitPriceCents: 0 }])
  }

  function buildPayload(): SaveDraftInput {
    return {
      invoiceId: invoice.id,
      discountCents: unitsToCents(discountAmount),
      // vatEnabled/vatRate dérivés du traitement (le serveur re-normalisera).
      vatEnabled: effectiveTax.vatEnabled,
      vatRate: effectiveTax.vatRate,
      taxTreatment: taxTreatment || null,
      taxLegalMention: taxLegalMention.trim() || null,
      customerName,
      customerEmail: customerEmail || null,
      customerPhone: customerPhone || null,
      customerAddress: customerAddress || null,
      customerType: identity.customerType || null,
      customerCountry: identity.country || null,
      customerLegalRegistrationNumber: identity.legalRegistrationNumber || null,
      customerVatNumber: identity.vatNumber || null,
      vehicleTypeName: vehicleTypeName || null,
      vehicleBrand: vehicleBrand || null,
      vehicleModel: vehicleModel || null,
      vehiclePlate: vehiclePlate || null,
      serviceDate: serviceDate || null,
      dueDate: dueDate || null,
      customerComment: customerComment || null,
      internalNote: internalNote || null,
      lines: lines.map((l) => ({
        kind: l.kind,
        label: l.label,
        description: l.description || null,
        quantity: l.quantity,
        unitPriceCents: l.unitPriceCents,
        // Avoir : le serveur borne chaque ligne à sa ligne d'origine.
        originalInvoiceItemId: l.originalInvoiceItemId,
      })),
    }
  }

  function save(after?: () => void) {
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const res = await saveInvoiceDraft(buildPayload())
      if (!res.ok) {
        setError(res.error)
        return
      }
      setNotice("Brouillon enregistré.")
      router.refresh()
      after?.()
    })
  }

  function issue() {
    setError(null)
    startIssue(async () => {
      // On sauvegarde d'abord pour figer les dernières modifications.
      const saved = await saveInvoiceDraft(buildPayload())
      if (!saved.ok) {
        setError(saved.error)
        return
      }
      const res = await issueInvoice(invoice.id)
      if (!res.ok) {
        setError(res.error)
        return
      }
      router.refresh()
    })
  }

  // Point 9 : émet la facture puis la solde immédiatement (statut « Payée »).
  // Réutilise le même chemin serveur que l'ajout de paiement, qui bascule la
  // facture en « Payée » quand le solde atteint 0 (et alimente le CA).
  function issueAndMarkPaid() {
    setError(null)
    setNotice(null)
    startIssue(async () => {
      const saved = await saveInvoiceDraft(buildPayload())
      if (!saved.ok) {
        setError(saved.error)
        return
      }
      const issued = await issueInvoice(invoice.id)
      if (!issued.ok) {
        setError(issued.error)
        return
      }
      // Solde restant = total TTC − acompte déjà réglé.
      const balanceCents = Math.max(0, totals.totalCents - totals.depositCents)
      if (balanceCents > 0) {
        const paid = await addInvoicePayment({
          invoiceId: invoice.id,
          amountCents: balanceCents,
          method: "transfer",
          paidAt: new Date().toISOString().slice(0, 10),
          note: "Facture émise et marquée comme payée",
        })
        if (!paid.ok) {
          setError(paid.error)
          return
        }
      }
      router.refresh()
    })
  }

  // Émission d'un AVOIR : on fige d'abord les lignes (avoir partiel), puis on
  // émet via l'action dédiée (numérotation AVO indépendante, plafond serveur).
  function issueCredit() {
    setError(null)
    startIssue(async () => {
      const saved = await saveInvoiceDraft(buildPayload())
      if (!saved.ok) {
        setError(saved.error)
        return
      }
      const res = await issueCreditNote(invoice.id)
      if (!res.ok) {
        setError(res.error)
        return
      }
      router.refresh()
    })
  }

  async function remove() {
    if (!(await ask({ title: `Supprimer définitivement ce brouillon${isCredit ? " d'avoir" : ""} ?`, description: "Cette action est irréversible." }))) return
    startTransition(async () => {
      const res = await deleteDraftInvoice(invoice.id)
      if (!res.ok) setError(res.error)
      else router.push(withTenant("/admin/factures", tenantParam))
    })
  }

  return (
    <div className="space-y-6">
      {confirmDialog}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">
              {isCredit ? "Brouillon d'avoir" : "Brouillon de facture"}
            </h1>
            {isCredit && (
              <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                AVOIR
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {isCredit
              ? "Ajustez les lignes à créditer, puis émettez l'avoir définitif."
              : "Vérifiez et ajustez les informations, puis émettez la facture définitive."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={pending} onClick={() => save()}>
            {pending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Enregistrer
          </Button>
          {isCredit ? (
            // Pas d'émission tant que le montant affiché n'est pas celui qui sera émis.
            <Button size="sm" disabled={issuing || !readiness.creditBasis} onClick={issueCredit}>
              {issuing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-1.5 h-4 w-4" />}
              Émettre l&apos;avoir
            </Button>
          ) : (
            <>
              <Button size="sm" variant="secondary" disabled={issuing} onClick={issueAndMarkPaid}>
                {issuing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CircleCheck className="mr-1.5 h-4 w-4" />}
                Émettre &amp; marquer payée
              </Button>
              <Button size="sm" disabled={issuing} onClick={issue}>
                {issuing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-1.5 h-4 w-4" />}
                Émettre la facture
              </Button>
            </>
          )}
        </div>
      </div>

      {isCredit && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <p className="font-medium text-foreground">
            Avoir rectifiant la facture {originalInvoice?.number ?? "—"}
            {originalInvoice?.issueDate ? ` du ${originalInvoice.issueDate}` : ""}
          </p>
          {invoice.creditReason && (
            <p className="mt-1 text-muted-foreground">Motif : {invoice.creditReason}</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            La devise et le traitement TVA sont repris de la facture d&apos;origine. Le cumul des avoirs ne peut
            pas dépasser le total de la facture.
          </p>
        </div>
      )}

      {readiness.blockedMessage && !error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{readiness.blockedMessage}</span>
        </div>
      )}
      {readiness.qrWarning && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{readiness.qrWarning}</span>
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-600">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Lignes de la facture */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Lignes</h2>
            <div className="space-y-3">
              {lines.length === 0 && (
                <p className="text-sm text-muted-foreground">Aucune ligne. Ajoutez-en une ci-dessous.</p>
              )}
              {lines.map((l) => (
                <div key={l.key} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Sur un avoir, type/désignation sont FIGÉS (repris de la
                        ligne d'origine) : seuls quantité et P.U. sont ajustables. */}
                    {isCredit ? (
                      <span className="rounded-lg border border-border bg-muted px-2 py-2 text-xs text-muted-foreground">
                        {LINE_KIND_LABEL[l.kind]}
                      </span>
                    ) : (
                      <select
                        value={l.kind}
                        onChange={(e) => updateLine(l.key, { kind: e.target.value as InvoiceLineKind })}
                        aria-label="Type de ligne"
                        className="rounded-lg border border-border bg-background px-2 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                      >
                        {(Object.keys(LINE_KIND_LABEL) as InvoiceLineKind[]).map((k) => (
                          <option key={k} value={k}>
                            {LINE_KIND_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      value={l.label}
                      onChange={(e) => updateLine(l.key, { label: e.target.value })}
                      placeholder="Désignation"
                      aria-label="Désignation"
                      readOnly={isCredit}
                      className={`${inputClass} flex-1 min-w-[8rem]${isCredit ? " bg-muted text-muted-foreground" : ""}`}
                    />
                    <button
                      type="button"
                      onClick={() => removeLine(l.key)}
                      aria-label="Retirer la ligne"
                      title={isCredit ? "Retirer cette ligne de l'avoir" : "Supprimer la ligne"}
                      className="rounded-md p-2 text-muted-foreground transition-colors hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={l.description}
                    onChange={(e) => updateLine(l.key, { description: e.target.value })}
                    placeholder="Description (facultatif)"
                    aria-label="Description"
                    readOnly={isCredit}
                    className={`${inputClass} mt-2${isCredit ? " bg-muted text-muted-foreground" : ""}`}
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      Qté
                      <input
                        type="number"
                        min={1}
                        value={l.quantity}
                        onChange={(e) => updateLine(l.key, { quantity: Math.max(1, Number(e.target.value)) })}
                        className="w-16 rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {`P.U. (${displayCurrency})`}
                      <input
                        type="text"
                        inputMode="decimal"
                        defaultValue={centsToUnits(l.unitPriceCents)}
                        onChange={(e) => updateLine(l.key, { unitPriceCents: unitsToCents(e.target.value) })}
                        className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </label>
                    <span className="ml-auto text-sm font-medium text-foreground">
                      {money(l.quantity * l.unitPriceCents)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Un avoir ne crédite QUE des lignes existantes de la facture
                d'origine : pas d'ajout de ligne libre. On peut en retirer et
                réduire quantités/montants. */}
            {isCredit ? (
              <p className="mt-4 text-xs text-muted-foreground">
                Ajustez les quantités ou retirez des lignes. Aucune ligne ne peut être ajoutée à un avoir.
              </p>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => addLine("service")}>
                  <Plus className="mr-1.5 h-4 w-4" /> Prestation
                </Button>
                <Button variant="outline" size="sm" onClick={() => addLine("option")}>
                  <Plus className="mr-1.5 h-4 w-4" /> Option
                </Button>
                <Button variant="outline" size="sm" onClick={() => addLine("fee")}>
                  <Plus className="mr-1.5 h-4 w-4" /> Frais
                </Button>
              </div>
            )}
          </section>

          {/* Client */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <User className="h-4 w-4" /> Client
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nom / raison sociale" value={customerName} onChange={setCustomerName} />
              <Field label="Email" value={customerEmail} onChange={setCustomerEmail} type="email" />
              <Field label="Téléphone" value={customerPhone} onChange={setCustomerPhone} />
              <Field label="Adresse" value={customerAddress} onChange={setCustomerAddress} className="sm:col-span-2" />
            </div>
            <div className="mt-3 border-t border-border pt-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">Informations de facturation du client</p>
              <CustomerIdentityFields
                value={identity}
                onChange={(patch) => setIdentity((v) => ({ ...v, ...patch }))}
                idPrefix="inv-cust"
              />
            </div>
          </section>

          {/* Véhicule */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <Car className="h-4 w-4" /> Véhicule
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Type" value={vehicleTypeName} onChange={setVehicleTypeName} />
              <Field label="Immatriculation" value={vehiclePlate} onChange={setVehiclePlate} />
              <Field label="Marque" value={vehicleBrand} onChange={setVehicleBrand} />
              <Field label="Modèle" value={vehicleModel} onChange={setVehicleModel} />
            </div>
          </section>

          {/* Commentaire & note */}
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Commentaire & note
            </h2>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Commentaire (visible sur la facture)
                </label>
                <textarea
                  value={customerComment}
                  onChange={(e) => setCustomerComment(e.target.value)}
                  rows={2}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Note interne (jamais imprimée)</label>
                <textarea
                  value={internalNote}
                  onChange={(e) => setInternalNote(e.target.value)}
                  rows={2}
                  className={inputClass}
                />
              </div>
            </div>
          </section>
        </div>

        {/* Colonne latérale : totaux + réglages */}
        <div className="space-y-6">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Totaux</h2>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Sous-total</span>
                <span className="font-medium text-foreground">{money(totals.itemsTotalCents)}</span>
              </div>
              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{`Remise (${displayCurrency})`}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={isCredit ? centsToUnits(discountCents) : discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  readOnly={isCredit}
                  className={`w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right text-sm text-foreground focus:border-primary focus:outline-none${isCredit ? " bg-muted text-muted-foreground" : ""}`}
                />
              </label>
              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-muted-foreground">Total HT</span>
                <span className="font-medium text-foreground">{money(totals.netCents)}</span>
              </div>

              {/* Traitement TVA (LOT 2B.4) — choix explicite, jamais déduit */}
              <div className="space-y-1 border-t border-border pt-3">
                <label className="block text-xs text-muted-foreground">Traitement TVA</label>
                <select
                  value={taxTreatment}
                  onChange={(e) => setTaxTreatment(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">Non défini (comportement actuel)</option>
                  <option value="STANDARD">TVA normale</option>
                  <option value="EXEMPT">Sans TVA / exonération</option>
                  <option value="REVERSE_CHARGE">Autoliquidation</option>
                  <option value="OUT_OF_SCOPE">Hors champ</option>
                </select>
                <p className="text-sm leading-snug text-muted-foreground">
                  Le traitement fiscal est un choix explicite. DetailFlow ne le détermine pas automatiquement.
                </p>
              </div>

              {/* LEGACY : comportement historique inchangé (case à cocher + taux) */}
              {taxTreatment === "" && (
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={vatEnabled}
                      onChange={(e) => setVatEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-border"
                    />
                    TVA
                  </label>
                  {vatEnabled && (
                    <span className="flex items-center gap-1">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={vatRate}
                        onChange={(e) => setVatRate(e.target.value)}
                        className="w-16 rounded-lg border border-border bg-background px-2 py-1.5 text-right text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                      <span className="text-muted-foreground">%</span>
                    </span>
                  )}
                  <span className="font-medium text-foreground">{money(totals.vatCents)}</span>
                </div>
              )}

              {/* STANDARD : TVA forcée active, taux visible, pas de mention */}
              {taxTreatment === "STANDARD" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">TVA</span>
                  <span className="flex items-center gap-1">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={vatRate}
                      onChange={(e) => setVatRate(e.target.value)}
                      className="w-16 rounded-lg border border-border bg-background px-2 py-1.5 text-right text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                    <span className="text-muted-foreground">%</span>
                  </span>
                  <span className="font-medium text-foreground">{money(totals.vatCents)}</span>
                </div>
              )}

              {/* EXEMPT / REVERSE_CHARGE / OUT_OF_SCOPE : TVA 0 + mention explicite */}
              {(taxTreatment === "EXEMPT" ||
                taxTreatment === "REVERSE_CHARGE" ||
                taxTreatment === "OUT_OF_SCOPE") && (
                <div className="space-y-1">
                  <label className="block text-xs text-muted-foreground">Mention fiscale</label>
                  <textarea
                    value={taxLegalMention}
                    onChange={(e) => setTaxLegalMention(e.target.value)}
                    rows={3}
                    placeholder="Indiquez la mention applicable à cette facture"
                    className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  <p className="text-sm leading-snug text-muted-foreground">
                    Vérifiez cette mention selon votre situation fiscale.
                  </p>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-border pt-3 text-base">
                <span className="font-semibold text-foreground">Total TTC</span>
                <span className="font-semibold text-foreground">{money(totals.totalCents)}</span>
              </div>
              {totals.depositCents > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Acompte déjà réglé</span>
                  <span className="text-foreground">−{money(totals.depositCents)}</span>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="font-semibold text-foreground">Reste à régler</span>
                <span className="font-semibold text-primary">{money(totals.balanceCents)}</span>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Dates</h2>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Date de la prestation</label>
                <input
                  type="date"
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Échéance (facultatif)</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          <button
            type="button"
            onClick={remove}
            className="text-sm text-muted-foreground transition-colors hover:text-destructive"
          >
            Supprimer ce brouillon
          </button>
        </div>
      </div>
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  className,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  className?: string
}) {
  return (
    <div className={className}>
      <label className="mb-1 block text-xs text-muted-foreground">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
      />
    </div>
  )
}
