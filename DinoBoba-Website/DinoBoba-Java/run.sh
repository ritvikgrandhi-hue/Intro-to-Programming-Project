#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v javac >/dev/null || ! command -v java >/dev/null; then
    echo "Install JDK 17 or later and reopen the terminal." >&2
    exit 1
fi
if ! command -v "${DINO_SQLITE:-sqlite3}" >/dev/null; then
    echo "Install the SQLite command-line tool or set DINO_SQLITE to its path." >&2
    exit 1
fi
mkdir -p build
javac -encoding UTF-8 -cp "lib/*" -d build src/*.java
exec java -cp "build:lib/*" App
