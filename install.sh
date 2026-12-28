#!/usr/bin/env bash
# The last line is the only invocation so a truncated download cannot start setup.
# Keep this compatible with the Bash shipped with macOS.
install_bbq() (
  set -euo pipefail
  umask 077
  local project=https://github.com/schonert/bbq-skill/releases
  local platform arch program tmp manifest pattern expected='' version='' file='' actual line
  local -a hash
  case "$(uname -s)" in
    Darwin) platform=darwin ;;
    Linux)
      local libc
      libc=$(getconf GNU_LIBC_VERSION 2>/dev/null || true)
      if [[ ! "$libc" =~ ^glibc[[:space:]]+([0-9]+)\.([0-9]+) ]] ||
          (( BASH_REMATCH[1] < 2 || (BASH_REMATCH[1] == 2 && BASH_REMATCH[2] < 35) )); then
        echo 'Standalone BBQ needs glibc 2.35+ on Linux. Use npx github:schonert/bbq-skill setup instead.' >&2
        exit 1
      fi
      platform=linux ;;
    *) echo 'Use npx github:schonert/bbq-skill setup on this system.' >&2; exit 1 ;;
  esac
  case "$(uname -m)" in
    arm64|aarch64) arch=arm64 ;;
    x86_64|amd64) arch=x64 ;;
    *) echo 'Standalone BBQ needs arm64 or x64. Use the npx installer instead.' >&2; exit 1 ;;
  esac
  for program in curl gzip mktemp; do
    command -v "$program" >/dev/null || { echo "BBQ requires $program for installation." >&2; exit 1; }
  done
  if command -v sha256sum >/dev/null; then hash=(sha256sum)
  elif command -v shasum >/dev/null; then hash=(shasum -a 256)
  else echo 'BBQ requires sha256sum or shasum to verify the download.' >&2; exit 1
  fi
  local -a fetch=(curl -q -fsSL --proto '=https' --proto-redir '=https' --max-time 90 --retry 2)
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/bbq-install.XXXXXXXX")
  trap 'rm -rf -- "$tmp"' EXIT
  # The manifest is data. Accept exactly one stable asset, pinned to this repository.
  manifest=$("${fetch[@]}" "$project/latest/download/SHA256SUMS")
  local part='(0|[1-9][0-9]{0,8})'
  pattern="^([0-9a-f]{64})  bbq-($part\\.$part\\.$part)-$platform-$arch\\.gz$"
  while IFS= read -r line; do
    if [[ "$line" =~ $pattern ]]; then
      if [[ -n "$expected" ]]; then echo "Duplicate BBQ package for $platform-$arch." >&2; exit 1; fi
      expected=${BASH_REMATCH[1]}
      version=${BASH_REMATCH[2]}
    fi
  done <<< "$manifest"
  if [[ -z "$expected" ]]; then echo "No verified BBQ package for $platform-$arch." >&2; exit 1; fi
  if [[ "${1:-}" = check ]]; then printf '%s\n' "$version"; exit 0; fi
  file="bbq-$version-$platform-$arch.gz"
  "${fetch[@]}" "$project/download/v$version/$file" -o "$tmp/bbq.gz"
  actual=$("${hash[@]}" < "$tmp/bbq.gz")
  if [[ "${actual%% *}" != "$expected" ]]; then echo "BBQ checksum mismatch for $file." >&2; exit 1; fi
  gzip -dc "$tmp/bbq.gz" > "$tmp/bbq"
  chmod 700 "$tmp/bbq"
  if [[ "$("$tmp/bbq" --version)" != "$version" ]]; then echo 'Unexpected BBQ version.' >&2; exit 1; fi
  case "${1:-}" in
    update) shift; "$tmp/bbq" apply-update "$@" ;;
    setup|install) "$tmp/bbq" "$@" ;;
    *) "$tmp/bbq" setup "$@" ;;
  esac
)

install_bbq "$@"
