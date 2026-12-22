#!/usr/bin/env sh
# test-workbench_change - new file

DIR="$(cd "$(dirname "$0")" && pwd)"
RUNTIME="$DIR/../resources/app/resources/dsh-agent"
: "${DSH_HOME:=$HOME/.testagent-dsh}"
export DSH_HOME
exec "$RUNTIME/node/node.exe" "$RUNTIME/app/node_modules/@deepseek-ai/dsh/lib/bin.js" "$@"
