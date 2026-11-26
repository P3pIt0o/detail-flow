"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

export function AcquisitionCopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!text}
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 2000)
      }}
    >
      {done ? (
        "Copié"
      ) : (
        <>
          Copier<span className="hidden sm:inline"> la liste</span>
        </>
      )}
    </Button>
  )
}
