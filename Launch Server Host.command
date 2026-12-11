#!/bin/zsh
cd "${0:A:h}"
if [[ -d 'dist/Server Host-darwin-arm64/Server Host.app' ]]; then
  open 'dist/Server Host-darwin-arm64/Server Host.app'
else
  npm start
fi
