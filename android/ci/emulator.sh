#!/usr/bin/env bash
# Starts the test phone and waits until it is up. Used again when the emulator's own process has died.
sdk=$ANDROID_HOME; export ANDROID_AVD_HOME=$HOME/avd
"$sdk/emulator/emulator" -version | head -1
nohup "$sdk/emulator/emulator" -avd test -no-window -no-audio -no-boot-anim -no-snapshot -wipe-data -memory 4096 -cores 4 -gpu swiftshader_indirect >/tmp/emulator.log 2>&1 &
timeout 900 "$sdk/platform-tools/adb" wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done' || { tail -40 /tmp/emulator.log; exit 1; }
