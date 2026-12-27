#!/bin/bash
# Starts a new iPhone simulator, waits until it is ready and prints its ID. Used by CI. Delete the simulator afterwards.
# It runs the iOS version the app was built with, if that version has this phone, or else the newest one that has it.
set -euo pipefail
model='iPhone 17'
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
system=$(xcrun simctl list runtimes -j | jq -r --arg sdk "$sdk" --arg phone "$model" '
  [.runtimes[] | select(.isAvailable and .platform == "iOS" and any(.supportedDeviceTypes[]; .name == $phone))]
  | sort_by(.version | split(".") | map(tonumber))
  | (map(select(.version == $sdk or (.version | startswith($sdk + ".")))) + [last])[0].identifier // empty')
if [ -z "$system" ]; then
  echo "No installed iOS simulator system has the $model." >&2
  exit 1
fi
echo "Built with the iOS $sdk SDK, running on ${system##*.}" >&2
phone=$(xcrun simctl create ci "$model" "$system")
xcrun simctl bootstatus "$phone" -b >&2
echo "$phone"
