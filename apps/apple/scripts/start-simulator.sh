#!/bin/bash
# Starts a new iPhone simulator, waits until it is ready and prints its ID. Without a named system simctl picks the
# newest one, which can be another version than the app was built with. Used by CI. Delete the simulator afterwards.
set -euo pipefail
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
system=$(xcrun simctl list runtimes -j | jq -r --arg sdk "$sdk" '
  [.runtimes[] | select(.isAvailable and .platform == "iOS")] | sort_by(.version | split(".") | map(tonumber))
  | (map(select(.version == $sdk or (.version | startswith($sdk + ".")))) + [last])[0].identifier // empty')
if [ -z "$system" ]; then
  echo "No iOS simulator system is installed." >&2
  exit 1
fi
echo "Built with the iOS $sdk SDK, running on ${system##*.}" >&2
phone=$(xcrun simctl create ci "iPhone 17" "$system")
xcrun simctl bootstatus "$phone" -b >&2
echo "$phone"
