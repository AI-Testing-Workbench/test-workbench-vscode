#!/usr/bin/env bash
# test-workbench_change - new file

function app_realpath() {
	SOURCE=$1
	while [ -h "$SOURCE" ]; do
		DIR=$(dirname "$SOURCE")
		SOURCE=$(readlink "$SOURCE")
		[[ $SOURCE != /* ]] && SOURCE=$DIR/$SOURCE
	done
	SOURCE_DIR="$( cd -P "$( dirname "$SOURCE" )" >/dev/null 2>&1 && pwd )"
	echo "${SOURCE_DIR%%${SOURCE_DIR#*.app}}"
}

APP_PATH="$(app_realpath "${BASH_SOURCE[0]}")"
if [ -z "$APP_PATH" ]; then
	echo "Unable to determine app path from symlink : ${BASH_SOURCE[0]}" 1>&2
	exit 1
fi
RUNTIME="$APP_PATH/Contents/Resources/app/resources/dsh-agent"
: "${DSH_HOME:=$HOME/.testagent-dsh}"
export DSH_HOME
exec "$RUNTIME/node/bin/node" "$RUNTIME/app/node_modules/@deepseek-ai/dsh/lib/bin.js" "$@"
