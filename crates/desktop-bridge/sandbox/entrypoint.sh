#!/bin/sh
# Authorize exactly the one key the harness generated, then run sshd in the
# foreground. Nothing is baked into the image: the key arrives at run time, so
# the same image serves every run and holds no credential at rest.
set -eu

: "${AUTHORIZED_KEY:?AUTHORIZED_KEY must carry the harness public key}"

install -d -m 0700 -o sandbox -g sandbox /home/sandbox/.ssh
printf '%s\n' "$AUTHORIZED_KEY" > /home/sandbox/.ssh/authorized_keys
chown sandbox:sandbox /home/sandbox/.ssh/authorized_keys
chmod 0600 /home/sandbox/.ssh/authorized_keys

exec /usr/sbin/sshd -D -e -p 2222 \
    -o PasswordAuthentication=no \
    -o KbdInteractiveAuthentication=no \
    -o PermitRootLogin=no
