import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { FormationShell } from "@/components/formation/shell"
import { getFormationUser } from "@/lib/formation/session"
import { requestFormationLink } from "../actions"

export const metadata: Metadata = {
  title: "Accéder à la formation DetailFlow",
  description: "Crée ton accès gratuit : un prénom, un e-mail, un lien de connexion.",
  alternates: { canonical: "/formation/connexion" },
  robots: { index: false },
}

const ERREURS: Record<string, string> = {
  email: "Cette adresse e-mail ne semble pas valide : vérifie-la et réessaie.",
  prenom: "Indique ton prénom pour continuer.",
}

export default async function Connexion({ searchParams }: { searchParams: Promise<{ envoye?: string; erreur?: string }> }) {
  if (await getFormationUser()) redirect("/formation")
  const sp = await searchParams
  const erreur = sp.erreur ? ERREURS[sp.erreur] : null
  return (
    <FormationShell active={null} signedIn={false}>
      <div className="mx-auto max-w-md">
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">Ton accès gratuit à la formation</h1>
        {sp.envoye === "1" ? (
          <div className="fm-card mt-6 p-5" role="status">
            <p className="text-[17px] font-semibold">Regarde ta boîte e-mail.</p>
            <p className="fm-muted mt-2 text-[16px]">Si l&apos;adresse est correcte, un lien de connexion vient de partir. Il est valable 15 minutes et ne fonctionne qu&apos;une fois. Rien reçu ? Réessaie dans 15 minutes.</p>
          </div>
        ) : (
          <form action={requestFormationLink} className="fm-card mt-6 flex flex-col gap-4 p-5">
            {erreur ? <p role="alert" className="rounded-lg p-3 text-[15px]" style={{ background: "#fdecec", color: "#8a1c1c" }}>{erreur}</p> : null}
            <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
              Ton prénom
              <input name="prenom" required autoComplete="given-name" maxLength={40} className="fm-field" />
            </label>
            <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
              Ton e-mail
              <input name="email" type="email" required autoComplete="email" inputMode="email" className="fm-field" />
            </label>
            <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
              Ton pays
              <select name="pays" defaultValue="FR" className="fm-field">
                <option value="FR">France</option>
                <option value="BE">Belgique</option>
                <option value="CH">Suisse</option>
                <option value="LU">Luxembourg</option>
                <option value="AUTRE">Autre pays</option>
              </select>
            </label>
            <input name="site" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
            <label className="flex items-start gap-3 text-[15px] leading-snug">
              <input name="ticket" type="checkbox" value="oui" className="mt-0.5 h-5 w-5 shrink-0" />
              Recevoir le Ticket DetailFlow chaque semaine, avec les nouveautés. Désinscription en un clic. Envoyé en France, Belgique, Suisse et Luxembourg.
            </label>
            <button type="submit" className="fm-btn">Recevoir mon lien de connexion</button>
            <p className="fm-muted text-sm">
              Ton prénom, ton e-mail et ton pays servent à gérer ton accès. <a href="/confidentialite" className="underline">Confidentialité</a>
            </p>
            <p className="fm-muted text-sm">Déjà un accès ou un compte DetailFlow ? Utilise la même adresse : le lien te reconnecte.</p>
            <p className="fm-muted text-sm">
              Si tu n&apos;avais jamais confirmé ton e-mail, ton ancien mot de passe est effacé : recrée-le avec{" "}
              <a href="/admin/mot-de-passe-oublie" className="underline">mot de passe oublié</a>.
            </p>
          </form>
        )}
      </div>
    </FormationShell>
  )
}
