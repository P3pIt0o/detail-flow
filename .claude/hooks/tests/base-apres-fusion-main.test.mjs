// Kit 2.1.8 : la base du lot suit le dernier commit commun avec main après une fusion de main dans la branche.
//   node --test .claude/hooks/tests/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HOOKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function setup() {
  const root = mkdtempSync(path.join(tmpdir(), "df-kit-base-"))
  const repo = path.join(root, "repo"), home = path.join(root, "home")
  mkdirSync(home); mkdirSync(path.join(repo, ".claude"), { recursive: true })
  const env = { ...process.env, HOME: home, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" }
  const sh = (cmd, args) => spawnSync(cmd, args, { cwd: repo, env, encoding: "utf8" })
  const git = (...a) => { const r = sh("git", a); if (r.status) throw new Error(`git ${a.join(" ")} : ${r.stderr}`); return r.stdout.trim() }
  const lot = (...a) => { const r = sh("node", [".claude/hooks/lot.mjs", ...a]); return { code: r.status, out: `${r.stdout}${r.stderr}` } }
  cpSync(HOOKS, path.join(repo, ".claude", "hooks"), { recursive: true, filter: (p) => !p.includes(`${path.sep}tests`) })
  mkdirSync(path.join(repo, "lib"))
  writeFileSync(path.join(repo, ".gitignore"), ".lot-state\n")
  writeFileSync(path.join(repo, "lib", "a.ts"), "export const a = 1\n")
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "base")
  git("switch", "-q", "-c", "lot/L1-test")
  assert.equal(lot("start", "L1", "--no-baseline").code, 0)
  const state = () => JSON.parse(readFileSync(path.join(repo, ".lot-state", "L1.json"), "utf8"))
  return { repo, git, lot, state, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

test("après fusion de main, la base avance et le travail de main n'est plus compté au lot", () => {
  const t = setup()
  try {
    const base0 = t.state().base
    writeFileSync(path.join(t.repo, "lib", "a.ts"), "export const a = 2\n"); t.git("commit", "-qam", "travail du lot")
    t.git("switch", "-q", "main")
    mkdirSync(path.join(t.repo, "lib", "payments")); writeFileSync(path.join(t.repo, "lib", "payments", "refunds.ts"), "export const r = 1\n")
    t.git("add", "-A"); t.git("commit", "-qm", "autre lot sur main"); const mainHead = t.git("rev-parse", "HEAD")
    t.git("switch", "-q", "lot/L1-test"); t.git("merge", "-q", "--no-edit", "main")
    assert.equal(t.lot("status", "L1").code, 0)
    const st = t.state()
    assert.notEqual(st.base, base0)
    assert.equal(st.base, mainHead)
    assert.equal(st.baseline, undefined)
    const diff = t.git("diff", "--name-only", st.base)
    assert.ok(diff.includes("lib/a.ts")); assert.ok(!diff.includes("lib/payments/refunds.ts"))
    assert.ok(st.history.some((h) => /base mise à jour après fusion de main/.test(h.event)))
  } finally { t.cleanup() }
})

test("sans fusion de main, la base ne bouge pas", () => {
  const t = setup()
  try {
    const base0 = t.state().base
    writeFileSync(path.join(t.repo, "lib", "a.ts"), "export const a = 3\n"); t.git("commit", "-qam", "travail du lot")
    t.git("switch", "-q", "main"); writeFileSync(path.join(t.repo, "lib", "b.ts"), "x\n"); t.git("add", "-A"); t.git("commit", "-qm", "main avance")
    t.git("switch", "-q", "lot/L1-test")
    assert.equal(t.lot("status", "L1").code, 0)
    assert.equal(t.state().base, base0)
  } finally { t.cleanup() }
})
