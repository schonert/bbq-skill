import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"
import { plugins } from "../build-panel.mjs"
import { standaloneTarget, stable } from "../release.mjs"
import { buildUniversal } from "./macos/build.mjs"
import pkg from "../package.json" with { type: "json" }

// The host compiler can also link other targets using their verified offline kits.
const compilerVersion = "0.8.15"
const compilers = {
  "linux-x64": ["x86_64-unknown-linux-gnu", "60a7f1b5de4f5216a8ef3191e4a44210045c2750950e2762a1d0ac33bcd76d22"],
  "linux-arm64": ["aarch64-unknown-linux-gnu", "a72b19e76f79785a42f35114263e5e474d329a9f54571f1797cd80bd4c2e2503"],
  "darwin-x64": ["x86_64-apple-darwin", "0d9cc0391f515f4e14730d6b4f58b7612f5f3eb205de649ac50dbcd4a43be9a4"],
  "darwin-arm64": ["aarch64-apple-darwin", "420cdf76cdcbe504707064a29cbf204339bf3d4a5798e3d05ef02bd2451bfb5b"]
}
const { values } = parseArgs({ options: { "with-macos": { type: "boolean" } } })
const host = standaloneTarget()
if (!compilers[host] || !stable.test(pkg.version)) throw new Error("Unsupported platform or BBQ version.")
const temp = mkdtempSync(join(tmpdir(), "bbq-build-"))
function compiler(target) {
  const [triple, checksum] = compilers[target]
  const file = `thinpack-${compilerVersion}-${triple}.tar.gz`
  const archive = join(temp, file)
  if (target === host && process.env.THINPACK_ARCHIVE) copyFileSync(process.env.THINPACK_ARCHIVE, archive)
  else execFileSync("curl", ["-q", "-fsSL", "--retry", "3", "-o", archive,
    `https://github.com/thinpack-js/thinpack.js/releases/download/v${compilerVersion}/${file}`])
  if (createHash("sha256").update(readFileSync(archive)).digest("hex") !== checksum) throw new Error("Bad checksum for " + file)
  execFileSync("tar", ["-xzf", archive, "-C", temp])
  return join(temp, file.slice(0, -7), "thinpack")
}

function resources(tool) {
  // Use npm's allowlist and exclude the Node executable and separately embedded panel.
  const [pack] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], { encoding: "utf8" }))
  const files = {}
  for (const { path } of pack.files) {
    if (!/^(\.agents|plugin|skills)\//.test(path) || ["plugin/dist/bbq.cjs", "plugin/dist/panel.html", "plugin/mcp.json"].includes(path)) continue
    files[path] = readFileSync(path, "utf8")
  }
  files["plugin/assets/Thinpack-LICENSE.txt"] = readFileSync(join(dirname(tool), "LICENSE"), "utf8")
  const installer = readFileSync("install.sh", "utf8")
  return {
    name: "package",
    setup(builder) {
      builder.onResolve({ filter: /^bbq:package$/ }, () => ({ path: "package", namespace: "bbq" }))
      builder.onLoad({ filter: /.*/, namespace: "bbq" }, () => ({
        loader: "json", contents: JSON.stringify({ files, installer })
      }))
    }
  }
}

try {
  const tool = compiler(host)
  const staging = join(temp, "app")
  mkdirSync(staging)
  copyFileSync("plugin/dist/panel.html", join(staging, "panel.html"))
  await build({
    entryPoints: ["src/standalone.js"], bundle: true, minify: true,
    platform: "node", target: "node24", outfile: join(staging, "bbq.cjs"),
    plugins: [...plugins, resources(tool)],
    define: { "import.meta.url": "undefined", "import.meta.dirname": "undefined" }
  })
  const targets = new Set([host])
  if (values["with-macos"]) {
    targets.add("darwin-arm64")
    targets.add("darwin-x64")
  }
  for (const target of targets) {
    const executable = target === host ? resolve("release/bbq") : join(temp, target, "bbq")
    mkdirSync(dirname(executable), { recursive: true })
    const cross = target === host ? [] : ["--target", target, "--link-kit", join(dirname(compiler(target)), "link-kit")]
    execFileSync(tool, ["pack", "--root", ".", "--offline", "--include", "panel.html", ...cross, "-o", executable, "bbq.cjs"],
      { cwd: staging, stdio: "inherit" })
    const asset = `release/bbq-${pkg.version}-${target}.gz`
    writeFileSync(asset, gzipSync(readFileSync(executable), { level: 9 }))
    console.log(asset)
  }

  if (values["with-macos"]) buildUniversal(temp, join(dirname(tool), "LICENSE"))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
