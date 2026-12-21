#!/usr/bin/env bash
# Syntax-check (php -l) every *.php file in the module, outside vendor/ and node_modules/.
# Exits non-zero if any file fails. Set PHP=/path/to/php to lint with another PHP binary.
set -u -o pipefail

cd "$(dirname "$0")/.." || exit 2
PHP_BIN="${PHP:-php}"

checked=0
failed=0
while IFS= read -r -d '' file; do
    checked=$((checked + 1))
    if ! output="$("$PHP_BIN" -l "$file" 2>&1)"; then
        failed=$((failed + 1))
        printf 'FAIL %s\n%s\n' "$file" "$output"
    fi
done < <(find . \
    \( -path ./vendor -o -path ./node_modules -o -path ./.git \) -prune -o \
    -type f -name '*.php' -print0)

if [ "$checked" -eq 0 ]; then
    echo "php-lint: no PHP files found" >&2
    exit 1
fi

echo "php-lint: $checked file(s) checked with $("$PHP_BIN" -r 'echo PHP_VERSION;'), $failed failed"
[ "$failed" -eq 0 ]
