#!/bin/zsh
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd -- "${0:A:h}"

workshop_url="http://127.0.0.1:${WORKSHOP_PORT:-4367}/"
if [[ "$(curl -fsS --max-time 1 "${workshop_url}api/status" 2>/dev/null)" == '{"app":"xinshi-prototype-workshop"}' ]]; then
  open "$workshop_url"
  exit 0
fi

if ! command -v node >/dev/null && [[ -x "$HOME/.hermes/node/bin/node" ]]; then
  export PATH="$HOME/.hermes/node/bin:$PATH"
fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  print "需要 Node.js 22+ 和 npm。"
  exit 1
fi
if [[ ! -f node_modules/grapesjs/dist/grapes.min.js || ! -f node_modules/fflate/package.json ||
      ! -f node_modules/@modelcontextprotocol/sdk/package.json || ! -f node_modules/playwright-core/package.json ]]; then
  npm ci --no-audit --no-fund
fi

exec node server.mjs --open
