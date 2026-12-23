#!/bin/sh
set -eu

if command -v gitleaks >/dev/null 2>&1; then
  gitleaks git --config .gitleaks.toml --redact --verbose .
  gitleaks dir --config .gitleaks.toml --redact --verbose .
  exit 0
fi

if command -v docker >/dev/null 2>&1; then
  docker run --rm -v "$PWD:/repo" -w /repo ghcr.io/gitleaks/gitleaks:latest git --config .gitleaks.toml --redact --verbose /repo
  docker run --rm -v "$PWD:/repo" -w /repo ghcr.io/gitleaks/gitleaks:latest dir --config .gitleaks.toml --redact --verbose /repo
  exit 0
fi

echo "Error: install gitleaks (brew install gitleaks) or Docker to run scan:gitleaks." >&2
exit 1
