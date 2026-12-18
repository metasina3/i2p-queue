#!/usr/bin/env bash
set -euo pipefail

destination=${1:?Usage: deploy/prepare-branding.sh DESTINATION}
mkdir -p -m 0755 -- "$destination"
destination=$(cd -- "$destination" && pwd)
if [[ -e "$destination/event.png" || -e "$destination/university.png" ]]; then
  printf '%s\n' 'Choose a destination without existing branding files.' >&2
  exit 1
fi
stage=$(mktemp -d "$destination/.branding.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT

cd -- "$stage"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  https://i2p.urmia.ac.ir/event-logo.svg -o event-logo.svg
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  https://urmia.ac.ir/assets/6ed3019a/images/logo.png -o university.png
sha256sum --check <<'HASHES'
e29b55a4f4b13bc7191f1c588fa114ca8bd527fad4d4baa9c8f21a5425ec6521  event-logo.svg
92057310a7d6a35ba0fe570a1bd21aada9309dfc37f0c74790257657bb89ef95  university.png
HASHES

inkscape --export-width=512 --export-filename=event.png event-logo.svg
install -m 0644 event.png university.png "$destination/"
