#!/bin/bash
# Publishes this folder as a public GitHub repository.
set -euo pipefail
cd "$(dirname "$0")"
command -v gh >/dev/null || { echo "GitHub CLI (gh) is not installed. Tell Claude."; exit 1; }
gh auth status >/dev/null 2>&1 || gh auth login
[ -d .git ] || git init -b main
git add -A
git status --short
read -r -p "Publish these files publicly? (y/n) " ok
[ "$ok" = y ] || exit 0
git commit -m "Business request form service"
gh repo create business-request-forms --public --source . --push
