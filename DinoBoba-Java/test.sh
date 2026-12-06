#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build
javac -encoding UTF-8 -cp "lib/*" -d build src/*.java tests/*.java
exec java -cp "build:lib/*" AppTest
