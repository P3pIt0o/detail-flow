"use client"

import { useRef, useState } from "react"
import { upload } from "@vercel/blob/client"
import { Loader2, Trash2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { saveBookingLinkImage } from "@/app/admin/(dashboard)/mon-lien/actions"
import { bookingLinkImagePrefix, bookingLinkImageSrc } from "@/lib/booking-link/settings"

const ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"])
const MAX_IMAGE_BYTES = 6 * 1024 * 1024 // 6 Mo

/**
 * L108 — Bannière ou logo du lien : upload direct navigateur → Blob PRIVÉ
 * (préfixe imposé par le serveur), puis enregistrement immédiat via
 * saveBookingLinkImage. L'image est ensuite servie par la route publique
 * (par slug, jamais par pathname).
 */
export function BookingLinkImageField({
  kind,
  label,
  hint,
  value,
  fallbackSrc,
  fallbackLabel,
  companyId,
  slug,
  onChange,
}: {
  kind: "banner" | "logo"
  label: string
  hint: string
  value: string | null
  fallbackSrc: string | null
  fallbackLabel: string
  companyId: number
  slug: string
  onChange: (next: string | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function persist(next: string | null) {
    const res = await saveBookingLinkImage(kind, next)
    if (!res.ok) {
      setError(res.error)
      return
    }
    onChange(next)
  }

  async function handleFile(file: File) {
    setError(null)
    if (!ALLOWED_TYPES.has(file.type)) {
      setError("Format non supporté (JPG, PNG ou WEBP uniquement).")
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Image trop lourde (6 Mo maximum).")
      return
    }
    setBusy(true)
    try {
      const ext = (file.name.split(".").pop() ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
      const result = await upload(`${bookingLinkImagePrefix(companyId)}${kind}-${Date.now()}.${ext}`, file, {
        access: "private",
        handleUploadUrl: "/api/admin/booking-link-image",
      })
      await persist(result.pathname)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Échec de l'envoi de l'image.")
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setError(null)
    setBusy(true)
    try {
      await persist(null)
    } finally {
      setBusy(false)
    }
  }

  const src = value ? bookingLinkImageSrc(slug, kind, value) : fallbackSrc

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex shrink-0 items-center justify-center overflow-hidden border border-border bg-muted text-[11px] text-muted-foreground",
            kind === "banner" ? "aspect-[3/1] w-28 rounded-lg" : "size-14 rounded-xl",
            busy && "opacity-50",
          )}
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- route publique de l'image
            <img src={src} alt="" className={cn("size-full", kind === "banner" ? "object-cover" : "object-contain")} />
          ) : (
            "Aucune"
          )}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? (
              <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="mr-1 size-4" aria-hidden="true" />
            )}
            {busy ? "Envoi…" : value ? "Changer" : "Choisir une image"}
          </Button>
          {value && !busy && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void remove()}>
              <Trash2 className="mr-1 size-4 text-destructive" aria-hidden="true" />
              Retirer
            </Button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleFile(file)
          e.target.value = ""
        }}
      />
      <p className="text-xs text-muted-foreground">{value ? hint : `${fallbackLabel} ${hint}`}</p>
      <p className="text-xs text-muted-foreground">L&apos;image est appliquée sur votre lien dès son envoi.</p>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
