#!/usr/bin/env bash
set -euo pipefail

KEYSTORE_FILE="${1:-release.keystore}"
ALIAS="${2:-wealthintel}"

echo "Generating Android release keystore: ${KEYSTORE_FILE} (alias: ${ALIAS})"
keytool -genkeypair -v -storetype PKCS12   -keystore "${KEYSTORE_FILE}"   -alias "${ALIAS}"   -keyalg RSA -keysize 2048 -validity 10000

echo ""
echo "Copy the Base64 below into GitHub Secret ANDROID_KEYSTORE_BASE64:"
base64 -w 0 "${KEYSTORE_FILE}" || base64 "${KEYSTORE_FILE}"
echo ""
echo "NEVER commit ${KEYSTORE_FILE} to git!"
