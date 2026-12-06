#!/usr/bin/env bash
set -euo pipefail

adb install -r "$1"
adb install -r "$2"
adb shell pm grant com.shorthunter.app android.permission.POST_NOTIFICATIONS
adb shell am instrument -w -r com.shorthunter.app.test/com.shorthunter.app.ReleaseSmoke | tee emulator-smoke.txt
grep -Eq '^INSTRUMENTATION_CODE: -1[[:space:]]*$' emulator-smoke.txt
grep -Fq 'PASS: WebView/version' emulator-smoke.txt
adb shell wm size | tee -a emulator-smoke.txt
adb shell am start -S -W com.shorthunter.app/.MainActivity | tee -a emulator-smoke.txt
grep -Fq 'Status: ok' emulator-smoke.txt
focused=false
for attempt in {1..10}; do
  windows="$(adb shell dumpsys window)"
  if grep -Eq 'mCurrentFocus=.*com\.shorthunter\.app[/]' <<< "$windows"; then
    grep -E 'mCurrentFocus=.*com\.shorthunter\.app[/]' <<< "$windows" | tee -a emulator-smoke.txt
    focused=true
    break
  fi
  sleep 1
done
if [[ "$focused" != true ]]; then
  adb logcat -d -s AndroidRuntime | tee -a emulator-smoke.txt
  exit 1
fi
sleep 2
adb exec-out screencap -p > android-home.png
