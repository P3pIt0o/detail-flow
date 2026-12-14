import Link from "next/link"
import { FOR_YOU, KITS, type Kit } from "@/lib/formation/kits/content"

const href = (kit: Kit) => `/api/formation/kits/${kit.id}/pdf`
const linkClass = "fm-link inline-flex min-h-12 items-center px-2 text-sm font-semibold underline"

/** Aperçu de la première page : titre et premières rubriques (décoratif, le titre est répété à côté). */
function Thumbnail({ kit }: { kit: Kit }) {
  const titles = kit.blocks.flatMap((b) => (b.type === "h2" ? [b.text] : []))
  const end = titles.indexOf(FOR_YOU)
  return (
    <div aria-hidden className="fm-line h-[90px] w-16 flex-none overflow-hidden rounded-sm border bg-white p-1 text-[5px] leading-normal text-[#0b1220]">
      <span className="block text-[6px] font-bold text-[#1f6bff]">{kit.document ?? kit.titre}</span>
      {titles.slice(0, end < 0 ? 6 : Math.min(end, 6)).map((title, i) => (
        <span key={i} className="block truncate">{title}</span>
      ))}
    </div>
  )
}

export function KitList({ signedIn }: { signedIn: boolean }) {
  return (
    <ul className="fm-line mt-3 divide-y border-y">
      {KITS.map((kit) => (
        <li key={kit.id} className="fm-line flex min-h-14 items-center gap-3 py-2">
          {signedIn ? <Thumbnail kit={kit} /> : null}
          {/* Sans compte, un seul lien : il reste à droite du titre, même sur téléphone. */}
          <div className={`flex flex-1 gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${signedIn ? "flex-col items-start" : "items-center justify-between"}`}>
            <span>
              <span className="block text-[16px] font-semibold">{kit.titre}</span>
              {signedIn && kit.id === "etat-des-lieux" ? (
                <Link href="/formation/outils/etat-des-lieux" className={`${linkClass} -ml-2`}>Version téléphone à cocher</Link>
              ) : null}
            </span>
            <span className="flex flex-none flex-wrap items-center gap-2">
              {signedIn ? (
                <a href={href(kit)} download className="fm-btn text-sm" aria-label={`Télécharger à mon nom : ${kit.titre}`}>Télécharger à mon nom</a>
              ) : null}
              <a href={`${href(kit)}?v=vierge`} download className={linkClass} aria-label={`Version vierge : ${kit.titre}`}>Version vierge</a>
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}
