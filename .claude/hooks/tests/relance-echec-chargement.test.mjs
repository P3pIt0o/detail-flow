// Kit 2.1.9 : un fichier qui échoue seulement au chargement pendant la vérification complète est relancé seul.
//   node --test .claude/hooks/tests/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HOOKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const FAKE_TSC = `#!/usr/bin/env node
// Faux tsc : lit tsc.json (versionné) dans le dossier analysé.
const fs = require("fs"), cwd = process.cwd()
const c = JSON.parse(fs.readFileSync("tsc.json", "utf8"))
if (c.crash) { console.error("Segmentation fault"); process.exit(134) }
const lines = c.errors.map((e) => (c.absolute ? cwd + "/" : "") + e)
if (fs.existsSync(".next")) lines.push(".next/types/page.ts(1,1): error TS2344: cache .next partagé")
if (fs.existsSync("tsconfig.tsbuildinfo")) lines.push("tsconfig.tsbuildinfo(1,1): error TS9999: cache tsbuildinfo partagé")
if (!process.argv.includes("--pretty") || !process.argv.includes("--incremental")) lines.push("x(1,1): error TS9998: options manquantes")
console.log(lines.join("\\n")); process.exit(lines.length ? 2 : 0)
`
const FAKE_VITEST = `#!/usr/bin/env node
// Faux vitest : en vérification complète (« run » sans fichier), tests/a.test.ts échoue AU CHARGEMENT ;
// relancé seul, il passe — sauf si vraiment-casse.txt existe (vrai échec).
const fs = require("fs"), path = require("path")
const o = process.argv.find((a) => a.startsWith("--outputFile=")).slice(13)
const files = process.argv.slice(3).filter((a) => a.endsWith(".test.ts"))
const name = path.join(process.cwd(), "tests", "a.test.ts")
const casse = fs.existsSync("vraiment-casse.txt")
const r = files.length && !casse
  ? { testResults: [{ name, status: "passed", assertionResults: [{ status: "passed", title: "ok", fullName: "ok" }] }], numPassedTests: 1, numFailedTests: 0, numFailedTestSuites: 0 }
  : { testResults: [{ name, status: "failed", assertionResults: [] }], numPassedTests: 0, numFailedTests: 0, numFailedTestSuites: 1 }
fs.writeFileSync(o, JSON.stringify(r))
`

function setup({ base, withBaselineCmd = false }) {
  const root = mkdtempSync(path.join(tmpdir(), "df-kit-test-"))
  const repo = path.join(root, "repo"), home = path.join(root, "home")
  mkdirSync(home); mkdirSync(path.join(repo, ".claude"), { recursive: true })
  const env = { ...process.env, HOME: home, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" }
  const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: repo, env, encoding: "utf8", ...opts })
  const git = (...a) => { const r = sh("git", a); if (r.status) throw new Error(`git ${a.join(" ")} : ${r.stderr}`); return r.stdout }
  const lot = (...a) => { const r = sh("node", [".claude/hooks/lot.mjs", ...a]); return { code: r.status, out: `${r.stdout}${r.stderr}` } }
  cpSync(HOOKS, path.join(repo, ".claude", "hooks"), { recursive: true, filter: (p) => !p.includes(`${path.sep}tests`) })
  mkdirSync(path.join(repo, "node_modules", ".bin"), { recursive: true })
  for (const [n, c] of [["tsc", FAKE_TSC], ["vitest", FAKE_VITEST]]) { const f = path.join(repo, "node_modules", ".bin", n); writeFileSync(f, c); chmodSync(f, 0o755) }
  mkdirSync(path.join(repo, "lib")); mkdirSync(path.join(repo, "tests"))
  writeFileSync(path.join(repo, ".gitignore"), "node_modules\n.lot-state\n.next\ntsconfig.tsbuildinfo\n")
  writeFileSync(path.join(repo, "tsconfig.json"), "{}\n"); writeFileSync(path.join(repo, "vitest.config.ts"), "export default {}\n")
  writeFileSync(path.join(repo, "lib", "a.ts"), "export const a = 1\n")
  writeFileSync(path.join(repo, "tsc.json"), JSON.stringify(base))
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "base")
  git("switch", "-q", "-c", "lot/L1-test")
  assert.equal(lot("start", "L1").code, 0)
  if (withBaselineCmd) assert.equal(lot("baseline", "L1").code, 0)
  writeFileSync(path.join(repo, ".lot-state", "L1.plan.md"), "# Plan\n## Objectif\nx\n## Décisions\n- [x] ok\n## Fichiers\n- `lib/a.ts`\n- `tests/a.test.ts`\n- `tsc.json`\n## Tests\nx\n## Risque : faible\n")
  assert.equal(lot("plan-ready", "L1").code, 0)
  sh("node", [".claude/hooks/dfguard.mjs", "init"])
  const ap = sh("node", [".claude/hooks/dfguard.mjs", "approve", "L1", "--confirm", "oui"])
  assert.equal(lot("begin", "L1").code, 0, ap.stdout + ap.stderr)
  const change = (head, extra = {}) => {
    writeFileSync(path.join(repo, "tsc.json"), JSON.stringify(head))
    writeFileSync(path.join(repo, "lib", "a.ts"), "// déplacement\nexport const a = 2\n")
    writeFileSync(path.join(repo, "tests", "a.test.ts"), "export const t = 1\n")
    if (extra.next) { mkdirSync(path.join(repo, ".next", "types"), { recursive: true }); writeFileSync(path.join(repo, "tsconfig.tsbuildinfo"), "{}") }
    git("add", "-A"); git("commit", "-qm", "lot")
  }
  const state = () => JSON.parse(readFileSync(path.join(repo, ".lot-state", "L1.json"), "utf8"))
  const setState = (f) => { const s = state(); f(s); writeFileSync(path.join(repo, ".lot-state", "L1.json"), JSON.stringify(s)) }
  const cleanup = () => {
    const wts = git("worktree", "list").trim().split("\n").length
    const left = readdirSync(tmpdir()).filter((d) => d.startsWith("df-tsc-")).length
    rmSync(root, { recursive: true, force: true })
    return { wts, left }
  }
  return { repo, lot, change, state, setState, cleanup, sh }
}

test("échec de chargement qui passe seul : vérification OK avec un avertissement", () => {
  const t = setup({ base: { errors: [] } })
  try {
    t.change({ errors: [] })
    const v = t.lot("verify", "L1")
    assert.equal(v.code, 0, v.out)
    assert.match(v.out, /RÉSULTAT : OK/)
    assert.match(v.out, /relancé\(s\) seul\(s\) : tous réussis/)
  } finally { t.cleanup() }
})

test("vrai échec de chargement : la vérification reste en échec", () => {
  const t = setup({ base: { errors: [] } })
  try {
    writeFileSync(path.join(t.repo, "vraiment-casse.txt"), "x")
    t.change({ errors: [] })
    const v = t.lot("verify", "L1")
    assert.match(v.out, /RÉSULTAT : ECHEC/)
    assert.match(v.out, /NOUVEL\(S\) échec/)
  } finally { t.cleanup() }
})
