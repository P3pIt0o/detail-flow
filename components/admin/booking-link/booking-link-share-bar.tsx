"use client"

import { useState } from "react"
import { Check, Code2, Copy, X } from "lucide-react"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { CopyLinkButton, QrCodeButton, ShareLinkButton } from "@/components/admin/booking-hub/link-actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"

/**
 * L108 — Copier le lien · Partager · Code du widget · QR code. L'URL et le code
 * sont calculés côté serveur (slug du tenant connecté), jamais saisis ici.
 */
export function BookingLinkShareBar({ url, scriptSnippet }: { url: string; scriptSnippet: string }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      <div className="col-span-1 flex flex-col gap-2">
        <CopyLinkButton url={url} primary />
      </div>
      <ShareLinkButton url={url} />
      <WidgetCodeButton snippet={scriptSnippet} />
      <QrCodeButton url={url} />
    </div>
  )
}

function WidgetCodeButton({ snippet }: { snippet: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      /* l'utilisateur peut sélectionner le code manuellement. */
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btnOutline}>
        <Code2 className="size-5" aria-hidden="true" />
        Code du widget
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 overflow-y-auto p-5 sm:max-w-md">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle className="text-lg font-semibold">Code du widget</DialogTitle>
              <DialogDescription className="text-pretty">
                Collez ce code dans votre site, à l&apos;endroit où la réservation doit apparaître.
              </DialogDescription>
            </div>
            <DialogClose
              aria-label="Fermer"
              className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-5" aria-hidden="true" />
            </DialogClose>
          </div>
          <pre className="max-h-40 overflow-auto rounded-xl border border-border bg-background p-3 text-xs leading-relaxed text-foreground">
            <code className="break-all whitespace-pre-wrap">{snippet}</code>
          </pre>
          <button type="button" onClick={copy} className={btnPrimary}>
            {copied ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
            {copied ? "Code copié" : "Copier le code"}
          </button>
        </DialogContent>
      </Dialog>
    </>
  )
}
