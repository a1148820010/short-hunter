#!/usr/bin/env bash
set -euo pipefail

adb install -r "$1"
adb install -r "$2"
adb shell pm grant com.shorthunter.app android.permission.POST_NOTIFICATIONS
adb shell am instrument -w com.shorthunter.app.test/com.shorthunter.app.ReleaseSmoke | tee emulator-smoke.txt
grep -q '^INSTRUMENTATION_CODE: -1' emulator-smoke.txt
grep -q 'PASS: WebView/version' emulator-smoke.txt
adb shell am start -W com.shorthunter.app/.MainActivity
adb exec-out screencap -p > android-home.png
