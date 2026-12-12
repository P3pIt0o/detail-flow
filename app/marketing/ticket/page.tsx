import type { Metadata } from "next"
import { subscribeToTicket } from "./actions"

/** L174 (version rapide) — inscription publique au Ticket DetailFlow (astuce terrain, code partenaire, nouveautés, chaque mardi). */

export const metadata: Metadata = {
  title: "Le Ticket DetailFlow",
  description: "Chaque mardi, une astuce de terrain, un code promo partenaire et les nouveautés DetailFlow. Gratuit, pour les detailers.",
  alternates: { canonical: "/ticket" },
}

const ERREURS: Record<string, string> = {
  email: "Cette adresse e-mail ne semble pas valide : vérifiez-la et réessayez.",
  accord: "Cochez la case d'accord pour recevoir le Ticket, puis validez.",
}

export default async function TicketPage({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const ok = sp.ok === "1"
  const erreur = sp.erreur ? ERREURS[sp.erreur] : null
  return (
    <main className="min-h-screen bg-[#0B1220] px-4 py-10 text-white">
      <div className="mx-auto max-w-md">
        <p className="text-center text-2xl font-extrabold tracking-tight">
          DetailFlow<span className="text-[#3B82FF]">.</span>
        </p>
        <p className="mt-2 text-center font-mono text-xs tracking-[0.14em] text-[#9FB0CE]">LE TICKET DE LA SEMAINE</p>

        <div className="mt-6 bg-white px-6 py-7 text-[#0B1220]">
          <p className="font-mono text-xs tracking-wider text-[#5B667A]">CHAQUE MARDI · GRATUIT</p>
          <h1 className="mt-3 text-[28px] font-extrabold leading-tight tracking-tight">
            Une astuce terrain. Un code promo. <span className="text-[#1F6BFF]">Chaque semaine.</span>
          </h1>
          <ul className="mt-5 divide-y divide-[#EEF1F5] border-y border-dashed border-[#D5DCE6]">
            <li className="py-3 text-[15px] leading-relaxed"><b>Des astuces de terrain</b>, tirées des échanges entre detailers.</li>
            <li className="py-3 text-[15px] leading-relaxed"><b>Des codes promo partenaires</b> sur les produits et accessoires.</li>
            <li className="py-3 text-[15px] leading-relaxed"><b>Les nouveautés DetailFlow</b>, et où les trouver.</li>
          </ul>

          {ok ? (
            <div className="mt-6 rounded-xl bg-[#E6F6EE] p-4 text-[15px] text-[#14532D]" role="status">
              C&apos;est noté. Votre premier ticket arrive mardi à 10 h.
            </div>
          ) : (
            <form action={subscribeToTicket} className="mt-6 flex flex-col gap-4">
              {erreur ? (
                <p className="rounded-xl bg-[#FDECEC] p-3 text-[15px] text-[#8A1C1C]" role="alert">{erreur}</p>
              ) : null}
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                Votre prénom
                <input name="prenom" autoComplete="given-name" maxLength={40} className="h-12 rounded-xl border border-[#CBD3DF] px-3 text-base font-normal" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                Votre e-mail
                <input name="email" type="email" required autoComplete="email" inputMode="email" className="h-12 rounded-xl border border-[#CBD3DF] px-3 text-base font-normal" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                Votre pays
                <select name="pays" defaultValue="FR" className="h-12 rounded-xl border border-[#CBD3DF] bg-white px-3 text-base font-normal">
                  <option value="FR">France</option>
                  <option value="BE">Belgique</option>
                  <option value="CH">Suisse</option>
                  <option value="LU">Luxembourg</option>
                  <option value="AUTRE">Autre pays</option>
                </select>
              </label>
              <input name="site" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
              <label className="flex items-start gap-3 text-[14px] leading-snug text-[#4B5563]">
                <input name="accord" type="checkbox" value="oui" required className="mt-0.5 h-5 w-5 shrink-0" />
                J&apos;accepte de recevoir le Ticket DetailFlow, une fois par semaine. Désinscription en un clic dans chaque e-mail.
              </label>
              <button type="submit" className="h-12 rounded-xl bg-[#0B1220] text-base font-bold text-white">Recevoir le ticket</button>
              <p className="text-xs text-[#5B667A]">
                Votre adresse sert uniquement à envoyer le Ticket. <a href="/confidentialite" className="underline">Confidentialité</a>
              </p>
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
