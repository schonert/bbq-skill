import { execFileSync } from "node:child_process"
import { chmodSync, copyFileSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"
import pkg from "../../package.json" with { type: "json" }

// Merging the Thinpack files directly hides their embedded app from Thinpack's
// loader. Give each launcher the same bytes we ship for native installs.
export function buildLauncher(dir, platform, arch) {
  const archive = readFileSync(`release/bbq-${pkg.version}-${platform}-${arch}.gz`)
  writeFileSync(join(dir, "bbq-native"), gunzipSync(archive))
  copyFileSync(new URL("./main.go", import.meta.url), join(dir, "main.go"))
  const launcher = join(dir, "launcher-" + arch)
  execFileSync("go", ["build", "-trimpath", "-buildvcs=false", "-ldflags=-s -w -buildid=", "-o", launcher, "main.go"], {
    cwd: dir, stdio: "inherit",
    env: { ...process.env, GOWORK: "off", CGO_ENABLED: "0", GOOS: platform, GOARCH: arch === "x64" ? "amd64" : arch }
  })
  return launcher
}

export function buildUniversal(dir, license) {
  const intel = buildLauncher(dir, "darwin", "x64")
  const arm = buildLauncher(dir, "darwin", "arm64")
  execFileSync("llvm-lipo", ["-create", intel, arm, "-output", "bbq"], { cwd: dir })
  chmodSync(join(dir, "bbq"), 0o755)
  const go = execFileSync("go", ["env", "GOROOT"], { encoding: "utf8" }).trim()
  copyFileSync(join(go, "LICENSE"), join(dir, "Go-LICENSE.txt"))
  copyFileSync(join(go, "PATENTS"), join(dir, "Go-PATENTS.txt"))
  copyFileSync(license, join(dir, "Thinpack-LICENSE.txt"))
  const name = `bbq-${pkg.version}-darwin-universal.zip`
  // Start with an empty archive so a local rebuild can never retain old entries.
  execFileSync("zip", ["-qX9", name, "bbq", "Go-LICENSE.txt", "Go-PATENTS.txt", "Thinpack-LICENSE.txt"], { cwd: dir })
  copyFileSync(join(dir, name), join("release", name))
  console.log(join("release", name))
}
