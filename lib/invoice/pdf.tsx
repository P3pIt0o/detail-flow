/**
 * Génération du PDF de facture avec @react-pdf/renderer.
 * Runtime Node uniquement (voir la route qui l'appelle).
 * Police Helvetica (standard) par défaut ; Lato incorporée pour Factur-X.
 */
import { resolve } from "node:path"
import {
  Font,
  Document,
  Page,
  Text,
  View,
  Image,
  StyleSheet,
  renderToBuffer,
} from "@react-pdf/renderer"
import type { InvoiceRow, InvoiceItemRow } from "@/lib/invoice/queries"
import { formatMoney, formatDateLong } from "@/lib/format"
import { isCreditNote } from "@/lib/invoice/credit"
import {
  resolveIssuerLegalIdentityDisplay,
  resolveIssuerVatDisplay,
  resolveCustomerLegalIdentityDisplay,
  resolveCustomerCountryLabel,
  resolveCustomerVatDisplay,
} from "@/lib/billing/country-profiles"
import QRCode from "qrcode"
import { invoiceLegalExtras } from "@/lib/invoice/legal-mentions"
import { buildSwissQrBill, type SwissQrBill } from "@/lib/invoice/swiss-qr"

const BRAND = "#2563eb"
const INK = "#0f172a"
const MUTED = "#64748b"
const LINE = "#e2e8f0"

/**
 * Polices : Helvetica (standard PDF, non incorporée) pour le PDF classique ;
 * Lato incorporée pour le PDF Factur-X (PDF/A-3 exige des polices embarquées).
 * Même mise en page dans les deux cas.
 */
type FontSet = { regular: Record<string, string | number>; bold: Record<string, string | number> }
const HELVETICA: FontSet = { regular: { fontFamily: "Helvetica" }, bold: { fontFamily: "Helvetica-Bold" } }
const FACTURX_FONT_FAMILY = "FacturXLato"
const LATO: FontSet = {
  regular: { fontFamily: FACTURX_FONT_FAMILY, fontWeight: 400 },
  bold: { fontFamily: FACTURX_FONT_FAMILY, fontWeight: 700 },
}

let latoRegistered = false
function registerFacturXFonts() {
  if (latoRegistered) return
  const assets = resolve(process.cwd(), "public/facturx-assets")
  Font.register({
    family: FACTURX_FONT_FAMILY,
    fonts: [
      { src: resolve(assets, "Lato-Regular.ttf"), fontWeight: 400 },
      { src: resolve(assets, "Lato-Bold.ttf"), fontWeight: 700 },
    ],
  })
  latoRegistered = true
}

const createStyles = (f: FontSet) => StyleSheet.create({
  page: { padding: 40, fontSize: 10, color: INK, ...f.regular, lineHeight: 1.5 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 28 },
  logo: { width: 120, maxHeight: 56, objectFit: "contain" },
  issuerName: { fontSize: 16, ...f.bold, color: INK },
  muted: { color: MUTED },
  right: { textAlign: "right" },
  invoiceTitle: { fontSize: 22, ...f.bold, color: BRAND },
  block: { marginBottom: 18 },
  twoCol: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  col: { width: "48%" },
  sectionLabel: { fontSize: 8, textTransform: "uppercase", color: MUTED, marginBottom: 4, letterSpacing: 0.5 },
  strong: { ...f.bold },
  table: { marginTop: 8 },
  th: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: INK,
    paddingBottom: 5,
    marginBottom: 2,
  },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, paddingVertical: 5 },
  cDesc: { width: "52%" },
  cQty: { width: "12%", textAlign: "center" },
  cUnit: { width: "18%", textAlign: "right" },
  cTot: { width: "18%", textAlign: "right" },
  totals: { marginTop: 16, marginLeft: "auto", width: "45%" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grandRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: INK,
    marginTop: 4,
    paddingTop: 5,
  },
  grandText: { fontSize: 12, ...f.bold },
  balanceBox: {
    marginTop: 6,
    backgroundColor: "#eff6ff",
    borderRadius: 4,
    padding: 8,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  comment: { marginTop: 22, padding: 10, backgroundColor: "#f8fafc", borderRadius: 4 },
  footer: {
    position: "absolute",
    bottom: 30,
    left: 40,
    right: 40,
    borderTopWidth: 0.5,
    borderTopColor: LINE,
    paddingTop: 8,
    fontSize: 8,
    color: MUTED,
    textAlign: "center",
  },
  payInfo: { marginTop: 18, fontSize: 9 },
})

