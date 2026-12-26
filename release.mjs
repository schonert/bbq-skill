const repo = "schonert/bbq-skill"
export const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/

// The installer and the background check must agree on what can be installed.
// Only use a stable tag with its matching, fully uploaded package.
export async function latestRelease(request = fetch, timeout = 10000) {
  const response = await request(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "bbq-skill" },
    signal: AbortSignal.timeout(timeout), redirect: "error"
  })
  if (!response.ok) throw new Error("Cannot check BBQ releases on GitHub (HTTP " + response.status + ").")
  const { tag_name: tag, draft, prerelease, assets } = await response.json()
  const version = typeof tag === "string" && tag.startsWith("v") ? tag.slice(1) : ""
  if (!stable.test(version) || draft !== false || prerelease !== false) {
    throw new Error("GitHub did not return a stable BBQ release.")
  }
  const name = `bbq-skill-${version}.tgz`
  const asset = Array.isArray(assets) && assets.find(file => file?.name === name && file.state === "uploaded")
  if (!/^sha256:[a-f0-9]{64}$/.test(asset?.digest)) throw new Error("Missing GitHub archive or checksum for " + name)
  // Build the URL here. Release descriptions and arbitrary asset links are never executed.
  return { version, digest: asset.digest, url: `https://github.com/${repo}/releases/download/${tag}/${name}` }
}
