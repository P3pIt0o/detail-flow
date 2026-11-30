import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { PrintButton } from "./copy-button"

/**
 * L121 — document imprimable (« Télécharger en PDF » = impression du
 * navigateur). À l'impression, seul le document est visible.
 */
const PRINT_CSS = `@media print{body *{visibility:hidden!important}#df-print,#df-print *{visibility:visible!important}#df-print{position:absolute;left:0;top:0;width:100%;margin:0;border:0;box-shadow:none}@page{margin:14mm}}`

export function Printable({ backHref, backLabel, children }: { backHref: string; backLabel: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={backHref} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
          <ChevronLeft className="size-4" aria-hidden="true" />
          {backLabel}
        </Link>
        <PrintButton />
      </div>
      <p className="text-xs text-muted-foreground print:hidden">Dans la fenêtre d&apos;impression, choisissez « Enregistrer au format PDF ».</p>
      <article id="df-print" className="rounded-xl border border-border bg-white p-6 text-[15px] leading-relaxed text-slate-900 sm:p-10">
        {children}
      </article>
    </div>
  )
}
