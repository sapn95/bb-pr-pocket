#!/bin/bash
# An experiment, not for main: says on which line of the log, and after how many seconds, the tests
# get where, and how many lines and seconds a failure adds. With that, the line on which another run
# ended tells how far it came.
set -uo pipefail
device=$1
one_line() { sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}'; }
run() { # name of the log
  began=$SECONDS
  xcodebuild test -project BBPRPocket.xcodeproj -scheme BBPRPocket \
    -destination "id=$device" -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO > "$1" 2>&1
  code=$?
  took=$((SECONDS - began))
  lines=$(wc -l < "$1" | tr -d ' ')
}
report() { # title, log
  echo "::notice title=$1 - exit $code - ${took}s - $lines lines::$(grep -n -E "Test (Suite|Case) |^\*\* |^Testing |: error: " "$2" |
    cut -c1-150 | one_line)"
}
run whole.log
report "whole run" whole.log
grep -n -E '^ *t = .*(Tap|Type|Waiting)' whole.log | sed -E 's/ *t = */ /; s/ to exist$//' | cut -c1-70 > steps
echo "::notice title=steps by line - first half::$(head -45 steps | one_line)"
echo "::notice title=steps by line - second half::$(tail -n +46 steps | one_line)"
# The same with a sentence that never comes, so that the test fails near its start.
sed -i '' 's/"Enter an https address\."/"Never said."/' UITests/AccountsUITests.swift
run failing.log
report "failing on purpose" failing.log
error=$(grep -n -m1 ': error: ' failing.log | cut -d: -f1)
echo "::notice title=after the error::$((lines - ${error:-0})) lines follow the error on line ${error:-0}%0A$(tail -n +"${error:-1}" failing.log |
  cut -c1-110 | head -36 | one_line)"
echo "This step printed little, so the line in its own failure shows how the runner counts."
exit 1
