"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Save, Upload, ImageIcon, Trash2, ExternalLink, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { saveInvoicingSettings } from "@/app/admin/(dashboard)/parametres/actions"
import { FieldHelp } from "@/components/admin/settings/field-help"
import { MoreOptions, StickySaveBar } from "@/components/admin/settings/more-options"
import {
  exemptionNoteToSave,
  exemptionPlaceholder,
  followExemptionContext,
  getExemptionMentions,
  resolveExemptionField,
} from "@/lib/billing/exemption-mentions"
import { withTenant } from "@/lib/tenant-link"

const inputClass =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
const labelClass = "mb-1.5 block text-sm font-medium text-foreground"
const cardClass = "rounded-2xl border border-border bg-card p-5"

type Props = {
  invoiceCompanyAddress: string
  invoiceSiret: string
  invoiceIban: string
  invoiceBic: string
  vatEnabled: boolean
  vatRate: string
  vatExemptNote: string | null
  invoicePrefix: string
  invoiceDueDays: number
  invoiceFooterNote: string
  invoiceLegalMentions: string
  invoiceEmailSubject: string
  invoiceEmailBody: string
  invoiceLogoPathname: string | null
  // Contexte du profil vendeur (lecture seule) pour proposer des mentions
  // d'exonération adaptées. Optionnels pour rétrocompatibilité.
  sellerCountry?: string
  sellerVatStatus?: string
  /** L107 : archive du journal des encaissements (propriétaire et administrateurs). */
  canExportJournal?: boolean
  /** Entreprise de l'URL (`?tenant=`), conservée sur le lien de téléchargement. */
  tenantParam?: string | null
}

