#!/bin/sh
cd "$(dirname "$0")"
(sleep 1; open http://localhost:3000/login 2>/dev/null || xdg-open http://localhost:3000/login) &
node server.js
