import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(process.cwd(), "content", "formation");
const DOSSIERS = ["kit", "methodes-us", "manuel", "parcours"] as const;

type Fiche = { dossier: string; fichier: string; meta: Record<string, string>; corps: string; brut: string };

function charger(dossier: string): Fiche[] {
  const dir = join(ROOT, dossier);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((fichier) => {
      const brut = readFileSync(join(dir, fichier), "utf8");
      const m = brut.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
      const meta: Record<string, string> = {};
      for (const l of (m?.[1] ?? "").split("\n")) {
        const i = l.indexOf(":");
        if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim();
      }
      return { dossier, fichier, meta, corps: m?.[2] ?? "", brut };
    });
}

const toutes = DOSSIERS.flatMap(charger);

function section(f: Fiche, titre: string): string | null {
  const re = new RegExp(`^## ${titre}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m");
  return f.corps.match(re)?.[1] ?? null;
}

describe("L176 contenus de formation : validité générale", () => {
  it("chaque dossier contient des fiches", () => {
    expect(charger("kit").length).toBeGreaterThanOrEqual(8);
    expect(charger("methodes-us").length).toBe(8);
    expect(charger("manuel").length).toBeGreaterThanOrEqual(13);
    expect(charger("parcours").length).toBeGreaterThanOrEqual(10);
  });

  it("id unique, titre, résumé, sections non vides", () => {
    const ids = new Set<string>();
    for (const f of toutes) {
      const nom = `${f.dossier}/${f.fichier}`;
      expect(f.meta.id, nom).toBeTruthy();
      expect(ids.has(f.meta.id), `id en double ${f.meta.id}`).toBe(false);
      ids.add(f.meta.id);
      expect(f.meta.titre, nom).toBeTruthy();
      expect(f.meta.resume, nom).toBeTruthy();
      const sections = f.corps.split(/^## /m).slice(1);
      expect(sections.length, nom).toBeGreaterThan(0);
      for (const s of sections) expect(s.split("\n").slice(1).join("").trim().length, `${nom} section vide`).toBeGreaterThan(0);
    }
  });

  it("aucun emoji, aucune mention d'IA", () => {
    for (const f of toutes) {
      expect(/\p{Extended_Pictographic}/u.test(f.brut), f.fichier).toBe(false);
      expect(/\bIA\b|intelligence artificielle|chatgpt|claude/i.test(f.brut), f.fichier).toBe(false);
    }
  });

  it("aucune donnée de membre : pas de « Membre N », e-mail, numéro de téléphone ni lien Vista", () => {
    for (const f of toutes) {
      expect(/Membre \d+/i.test(f.brut), f.fichier).toBe(false);
      expect(/[\w.+-]+@[\w-]+\.[\w.]+/.test(f.brut), f.fichier).toBe(false);
      expect(/(?:\+33|0)\s?[1-9](?:[\s.]?\d{2}){4}/.test(f.brut), f.fichier).toBe(false);
      expect(/vista/i.test(f.brut), f.fichier).toBe(false);
    }
  });
});

describe("L176 kit commercial", () => {
  const kit = charger("kit");
  it("bloc Message présent et au vouvoiement", () => {
    for (const f of kit) {
      const s = section(f, "Message");
      expect(s, f.fichier).not.toBeNull();
      const bloc = s!.match(/```text\n([\s\S]*?)```/);
      expect(bloc, `${f.fichier} : bloc délimité`).not.toBeNull();
      expect(/(?<![\p{L}\p{N}_])(tu|ton|ta|tes|toi|te)(?![\p{L}\p{N}_])|(?<![\p{L}])t'/iu.test(bloc![1]), `${f.fichier} tutoiement dans le message`).toBe(false);
    }
  });
  it("couvre les messages demandés par la fiche", () => {
    const ids = kit.map((f) => f.meta.id).join(" ");
    for (const mot of ["garage", "revendeur", "cest-cher", "j2", "j7", "avis-google", "manquee", "flotte", "abonnement"])
      expect(ids.includes(mot), mot).toBe(true);
  });
});

describe("L176 décisions du 12/12 : kit pros et légal", () => {
  const kit = charger("kit");
  const email = kit.find((f) => f.meta.id === "kit-sequence-email-pros")!;
  it("séquence e-mail : J0/J+3/J+7, désinscription, objets honnêtes, source CNIL datée", () => {
    expect(email).toBeTruthy();
    expect(/J0[\s\S]*J\+3[\s\S]*J\+7/.test(email.brut)).toBe(true);
    expect(/stop/.test(email.brut)).toBe(true);
    expect(/cnil\.fr/.test(email.brut) && /vérifié le 11\/12\/2026/i.test(email.brut)).toBe(true);
    const objets = section(email, "Objets à tester")!;
    expect(objets.match(/^- /gm)?.length).toBe(3);
    for (const f of kit) {
      const bloc = f.brut.match(/```text\n([\s\S]*?)```/)?.[1] ?? "";
      expect(/urgent|(^|\n)re ?:/i.test(bloc), f.fichier).toBe(false);
    }
    expect(/Jamais « URGENT »/.test(email.brut)).toBe(true);
  });
  it("30 cibles, rappel Meta, réponses aux objections présents", () => {
    const cibles = kit.find((f) => f.meta.id === "kit-liste-30-cibles-pros")!;
    expect(cibles.brut.match(/^\d+\. /gm)?.length).toBe(30);
    expect(kit.some((f) => f.meta.id === "kit-rappel-contact-meta")).toBe(true);
    expect(kit.some((f) => f.meta.id === "kit-reponse-deja-prestataire")).toBe(true);
    expect(kit.some((f) => f.meta.id === "kit-reponse-cest-cher")).toBe(true);
  });
  it("manuel : fiches de la partie 5 présentes, sécurité avec lien INRS daté", () => {
    const ids = charger("manuel").map((f) => f.meta.id).join(" ");
    for (const m of ["taches", "ciel-de-toit", "phares", "dilutions", "microfibres", "controle-final", "hiver", "sante-securite"])
      expect(ids.includes(m), m).toBe(true);
    const s = charger("manuel").find((f) => f.meta.id === "manuel-sante-securite")!;
    expect(/inrs\.fr/.test(s.brut) && /vérifié le 11\/12\/2026/i.test(s.brut)).toBe(true);
  });
  it("avis Google : aucune contrepartie", () => {
    const a = kit.find((f) => f.meta.id === "kit-demande-avis-google")!;
    expect(/jamais de contrepartie/i.test(a.brut)).toBe(true);
  });
});

describe("L176 méthodes US", () => {
  const liens = (f: Fiche) => f.brut.match(/https:\/\/[^\s)]+/g) ?? [];
  it("sections obligatoires et au moins une source https", () => {
    for (const f of charger("methodes-us")) {
      for (const t of ["Le problème", "Le principe", "Pourquoi ça marche", "Comment l'appliquer ici", "Sources"])
        expect(section(f, t), `${f.fichier} : ${t}`).not.toBeNull();
      expect(liens(f).length, f.fichier).toBeGreaterThanOrEqual(1);
      expect(new Set(liens(f)).size, `${f.fichier} : lien en double`).toBe(liens(f).length);
      expect(/http:\/\//.test(f.brut), f.fichier).toBe(false);
    }
  });
  it("aucun montant en euros hors mot « exemple »", () => {
    for (const f of charger("methodes-us"))
      for (const l of f.brut.split("\n"))
        if (/€|\d\s?euros?/i.test(l)) expect(/exemple/i.test(l), `${f.fichier} : ${l}`).toBe(true);
  });
  it.skipIf(process.env.FORMATION_CHECK_LINKS !== "1")("les liens répondent en https", async () => {
    for (const f of charger("methodes-us"))
      for (const url of liens(f)) {
        const r = await fetch(url, { method: "GET", redirect: "follow" });
        expect(r.ok, url).toBe(true);
      }
  }, 120000);
});

describe("L176 manuel technique", () => {
  const manuel = charger("manuel");
  const marques = /koch|k[äa]rcher|gyeon|rupes|autosmart|carpro|alchimie|nilfisk|tornador|puzzi|bigboi|green ?star|labocosmetica|one cut|chemical guys|meguiar/i;
  it("13 pages avec les sections obligatoires et un temps marqué « exemple »", () => {
    expect(manuel.length).toBeGreaterThanOrEqual(13);
    for (const f of manuel) {
      for (const t of ["Le problème", "Ordre de travail", "Outils", "Produits par usage", "Erreurs fréquentes", "Temps"])
        expect(section(f, t), `${f.fichier} : ${t}`).not.toBeNull();
      expect(/exemple/i.test(section(f, "Temps")!), `${f.fichier} : exemple`).toBe(true);
      expect(marques.test(f.brut), `${f.fichier} : marque`).toBe(false);
    }
  });
});

describe("L176 parcours Développer et Structurer", () => {
  const parcours = charger("parcours");
  it("chaque étape a les cinq intertitres et une case à cocher", () => {
    for (const f of parcours) {
      expect(["developper", "structurer"]).toContain(f.meta.parcours);
      for (const t of ["Ce que tu sauras faire à la fin", "Le problème", "La méthode", "L'outil", "La preuve que c'est fait"])
        expect(section(f, t), `${f.fichier} : ${t}`).not.toBeNull();
      expect(/^- \[ \] /m.test(section(f, "La preuve que c'est fait")!), f.fichier).toBe(true);
      const actions = (section(f, "La méthode")!.match(/^\d+\. /gm) ?? []).length;
      expect(actions, `${f.fichier} : 3 à 6 actions`).toBeGreaterThanOrEqual(3);
      expect(actions, `${f.fichier} : 3 à 6 actions`).toBeLessThanOrEqual(6);
    }
  });
  it("les deux parcours sont présents", () => {
    expect(parcours.some((f) => f.meta.parcours === "developper")).toBe(true);
    expect(parcours.some((f) => f.meta.parcours === "structurer")).toBe(true);
  });
});