const STYLES_CLASSIC = createStyles(HELVETICA)
let stylesFacturX: ReturnType<typeof createStyles> | null = null

export type InvoicePdfData = {
  invoice: InvoiceRow
  items: InvoiceItemRow[]
  logoDataUrl?: string | null
  // Référence de la facture d'origine (avoirs uniquement).
  originalRef?: { number: string | null; issueDate: string | null } | null
  // Police incorporée (Lato) : réservé au PDF Factur-X. Défaut : Helvetica.
  embeddedFonts?: boolean
}

function InvoiceDocument({ invoice, items, logoDataUrl, originalRef, embeddedFonts, qrBill, qrImage }: DocumentProps) {
  const s = embeddedFonts ? (stylesFacturX ??= createStyles(LATO)) : STYLES_CLASSIC
  // L107 : forme juridique, catégorie, pénalités (factures émises après L107 seulement).
  const extras = invoiceLegalExtras(invoice)
  const isCredit = isCreditNote(invoice.documentType)
  const vehicle = [invoice.vehicleBrand, invoice.vehicleModel].filter(Boolean).join(" ") || invoice.vehicleTypeName || ""
  // Tous les montants du PDF utilisent la devise SNAPSHOTÉE de la facture.
  const money = (cents: number) => formatMoney(cents, invoice.currencyCode)
  // Identité légale vendeur résolue depuis le SNAPSHOT facture (jamais le tenant courant).
  const issuerIdentity = resolveIssuerLegalIdentityDisplay({
    issuerCountry: invoice.issuerCountry,
    legalRegistrationNumber: invoice.issuerLegalRegistrationNumber,
    legalRegistrationScheme: invoice.issuerLegalRegistrationScheme,
    legacySiret: invoice.issuerSiret,
  })
  // Numéro de TVA vendeur : SNAPSHOT facture uniquement (jamais les settings courants).
  const issuerVat = resolveIssuerVatDisplay({
    issuerCountry: invoice.issuerCountry,
    vatNumber: invoice.issuerVatNumber,
  })
  // Identité CLIENT résolue depuis le SNAPSHOT facture (jamais la fiche client courante).
  const customerCountryLabel = resolveCustomerCountryLabel({
    customerType: invoice.customerType,
    customerCountry: invoice.customerCountry,
  })
  const customerIdentity = resolveCustomerLegalIdentityDisplay({
    customerType: invoice.customerType,
    customerCountry: invoice.customerCountry,
    legalRegistrationNumber: invoice.customerLegalRegistrationNumber,
    legalRegistrationScheme: invoice.customerLegalRegistrationScheme,
  })
  const customerVat = resolveCustomerVatDisplay({
    customerType: invoice.customerType,
    customerCountry: invoice.customerCountry,
    vatNumber: invoice.customerVatNumber,
  })

  return (
    <Document>
      <Page size="A4" style={s.page}>
        {/* En-tête */}
        <View style={s.headerRow}>
          <View>
            {logoDataUrl ? (
              <Image src={logoDataUrl} style={s.logo} />
            ) : (
              <Text style={s.issuerName}>{invoice.issuerName || "DetailFlow"}</Text>
            )}
            {logoDataUrl && invoice.issuerName ? (
              <Text style={[s.strong, { marginTop: 6 }]}>{invoice.issuerName}</Text>
            ) : null}
            {extras.legalForm ? <Text>{extras.legalForm}</Text> : null}
            {invoice.issuerAddress ? <Text style={s.muted}>{invoice.issuerAddress}</Text> : null}
            {invoice.issuerPhone ? <Text style={s.muted}>{invoice.issuerPhone}</Text> : null}
            {invoice.issuerEmail ? <Text style={s.muted}>{invoice.issuerEmail}</Text> : null}
            {issuerIdentity ? (
              <Text style={s.muted}>
                {issuerIdentity.label} : {issuerIdentity.value}
              </Text>
            ) : null}
            {issuerVat ? (
              <Text style={s.muted}>
                {issuerVat.label} : {issuerVat.value}
              </Text>
            ) : null}
          </View>
          <View style={s.right}>
            <Text style={s.invoiceTitle}>{isCredit ? "AVOIR" : "FACTURE"}</Text>
            <Text style={[s.strong, { marginTop: 4 }]}>{invoice.number}</Text>
            {invoice.issueDate ? <Text style={s.muted}>Date : {formatDateLong(invoice.issueDate)}</Text> : null}
            {!isCredit && invoice.dueDate ? <Text style={s.muted}>Échéance : {formatDateLong(invoice.dueDate)}</Text> : null}
            {isCredit && originalRef ? (
              <Text style={[s.muted, { marginTop: 4 }]}>
                Rectifie la facture {originalRef.number ?? "—"}
                {originalRef.issueDate ? ` du ${formatDateLong(originalRef.issueDate)}` : ""}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Client / véhicule */}
        <View style={s.twoCol}>
          <View style={s.col}>
            <Text style={s.sectionLabel}>Facturé à</Text>
            <Text style={s.strong}>{invoice.customerName}</Text>
            {invoice.customerAddress ? <Text style={s.muted}>{invoice.customerAddress}</Text> : null}
            {customerCountryLabel ? <Text style={s.muted}>{customerCountryLabel}</Text> : null}
            {customerIdentity ? (
              <Text style={s.muted}>
                {customerIdentity.label} : {customerIdentity.value}
              </Text>
            ) : null}
            {customerVat ? (
              <Text style={s.muted}>
                {customerVat.label} : {customerVat.value}
              </Text>
            ) : null}
            {invoice.customerEmail ? <Text style={s.muted}>{invoice.customerEmail}</Text> : null}
            {invoice.customerPhone ? <Text style={s.muted}>{invoice.customerPhone}</Text> : null}
          </View>
          <View style={s.col}>
            <Text style={s.sectionLabel}>Véhicule / prestation</Text>
            {vehicle ? <Text style={s.strong}>{vehicle}</Text> : null}
            {invoice.vehiclePlate ? <Text style={s.muted}>Immatriculation : {invoice.vehiclePlate}</Text> : null}
            {invoice.serviceDate ? (
              <Text style={s.muted}>Prestation réalisée le {formatDateLong(invoice.serviceDate)}</Text>
            ) : null}
            {extras.category ? <Text style={s.muted}>{extras.category}</Text> : null}
          </View>
        </View>

        {/* Tableau des lignes */}
        <View style={s.table}>
          <View style={s.th}>
            <Text style={[s.cDesc, s.strong]}>Désignation</Text>
            <Text style={[s.cQty, s.strong]}>Qté</Text>
            <Text style={[s.cUnit, s.strong]}>P.U. HT</Text>
            <Text style={[s.cTot, s.strong]}>Total</Text>
          </View>
          {items.map((it) => (
            <View style={s.tr} key={it.id} wrap={false}>
              <View style={s.cDesc}>
                <Text>{it.label}</Text>
                {it.description ? <Text style={[s.muted, { fontSize: 8 }]}>{it.description}</Text> : null}
              </View>
              <Text style={s.cQty}>{it.quantity}</Text>
              <Text style={s.cUnit}>{money(it.unitPriceCents)}</Text>
              <Text style={s.cTot}>{money(it.unitPriceCents * it.quantity)}</Text>
            </View>
          ))}
        </View>

        {/* Totaux */}
        <View style={s.totals}>
          <View style={s.totalRow}>
            <Text style={s.muted}>Sous-total</Text>
            <Text>{money(invoice.itemsTotalCents)}</Text>
          </View>
          {invoice.discountCents > 0 ? (
            <View style={s.totalRow}>
              <Text style={s.muted}>Remise</Text>
              <Text>-{money(invoice.discountCents)}</Text>
            </View>
          ) : null}
          <View style={s.totalRow}>
            <Text style={s.muted}>Total HT</Text>
            <Text>{money(invoice.netCents)}</Text>
          </View>
          {invoice.vatEnabled ? (
            <View style={s.totalRow}>
              <Text style={s.muted}>TVA ({invoice.vatRate}%)</Text>
              <Text>{money(invoice.vatCents)}</Text>
            </View>
          ) : null}
          <View style={s.grandRow}>
            <Text style={s.grandText}>Total TTC</Text>
            <Text style={s.grandText}>{money(invoice.totalCents)}</Text>
          </View>
          {/* Un avoir n'affiche jamais acompte / paiements / « Reste à régler »
              (ce n'est pas une demande de paiement) mais un « Total crédité ». */}
          {isCredit ? (
            <View style={s.balanceBox}>
              <Text style={s.strong}>Total crédité</Text>
              <Text style={s.strong}>{money(invoice.totalCents)}</Text>
            </View>
          ) : (
            <>
              {invoice.depositCents > 0 ? (
                <View style={s.totalRow}>
                  <Text style={s.muted}>Acompte réglé</Text>
                  <Text>-{money(invoice.depositCents)}</Text>
                </View>
              ) : null}
              {invoice.paidCents > 0 ? (
                <View style={s.totalRow}>
                  <Text style={s.muted}>Paiements</Text>
                  <Text>-{money(invoice.paidCents)}</Text>
                </View>
              ) : null}
              <View style={s.balanceBox}>
                <Text style={s.strong}>Reste à régler</Text>
                <Text style={s.strong}>{money(invoice.balanceCents)}</Text>
              </View>
            </>
          )}
        </View>

        {/* Motif de l'avoir (avoirs uniquement). */}
        {isCredit && invoice.creditReason ? (
          <View style={{ marginTop: 12 }}>
            <Text style={s.sectionLabel}>Motif de l&apos;avoir</Text>
            <Text style={s.muted}>{invoice.creditReason}</Text>
          </View>
        ) : null}

        {/* Mention fiscale.
            - Nouveau modèle (taxTreatment != null) : on imprime UNIQUEMENT
              taxLegalMention (jamais l'ancien vatExemptNote). Aucune mention si vide.
            - Legacy (taxTreatment == null) : fallback historique inchangé. */}
        {invoice.taxTreatment != null
          ? invoice.taxLegalMention
            ? (
                <Text style={[s.muted, { marginTop: 12, fontSize: 8 }]}>{invoice.taxLegalMention}</Text>
              )
            : null
          : !invoice.vatEnabled && invoice.vatExemptNote
            ? (
                <Text style={[s.muted, { marginTop: 12, fontSize: 8 }]}>{invoice.vatExemptNote}</Text>
              )
            : null}

        {extras.latePenalties ? (
          <Text style={[s.muted, { marginTop: 6, fontSize: 8 }]}>{extras.latePenalties}</Text>
        ) : null}

        {/* Commentaire client */}
        {invoice.customerComment ? (
          <View style={s.comment}>
            <Text>{invoice.customerComment}</Text>
          </View>
        ) : null}

        {/* Infos de paiement — jamais sur un avoir : un avoir ne demande aucun
            règlement, on n'affiche donc pas les coordonnées bancaires. */}
        {!isCredit && invoice.issuerIban ? (
          <View style={s.payInfo}>
            <Text style={s.sectionLabel}>Coordonnées bancaires</Text>
            <Text>IBAN : {invoice.issuerIban}</Text>
            {invoice.issuerBic ? <Text>BIC : {invoice.issuerBic}</Text> : null}
          </View>
        ) : null}

        {/* Pied de page */}
        <Text style={s.footer} fixed>
          {[invoice.footerNote, invoice.legalMentions].filter(Boolean).join("  •  ") ||
            `${invoice.issuerName || "DetailFlow"} — Merci de votre confiance.`}
        </Text>
      </Page>
      {qrBill && qrImage ? (
        <SwissQrPage
          invoice={invoice}
          bill={qrBill}
          qrImage={qrImage}
          s={s}
          q={embeddedFonts ? (qrStylesFacturX ??= createQrStyles(LATO)) : QR_STYLES_CLASSIC}
        />
      ) : null}
    </Document>
  )
}

/* -------------------------------------------------------------------------- */
/*  L107 — QR-facture suisse : récépissé (62 mm) + section paiement (148 mm),  */
/*  105 mm de haut en bas de page A4. Polices du jeu courant (Helvetica, ou    */
/*  Lato incorporée pour Factur-X : PDF/A exige des polices embarquées).      */
/* -------------------------------------------------------------------------- */

const MM = 2.835
const createQrStyles = (f: FontSet) =>
  StyleSheet.create({
    slip: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      height: 105 * MM,
      flexDirection: "row",
      borderTopWidth: 0.5,
      borderTopColor: "#000",
      borderTopStyle: "dashed",
    },
    receipt: {
      width: 62 * MM,
      padding: 5 * MM,
      borderRightWidth: 0.5,
      borderRightColor: "#000",
      borderRightStyle: "dashed",
    },
    payment: { width: 148 * MM, padding: 5 * MM, flexDirection: "row" },
    payLeft: { width: 51 * MM },
    title: { fontSize: 11, ...f.bold, marginBottom: 5 * MM },
    rHead: { fontSize: 6, ...f.bold, marginTop: 3 },
    rVal: { fontSize: 8, lineHeight: 1.2 },
    pHead: { fontSize: 8, ...f.bold, marginTop: 4 },
    pVal: { fontSize: 10, lineHeight: 1.2 },
    qrBox: { width: 46 * MM, height: 46 * MM, position: "relative" },
    qrImg: { width: 46 * MM, height: 46 * MM },
    cross: {
      position: "absolute",
      left: 19.5 * MM,
      top: 19.5 * MM,
      width: 7 * MM,
      height: 7 * MM,
      backgroundColor: "#000",
      borderWidth: 0.5 * MM,
      borderColor: "#fff",
    },
    crossH: { position: "absolute", left: 1.2 * MM, top: 2.5 * MM, width: 3.6 * MM, height: 1.1 * MM, backgroundColor: "#fff" },
    crossV: { position: "absolute", left: 2.45 * MM, top: 1.25 * MM, width: 1.1 * MM, height: 3.6 * MM, backgroundColor: "#fff" },
    amountRow: { flexDirection: "row", marginTop: 4 * MM },
    emptyBox: { borderWidth: 0.75, borderColor: "#000", marginTop: 2 },
  })
