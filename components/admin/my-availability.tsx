"use client"

import { useState } from "react"
import { CalendarCheck, Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/** L103 — « Mes disponibilités » (repris de GroomFlow L227) : message prêt à copier, rien n'est réservé. */
export function MyAvailability({ text }: { text: string | null }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Copie refusée par le navigateur : le texte reste sélectionnable dans la zone.
    }
  }

  return (
    <>
      <Button variant="outline" className="h-11 w-full sm:h-9 sm:w-auto" onClick={() => setOpen(true)}>
        <CalendarCheck className="size-4" /> Mes disponibilités
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mes disponibilités</DialogTitle>
            <DialogDescription>Message à copier pour un client. Rien n&apos;est réservé.</DialogDescription>
          </DialogHeader>
          {text ? (
            <>
              <textarea
                readOnly
                value={text}
                rows={5}
                className="w-full rounded-lg border border-input bg-transparent p-3 text-sm text-foreground"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button onClick={copy} className="h-11">
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copié" : "Copier le message"}
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Aucune disponibilité dans les 14 prochains jours.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
