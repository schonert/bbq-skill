// Run after pack:standalone -- --with-macos, or against a release on macOS.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"
import { gunzipSync } from "node:zlib"
import { buildLauncher } from "../scripts/macos/build.mjs"
import pkg from "../package.json" with { type: "json" }

const mac = process.platform === "darwin"
const archive = resolve(`release/bbq-${pkg.version}-darwin-universal.zip`)
const native = (platform, arch) => gunzipSync(readFileSync(`release/bbq-${pkg.version}-${platform}-${arch}.gz`))

test("the universal ZIP contains both native executables and installs only the matching one", t => {
  const home = mkdtempSync(join(tmpdir(), "bbq universal "))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  execFileSync("unzip", ["-q", archive], { cwd: home })
  assert.deepEqual(readdirSync(home).sort(), ["Go-LICENSE.txt", "Go-PATENTS.txt", "Thinpack-LICENSE.txt", "bbq"])
  const universal = join(home, "bbq")
  accessSync(universal, constants.X_OK)
  const lipo = mac ? "lipo" : "llvm-lipo"
  for (const [arch, cpu] of [["arm64", "arm64"], ["x64", "x86_64"]]) {
    const executable = native("darwin", arch)
    const file = join(home, "native-" + cpu)
    writeFileSync(file, executable)
    execFileSync(lipo, [file, "-verify_arch", cpu])
    const slice = join(home, cpu)
    execFileSync(lipo, [universal, "-thin", cpu, "-output", slice])
    assert.ok(readFileSync(slice).includes(executable), "Missing native executable for " + cpu)
  }

  // Ubuntu exercises the same launcher around its own executable. On a Mac
  // exercise the downloaded universal file directly, including its permissions.
  const launcher = mac ? universal : buildLauncher(home, process.platform, process.arch)
  const temp = join(home, "temp")
  mkdirSync(temp)
  const run = (...args) => execFileSync(launcher, args, {
    env: { HOME: home, TMPDIR: temp, PATH: "/usr/bin:/bin" }, cwd: home, stdio: "pipe", encoding: "utf8", timeout: 20000
  })
  assert.equal(run("--version").trim(), pkg.version)
  assert.throws(() => run("setup", "--bad-option"), { status: 1 })
  assert.deepEqual(readdirSync(temp), [])
  run("setup", "--no-links")
  const installed = join(home, ".local/share/bbq/current/plugin/dist/bbq")
  assert.ok(readFileSync(installed).equals(native(process.platform, process.arch)))
  assert.match(run("doctor"), /passed/)
  assert.deepEqual(readdirSync(temp), [])
})
