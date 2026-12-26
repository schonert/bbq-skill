export function release(version) {
  return {
    tag_name: "v" + version, draft: false, prerelease: false,
    assets: [{ name: `bbq-skill-${version}.tgz`, state: "uploaded", digest: "sha256:" + "a".repeat(64) }]
  }
}
