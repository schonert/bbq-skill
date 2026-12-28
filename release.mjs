const repo = "schonert/bbq-skill"
export const latestReleaseUrl = `https://api.github.com/repos/${repo}/releases/latest`
export const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/

export function standaloneTarget(platform = process.platform, arch = process.arch) {
  if (!["x64", "arm64"].includes(arch)) return
  if (platform === "darwin") return "darwin-" + arch
  if (platform === "linux") {
    const libc = process.report?.getReport().header.glibcVersionRuntime
    if (libc && libc.localeCompare("2.35", "en", { numeric: true }) >= 0) return "linux-" + arch
  }
}

// An old release, the offline archive and unsupported platforms still work with Node.
export async function latestRelease(request = fetch, { target, required = false } = {}) {
  const response = await request(latestReleaseUrl, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "bbq-skill" },
    signal: AbortSignal.timeout(10000), redirect: "error"
  })
  if (!response.ok) throw new Error("Cannot check BBQ releases on GitHub (HTTP " + response.status + ").")
  const { tag_name: tag, draft, prerelease, assets } = await response.json()
  const version = typeof tag === "string" && tag.startsWith("v") ? tag.slice(1) : ""
  if (!stable.test(version) || draft !== false || prerelease !== false) {
    throw new Error("GitHub did not return a stable BBQ release.")
  }
  const native = target && `bbq-${version}-${target}.gz`
  const standalone = !!native && Array.isArray(assets) && assets.some(file => file?.name === native)
  if (required && !standalone) throw new Error("No standalone BBQ release for this platform.")
  const name = standalone ? native : `bbq-skill-${version}.tgz`
  const matches = Array.isArray(assets) ? assets.filter(file => file?.name === name) : []
  const [asset] = matches
  if (matches.length !== 1 || asset.state !== "uploaded" || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
    throw new Error("Missing GitHub archive or checksum for " + name)
  }
  // Build the URL here. Release descriptions and arbitrary asset links are never executed.
  return { version, standalone, digest: asset.digest, url: `https://github.com/${repo}/releases/download/${tag}/${name}` }
}
