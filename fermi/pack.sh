#!/usr/bin/env bash
# Build the fork's Squiggle packages from source and pack them as tarballs for fermi.
#
#   fermi/pack.sh <N> [out-dir]      e.g.  fermi/pack.sh 1  ->  dist-fermi/*-fermi.1.tgz
#
# Packs squiggle-lang, squiggle-components and the four workspace packages they depend on
# (serializer, ui, prettier-plugin, textmate-grammar), each versioned <version>-fermi.<N>,
# so every @quri dependency inside the tarballs points at a tarball built here and nothing
# @quri comes from the npm registry. Versions are bumped only for the pack and restored after.
# Also writes <out-dir>/fermi-pack.json (versions, source commit, sha256 of each tarball).
#
# Needs: Node 22+ with corepack (pnpm comes from package.json "packageManager"), bash.
set -euo pipefail

N="${1:?usage: fermi/pack.sh <N> [out-dir]}"
[[ "$N" =~ ^[0-9]+$ ]] || { echo "N must be a whole number" >&2; exit 2; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${2:-$ROOT/dist-fermi}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
cd "$ROOT"

PNPM=(pnpm)
command -v pnpm >/dev/null 2>&1 || PNPM=(corepack pnpm)
# Package scripts call `pnpm` and use POSIX shell syntax; make both work on Windows too.
export npm_config_script_shell="${npm_config_script_shell:-$(command -v bash)}"

PKGS=(serializer squiggle-lang ui textmate-grammar prettier-plugin components)
FILTER="@quri/squiggle-components..."

echo "== install (frozen lockfile)"
"${PNPM[@]}" install --filter "$FILTER" --frozen-lockfile >/dev/null

echo "== build from source"
"${PNPM[@]}" --filter "$FILTER" run build

# Bump versions for the pack only; restore the original package.json files afterwards.
BACKUP="$(mktemp -d)"
restore() {
  for p in "${PKGS[@]}"; do
    [[ -f "$BACKUP/$p.json" ]] && cp "$BACKUP/$p.json" "packages/$p/package.json"
  done
  rm -rf "$BACKUP"
}
trap restore EXIT
for p in "${PKGS[@]}"; do
  cp "packages/$p/package.json" "$BACKUP/$p.json"
  node -e '
    const fs = require("fs"), f = process.argv[1], n = process.argv[2];
    const pkg = JSON.parse(fs.readFileSync(f, "utf8"));
    pkg.version = pkg.version.replace(/-fermi\.\d+$/, "") + "-fermi." + n;
    fs.writeFileSync(f, JSON.stringify(pkg, null, 2) + "\n");
  ' "packages/$p/package.json" "$N"
done

echo "== pack"
rm -f "$OUT"/*-fermi."$N".tgz
for p in "${PKGS[@]}"; do
  # Already built above; skip prepack (which would rebuild, and test in squiggle-lang).
  (cd "packages/$p" && npm_config_ignore_scripts=true "${PNPM[@]}" pack --pack-destination "$OUT" >/dev/null)
done

node -e '
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const [out, n, commit, root] = process.argv.slice(1);
  const pkgs = process.argv.slice(5);
  const files = fs.readdirSync(out).filter((f) => f.endsWith("-fermi." + n + ".tgz")).sort();
  const manifest = {
    fermiBuild: Number(n),
    sourceCommit: commit,
    builtAt: new Date().toISOString(),
    packages: pkgs.map((p) => {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, "packages", p, "package.json"), "utf8"));
      const version = pkg.version.replace(/-fermi\.\d+$/, "") + "-fermi." + n;
      const file = files.find((f) => f === pkg.name.replace("@", "").replace("/", "-") + "-" + version + ".tgz");
      if (!file) throw new Error("missing tarball for " + pkg.name);
      const sha256 = crypto.createHash("sha256").update(fs.readFileSync(path.join(out, file))).digest("hex");
      return { name: pkg.name, version, file, bytes: fs.statSync(path.join(out, file)).size, sha256 };
    }),
  };
  fs.writeFileSync(path.join(out, "fermi-pack.json"), JSON.stringify(manifest, null, 2) + "\n");
  for (const p of manifest.packages) console.log(`${p.file}  ${(p.bytes / 1024).toFixed(0)} KB`);
' "$OUT" "$N" "$(git rev-parse HEAD)" "$ROOT" "${PKGS[@]}"
echo "== done: $OUT"
