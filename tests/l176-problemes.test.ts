import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const fichier = readFileSync(join(process.cwd(), "docs", "lots", "L176-medias", "problemes-terrain.md"), "utf8");
const entrees = [...fichier.matchAll(/^## (\d+)\. .+\n(?:Occurrences : (\d+))?/gm)];

describe("L176 problemes-terrain.md", () => {
  it("contient 30 entrées numérotées avec nombre d'occurrences", () => {
    expect(entrees.length).toBe(30);
    entrees.forEach((e, i) => {
      expect(Number(e[1])).toBe(i + 1);
      expect(e[2], `entrée ${e[1]}`).toBeTruthy();
    });
  });
  it("ne contient aucune donnée de membre", () => {
    expect(/Membre \d+/i.test(fichier)).toBe(false);
    expect(/[\w.+-]+@[\w-]+\.[\w.]+/.test(fichier)).toBe(false);
  });
  it("chaque fiche et chaque étape pointe vers un problème existant", () => {
    const ids = new Set(entrees.map((e) => Number(e[1])));
    for (const d of ["kit", "methodes-us", "manuel", "parcours"]) {
      const dir = join(process.cwd(), "content", "formation", d);
      for (const f of readdirSync(dir).filter((x) => x.endsWith(".md"))) {
        const m = readFileSync(join(dir, f), "utf8").match(/^probleme:\s*(\d+)\s*$/m);
        expect(m, `${d}/${f} : champ probleme`).not.toBeNull();
        expect(ids.has(Number(m![1])), `${d}/${f}`).toBe(true);
      }
    }
  });
});
