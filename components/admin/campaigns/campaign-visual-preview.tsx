/** Aperçu CSS d'un visuel (4:5 ou 9:16) : photo + bandeau aux couleurs de la page. */
export function CampaignVisualPreview({
  photoUrl,
  title,
  price,
  zone,
  accent,
  format,
  className,
}: {
  photoUrl: string
  title: string
  price: string
  zone: string
  accent: string
  format: "feed" | "story"
  className?: string
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-lg bg-black text-white ${format === "feed" ? "aspect-[4/5]" : "aspect-[9/16]"} ${className ?? ""}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photoUrl} alt="" className="absolute inset-0 size-full object-cover" />
      <div className="absolute inset-x-0 bottom-0 p-2 text-[11px] leading-tight" style={{ backgroundColor: `${accent}e6` }}>
        <b className="block text-[13px]">{title}</b>
        dès {price}
        {format === "feed" ? " · " : <br />}
        {zone}
      </div>
    </div>
  )
}