type QrStyles = ReturnType<typeof createQrStyles>
const QR_STYLES_CLASSIC = createQrStyles(HELVETICA)
let qrStylesFacturX: QrStyles | null = null

function SwissQrPage({
  invoice,
  bill,
  qrImage,
  s,
  q,
}: {
  invoice: InvoiceRow
  bill: SwissQrBill
  qrImage: string
  s: ReturnType<typeof createStyles>
  q: QrStyles
}) {
  const c = bill.creditor
  const creditorLines = [bill.ibanDisplay, c.name, `${c.street}${c.buildingNumber ? ` ${c.buildingNumber}` : ""}`, `${c.postalCode} ${c.town}`]
  return (
    <Page size="A4" style={s.page}>
      <Text style={s.muted}>
        Facture {invoice.number} — {invoice.issuerName}
      </Text>
      <Text style={[s.muted, { fontSize: 8 }]}>Section paiement à détacher (ligne pointillée).</Text>
      <View style={q.slip}>
        <View style={q.receipt}>
          <Text style={q.title}>Récépissé</Text>
          <Text style={q.rHead}>Compte / Payable à</Text>
          {creditorLines.map((l, i) => (
            <Text key={i} style={q.rVal}>{l}</Text>
          ))}
          {bill.referenceType === "QRR" ? (
            <>
              <Text style={q.rHead}>Référence</Text>
              <Text style={q.rVal}>{bill.referenceDisplay}</Text>
            </>
          ) : null}
          <Text style={q.rHead}>Payable par (nom/adresse)</Text>
          <View style={[q.emptyBox, { width: 52 * MM, height: 20 * MM }]} />
          <View style={q.amountRow}>
            <View style={{ width: 22 * MM }}>
              <Text style={q.rHead}>Monnaie</Text>
              <Text style={q.rVal}>{bill.currency}</Text>
            </View>
            <View>
              <Text style={q.rHead}>Montant</Text>
              <Text style={q.rVal}>{bill.amount}</Text>
            </View>
          </View>
          <Text style={[q.rHead, { textAlign: "right", marginTop: 5 * MM }]}>Point de dépôt</Text>
        </View>
        <View style={q.payment}>
          <View style={q.payLeft}>
            <Text style={q.title}>Section paiement</Text>
            <View style={q.qrBox}>
              <Image src={qrImage} style={q.qrImg} />
              <View style={q.cross}>
                <View style={q.crossH} />
                <View style={q.crossV} />
              </View>
            </View>
            <View style={q.amountRow}>
              <View style={{ width: 22 * MM }}>
                <Text style={q.pHead}>Monnaie</Text>
                <Text style={q.pVal}>{bill.currency}</Text>
              </View>
              <View>
                <Text style={q.pHead}>Montant</Text>
                <Text style={q.pVal}>{bill.amount}</Text>
              </View>
            </View>
          </View>
          <View style={{ width: 87 * MM }}>
            <Text style={[q.pHead, { marginTop: 0 }]}>Compte / Payable à</Text>
            {creditorLines.map((l, i) => (
              <Text key={i} style={q.pVal}>{l}</Text>
            ))}
            {bill.referenceType === "QRR" ? (
              <>
                <Text style={q.pHead}>Référence</Text>
                <Text style={q.pVal}>{bill.referenceDisplay}</Text>
              </>
            ) : null}
            <Text style={q.pHead}>Informations supplémentaires</Text>
            <Text style={q.pVal}>{bill.message}</Text>
            <Text style={q.pHead}>Payable par (nom/adresse)</Text>
            <View style={[q.emptyBox, { width: 65 * MM, height: 25 * MM }]} />
          </View>
        </View>
      </View>
    </Page>
  )
}

