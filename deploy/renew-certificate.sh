#!/bin/sh
set -eu
case " ${RENEWED_DOMAINS:-} " in
  *" game.example.com "*)
    systemctl try-restart nitromafia.service
    systemctl reload nginx
    ;;
esac
