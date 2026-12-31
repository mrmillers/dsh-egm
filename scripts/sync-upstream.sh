#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ] || [ -z "${1:-}" ]; then
  echo "Usage: $0 <path-to-elephant-goldfish-model>" >&2
  exit 2
fi

SRC="$1"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ASSETS="$REPO_ROOT/assets"

SKILLS=(
  egm-bootstrap
  egm-brainstorm
  egm-draft
  egm-drift-report
  egm-resolve
  egm-review
  egm-review-loop
)

if [ ! -d "$SRC/agents" ] || [ ! -d "$SRC/resources" ] || [ ! -d "$SRC/skills" ]; then
  echo "error: source directory '$SRC' does not look like google/elephant-goldfish-model" >&2
  exit 1
fi

rm -rf "$ASSETS"
mkdir -p "$ASSETS/agents" "$ASSETS/resources" "$ASSETS/skills"

cp "$SRC/LICENSE" "$ASSETS/LICENSE"
cp "$SRC/LICENSE" "$REPO_ROOT/LICENSE"

shopt -s nullglob
agent_files=("$SRC"/agents/*.md)
if [ "${#agent_files[@]}" -eq 0 ]; then
  echo "error: no agent markdown files found in $SRC/agents" >&2
  exit 1
fi
cp "${agent_files[@]}" "$ASSETS/agents/"

cp -R "$SRC/resources/." "$ASSETS/resources/"

for skill in "${SKILLS[@]}"; do
  if [ ! -f "$SRC/skills/$skill/SKILL.md" ]; then
    echo "error: missing $SRC/skills/$skill/SKILL.md" >&2
    exit 1
  fi
  mkdir -p "$ASSETS/skills/$skill"
  cp "$SRC/skills/$skill/SKILL.md" "$ASSETS/skills/$skill/SKILL.md"
  if [ -d "$SRC/skills/$skill/references" ]; then
    cp -R "$SRC/skills/$skill/references" "$ASSETS/skills/$skill/references"
  fi
done

version="unknown"
if [ -f "$SRC/plugin.json" ]; then
  if command -v jq >/dev/null 2>&1; then
    version="$(jq -r '.version // "unknown"' "$SRC/plugin.json")"
  else
    version="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("version","unknown"))' "$SRC/plugin.json")"
  fi
fi

sync_date="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
cat > "$ASSETS/UPSTREAM" <<EOF
source: google/elephant-goldfish-model
version: $version
synced_at: $sync_date
EOF

echo "Synced google/elephant-goldfish-model (version: $version) into $ASSETS"