type DocumentProps = InvoicePdfData & { qrBill?: SwissQrBill | null; qrImage?: string | null }

export async function renderInvoicePdf(data: InvoicePdfData): Promise<Buffer> {
  if (data.embeddedFonts) registerFacturXFonts()
  const inv = data.invoice
  // Uniquement les factures émises après L107 (issuerLegalForm figé) : le rendu d'une facture plus ancienne ne change pas.
  let qrBill = !inv.issuerLegalForm
    ? null
    : buildSwissQrBill({
        documentType: inv.documentType,
        number: inv.number,
        invoiceId: inv.id,
        issuerCountry: inv.issuerCountry,
        issuerName: inv.issuerName,
        issuerAddress: inv.issuerAddress,
        issuerIban: inv.issuerIban,
        currencyCode: inv.currencyCode,
        balanceCents: inv.status === "cancelled" ? 0 : inv.balanceCents,
      })
  // Facture créditée, même en partie : aucun QR, il réclamerait une somme annulée.
  if (qrBill) {
    const { getIssuedCreditTotalCents } = await import("@/lib/invoice/queries")
    if ((await getIssuedCreditTotalCents(inv.id, inv.companyId)) > 0) qrBill = null
  }
  // Niveau de correction M exigé par la norme SIX ; marge gérée par la mise en page.
  const qrImage = qrBill ? await QRCode.toDataURL(qrBill.payload, { errorCorrectionLevel: "M", margin: 0, width: 600 }) : null
  return renderToBuffer(<InvoiceDocument {...data} qrBill={qrBill} qrImage={qrImage} />)
}
