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
# Window focus may arrive while WebView is still painting the page.
ready=false
for attempt in {1..6}; do
  if adb shell uiautomator dump /sdcard/shorthunter-smoke.xml >/dev/null 2>&1; then
    tree="$(adb shell cat /sdcard/shorthunter-smoke.xml)"
    if grep -Fq 'text="开始扫描"' <<< "$tree"; then
      printf '%s\n' 'PASS: cold-start WebView home controls visible.' | tee -a emulator-smoke.txt
      ready=true
      break
    fi
  fi
  sleep 2
done
adb exec-out screencap -p > android-home.png
if [[ "$ready" != true ]]; then
  adb logcat -d -s AndroidRuntime chromium | tee -a emulator-smoke.txt
  exit 1
fi
