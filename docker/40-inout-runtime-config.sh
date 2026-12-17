#!/bin/sh
# Genera /usr/share/nginx/html/runtime-config/env.js al arrancar el contenedor.
# Variables (vacías = mismo origen): INOUT_API_URL, AUTHORIZA_URL, SHOTRA_API_URL.
set -eu
dir=/usr/share/nginx/html/runtime-config
mkdir -p "$dir"
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > "$dir/env.js" <<JS
window.__INOUT_CONFIG__ = {
  apiUrl: "$(esc "${INOUT_API_URL:-}")",
  authorizaUrl: "$(esc "${AUTHORIZA_URL:-}")",
  shotraApiUrl: "$(esc "${SHOTRA_API_URL:-}")"
};
JS
echo "runtime-config/env.js generado"
