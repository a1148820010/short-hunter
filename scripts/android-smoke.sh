#!/usr/bin/env bash
set -euo pipefail

adb install -r "$1"
adb install -r "$2"
adb shell pm grant com.shorthunter.app android.permission.POST_NOTIFICATIONS
adb shell am instrument -w -r com.shorthunter.app.test/com.shorthunter.app.ReleaseSmoke | tee emulator-smoke.txt
grep -q '^INSTRUMENTATION_CODE: -1[[:space:]]* emulator-smoke.txt
grep -q 'PASS: WebView/version' emulator-smoke.txt
adb shell wm size | tee -a emulator-smoke.txt
adb shell am start -W com.shorthunter.app/.MainActivity | tee -a emulator-smoke.txt
grep -q "^Status: ok" emulator-smoke.txt
sleep 2
adb exec-out screencap -p > android-home.png
 emulator-smoke.txt
grep -q 'PASS: WebView/version' emulator-smoke.txt
adb shell am start -W com.shorthunter.app/.MainActivity
adb exec-out screencap -p > android-home.png