export function InvoicingSettings(props: Props) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [companyAddress, setCompanyAddress] = useState(props.invoiceCompanyAddress)
  const [siret, setSiret] = useState(props.invoiceSiret)
  const [iban, setIban] = useState(props.invoiceIban)
  const [bic, setBic] = useState(props.invoiceBic)
  const [vatEnabled, setVatEnabled] = useState(props.vatEnabled)
  const [vatRate, setVatRate] = useState(props.vatRate)
  // L194 : valeur proposée selon le pays ; la base n'est modifiée qu'à l'enregistrement.
  const sellerStatus = props.sellerVatStatus ?? (props.vatEnabled ? "subject" : "exempt")
  const [initialNote, setInitialNote] = useState(() =>
    resolveExemptionField({ country: props.sellerCountry, vatStatus: sellerStatus, stored: props.vatExemptNote }),
  )
  const [savedNote, setSavedNote] = useState(initialNote.saved)
  const [vatExemptNote, setVatExemptNote] = useState(initialNote.shown)
  // Le profil vendeur est sur le même écran : pays ou statut TVA changé = proposition recalculée.
  const noteContext = `${props.sellerCountry}|${sellerStatus}`
  const [seenContext, setSeenContext] = useState(noteContext)
  if (noteContext !== seenContext) {
    const next = followExemptionContext({
      country: props.sellerCountry,
      vatStatus: sellerStatus,
      saved: savedNote,
      value: vatExemptNote,
      proposed: initialNote.shown,
    })
    setSeenContext(noteContext)
    setInitialNote(next.initial)
    setVatExemptNote(next.value)
  }
  const [prefix, setPrefix] = useState(props.invoicePrefix)
  const [dueDays, setDueDays] = useState(String(props.invoiceDueDays))
  const [footerNote, setFooterNote] = useState(props.invoiceFooterNote)
  const [legalMentions, setLegalMentions] = useState(props.invoiceLegalMentions)
  const [emailSubject, setEmailSubject] = useState(props.invoiceEmailSubject)
  const [emailBody, setEmailBody] = useState(props.invoiceEmailBody)
  const [logoPathname, setLogoPathname] = useState<string | null>(props.invoiceLogoPathname)

  // Propositions de mentions d'exonération (PURE) selon pays + statut vendeur.
  const exemption = getExemptionMentions({
    country: props.sellerCountry,
    vatStatus: props.sellerVatStatus ?? (props.vatEnabled ? "subject" : "exempt"),
  })

  async function handleUpload(file: File) {
    setError(null)
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/admin/logo", { method: "POST", body: fd })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || "Échec de l'upload.")
        return
      }
      setLogoPathname(json.pathname)
      setNotice("Logo téléversé. N'oubliez pas d'enregistrer.")
    } catch {
      setError("Échec de l'upload du logo.")
    } finally {
      setUploading(false)
    }
  }

  const noteToSave = exemptionNoteToSave({
    vatEnabled,
    value: vatExemptNote,
    proposed: initialNote.shown,
    saved: savedNote,
  })
  const noteNotSaved = initialNote.shown !== initialNote.saved && savedNote === initialNote.saved && savedNote !== ""

  const payload = {
    invoiceCompanyAddress: companyAddress,
    invoiceSiret: siret,
    invoiceIban: iban,
    invoiceBic: bic,
    vatEnabled,
    vatRate,
    vatExemptNote: noteToSave,
    invoicePrefix: prefix,
    invoiceDueDays: Number.parseInt(dueDays, 10) || 0,
    invoiceFooterNote: footerNote,
    invoiceLegalMentions: legalMentions,
    invoiceEmailSubject: emailSubject,
    invoiceEmailBody: emailBody,
    invoiceLogoPathname: logoPathname,
  }
  const snapshot = JSON.stringify(payload)
  // Une mention proposée mais non enregistrée active la barre dès l'ouverture.
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify({ ...payload, vatExemptNote: savedNote }))
  // La barre ne se fixe que si CE formulaire est modifié : le profil vendeur,
  // au-dessus, a son propre bouton.
  const dirty = snapshot !== savedSnapshot
  // Après un enregistrement réussi, la barre reste fixée le temps de lire la confirmation.
  const [justSaved, setJustSaved] = useState(false)
  const pinned = dirty || pending || justSaved

  function save() {
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const res = await saveInvoicingSettings(payload)
      if (!res.ok) {
        setError(res.error || "Erreur lors de l'enregistrement.")
        return
      }
      setSavedSnapshot(snapshot)
      setSavedNote(payload.vatExemptNote)
      setNotice("Paramètres de facturation enregistrés.")
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 5000)
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      {/* Logo */}
      <div id="reglage-logo-factures" className={cardClass}>
        <h2 className="mb-1 text-base font-semibold text-foreground">Logo des factures</h2>
        <p className="mb-4 text-sm text-muted-foreground text-pretty">
          Affiché en haut de vos factures PDF (PNG ou JPG, max 2 Mo). Il est indépendant du logo du
          site (« Ma page de réservation ») : vous pouvez en utiliser un différent ici, ou
          téléverser le même.
        </p>
        <div className="flex items-center gap-4">
          <div className="flex h-20 w-32 items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
            {logoPathname ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/admin/logo?pathname=${encodeURIComponent(logoPathname)}`}
                alt="Logo de l'entreprise"
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <ImageIcon className="h-6 w-6 text-muted-foreground" />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleUpload(f)
              }}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {logoPathname ? "Remplacer" : "Téléverser"}
            </Button>
            {logoPathname && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setLogoPathname(null)
                  setNotice("Logo retiré. Enregistrez pour confirmer.")
                }}
              >
                <Trash2 className="mr-2 h-4 w-4" /> Retirer
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Coordonnées légales */}
      <div className={cardClass}>
        <h2 className="mb-4 text-base font-semibold text-foreground">Coordonnées légales</h2>
        <div className="space-y-4">
          <div id="inv-address" className="scroll-mt-24 rounded-lg transition-colors">
            <label className={labelClass}>Adresse de facturation</label>
            <textarea
              value={companyAddress}
              onChange={(e) => setCompanyAddress(e.target.value)}
              rows={2}
              placeholder="12 rue des Ateliers, 75000 Paris"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-muted-foreground text-pretty">
              Adresse légale imprimée sur vos factures. Distincte de l&apos;adresse de départ
              utilisée pour le calcul des frais de déplacement (« Mon entreprise », onglet « Lieu »).
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass}>SIRET</label>
              <input value={siret} onChange={(e) => setSiret(e.target.value)} className={inputClass} placeholder="123 456 789 00012" />
            </div>
          </div>
          <div id="inv-bank" className="grid scroll-mt-24 gap-4 rounded-lg transition-colors sm:grid-cols-2">
            <div>
              <label className={labelClass}>IBAN</label>
              <input value={iban} onChange={(e) => setIban(e.target.value)} className={inputClass} placeholder="FR76 ..." />
            </div>
            <div>
              <label className={labelClass}>BIC</label>
              <input value={bic} onChange={(e) => setBic(e.target.value)} className={inputClass} placeholder="ABCDFRPP" />
            </div>
          </div>
        </div>
      </div>

      {/* TVA */}
      <div id="reglage-tva" className={cardClass}>
        <h2 className="mb-4 text-base font-semibold text-foreground">TVA</h2>
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={vatEnabled}
            onChange={(e) => setVatEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-border accent-primary"
          />
          <span className="text-sm text-foreground">Appliquer la TVA sur les factures</span>
        </label>
        {vatEnabled ? (
          <div className="mt-4 max-w-xs">
            <label className={labelClass}>Taux de TVA (%)</label>
            <input value={vatRate} onChange={(e) => setVatRate(e.target.value)} className={inputClass} placeholder="20" inputMode="decimal" />
          </div>
        ) : (
          <div id="inv-vat" className="mt-4 scroll-mt-24 rounded-lg transition-colors">
            <label className={`${labelClass} flex items-center gap-1.5`}>
              Mention d&apos;exonération
              <FieldHelp field="exemptionMention" />
            </label>

            {/* Propositions adaptées au pays + statut. Jamais appliquées
                automatiquement : l'utilisateur clique « Utiliser cette mention »
                et peut toujours modifier le texte ensuite. */}
            {exemption.applicable && exemption.proposals.length > 0 && (
              <div className="mb-3 space-y-2">
                {exemption.proposals.map((p, i) => (
                  <div key={i} className="rounded-lg border border-border bg-background p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">{p.caseLabel}</p>
                        <p className="mt-0.5 truncate font-mono text-sm text-foreground">{p.mention}</p>
                        <p className="mt-1 text-xs text-muted-foreground leading-relaxed text-pretty">
                          {p.explanation}
                        </p>
                        {p.source && (
                          <a
                            href={p.source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" /> {p.source.label}
                          </a>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => {
                          setVatExemptNote(p.mention)
                          setNotice("Mention insérée. Vous pouvez la modifier, puis enregistrer.")
                        }}
                      >
                        <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Utiliser
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {exemption.note && (
              <p className="mb-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 text-pretty">
                {exemption.note}
              </p>
            )}

            <input
              value={vatExemptNote}
              onChange={(e) => setVatExemptNote(e.target.value)}
              className={inputClass}
              placeholder={exemptionPlaceholder(props.sellerCountry)}
            />
            <p className="mt-1 text-xs text-muted-foreground text-pretty">
              La mention reste entièrement modifiable. Adaptez-la à votre situation réelle.
            </p>
            {noteNotSaved && (
              <p role="alert" className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 text-pretty">
                {vatExemptNote === ""
                  ? `Tant que ce champ reste vide, vos factures gardent la mention enregistrée : « ${savedNote} ».`
                  : "Vos factures gardent l’ancienne mention tant que vous n’avez pas enregistré."}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Numérotation & échéance */}
      <div className={cardClass}>
        <h2 className="mb-4 text-base font-semibold text-foreground">Numérotation &amp; échéance</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div id="inv-numbering" className="scroll-mt-24 rounded-lg transition-colors">
            <label className={`${labelClass} flex items-center gap-1.5`}>
              Préfixe de numéro
              <FieldHelp field="numbering" />
            </label>
            <input value={prefix} onChange={(e) => setPrefix(e.target.value)} className={inputClass} placeholder="FAC" />
            <p className="mt-1 text-xs text-muted-foreground">Exemple : {(prefix || "FAC").toUpperCase()}-{new Date().getFullYear()}-0001</p>
          </div>
          <div id="inv-duedays" className="scroll-mt-24 rounded-lg transition-colors">
            <label className={`${labelClass} flex items-center gap-1.5`}>
              Délai de paiement (jours)
              <FieldHelp field="paymentTerms" />
            </label>
            <input value={dueDays} onChange={(e) => setDueDays(e.target.value)} className={inputClass} inputMode="numeric" placeholder="30" />
          </div>
        </div>
      </div>

      {props.canExportJournal && (
        <div className={cardClass}>
          <h2 className="mb-2 text-base font-semibold text-foreground">Journal des encaissements</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Chaque paiement enregistré sur une facture est inscrit dans un journal chaîné.
          </p>
          {/* Lien simple : le fichier est téléchargé par le navigateur. */}
          <a
            href={withTenant("/api/factures/journal", props.tenantParam ?? null)}
            download
            className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Télécharger l&apos;archive (CSV)
          </a>
        </div>
      )}

      <MoreOptions hint="mentions sur la facture, e-mail d'envoi">
      {/* Mentions PDF */}
      <div className={cardClass}>
        <h2 className="mb-4 text-base font-semibold text-foreground">Mentions sur la facture</h2>
        <div className="space-y-4">
          <div>
            <label className={labelClass}>Note de bas de page</label>
            <input
              value={footerNote}
              onChange={(e) => setFooterNote(e.target.value)}
              className={inputClass}
              placeholder="Merci de votre confiance."
            />
          </div>
          <div>
            <label className={`${labelClass} flex items-center gap-1.5`}>
              Mentions légales
              <FieldHelp field="lateFees" label="Pénalités de retard" />
              <FieldHelp field="fixedIndemnity" label="Indemnité forfaitaire" />
            </label>
            <textarea
              value={legalMentions}
              onChange={(e) => setLegalMentions(e.target.value)}
              rows={2}
              className={inputClass}
              placeholder="Pénalités de retard : 3× le taux d'intérêt légal. Indemnité forfaitaire de recouvrement : 40 €."
            />
          </div>
        </div>
      </div>

      {/* Email d'envoi */}
      <div className={cardClass}>
        <h2 className="mb-1 text-base font-semibold text-foreground">
          Email accompagnant la facture
        </h2>
        <p className="mb-2 text-sm text-muted-foreground text-pretty">
          Texte de l&apos;email envoyé à votre client lorsque vous lui transmettez une facture par
          email (la facture PDF est jointe automatiquement). Laissez vide pour utiliser le message
          par défaut.
        </p>
        <p className="mb-4 text-sm text-muted-foreground">
          Variables remplacées automatiquement :{" "}
          <code className="text-foreground">{"{{client}}"}</code> (nom du client),{" "}
          <code className="text-foreground">{"{{numero}}"}</code> (numéro de facture),{" "}
          <code className="text-foreground">{"{{entreprise}}"}</code> (nom de votre entreprise).
          <br />
          Exemple d&apos;objet : <em>Facture {"{{numero}}"} — {"{{entreprise}}"}</em>.
        </p>
        <div className="space-y-4">
          <div>
            <label className={labelClass}>Objet (facultatif)</label>
            <input
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              className={inputClass}
              placeholder="Facture {{numero}} — {{entreprise}}"
            />
          </div>
          <div>
            <label className={labelClass}>Message (facultatif)</label>
            <textarea
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              rows={3}
              className={inputClass}
              placeholder="Bonjour {{client}}, veuillez trouver ci-joint votre facture {{numero}}."
            />
          </div>
        </div>
      </div>
      </MoreOptions>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>
      )}
      {notice && (
        <div className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-foreground">{notice}</div>
      )}

      <StickySaveBar pinned={pinned}>
        <Button onClick={save} disabled={pending} className="w-full sm:w-auto">
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Enregistrer la facturation
        </Button>
        {/* Sur mobile, le retour reste visible avec le bouton fixe. */}
        {pinned && (error || notice) ? (
          <span role="status" className={`text-sm sm:hidden ${error ? "text-destructive" : "text-primary"}`}>
            {error ?? notice}
          </span>
        ) : null}
      </StickySaveBar>
    </div>
  )
}
