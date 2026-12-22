#!/usr/bin/env sh
# test-workbench_change - new file

if [ ! -L "$0" ]; then
	APP_PATH="$(dirname "$0")/.."
else
	if command -v readlink >/dev/null; then
		APP_PATH="$(dirname "$(readlink -f "$0")")/.."
	else
		APP_PATH="/usr/share/tscode"
	fi
fi
RUNTIME="$APP_PATH/resources/app/resources/dsh-agent"
: "${DSH_HOME:=$HOME/.testagent-dsh}"
export DSH_HOME
exec "$RUNTIME/node/bin/node" "$RUNTIME/app/node_modules/@deepseek-ai/dsh/lib/bin.js" "$@"
