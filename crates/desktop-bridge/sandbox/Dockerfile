# A throwaway Linux OpenSSH target for the `sandbox-e2e` suite.
#
# It exists so the SSH half of the bridge is exercised against a real sshd
# instead of a mock: real host keys, real key auth, a real remote shell that
# re-parses whatever the bridge put on the command line.
#
# The four owner CLIs are stubs on purpose. They print their own argv as a
# NUL-separated stream, which is the only way a test can see exactly what the
# remote program received after OpenSSH joined and the remote shell re-split it.
# `bh-mod fail` exits 7 so exit-code propagation is observable too.
FROM alpine:3.20

# A locked account is refused by sshd even for key auth, so the account gets a
# random password nobody knows; PasswordAuthentication stays off at run time.
RUN apk add --no-cache openssh \
    && adduser -D -s /bin/sh sandbox \
    && echo "sandbox:$(head -c 24 /dev/urandom | base64)" | chpasswd \
    && mkdir -p /home/sandbox/.ssh /run/sshd \
    && ssh-keygen -A \
    && for program in bh-project bioharness-host bh-receptor bh-mod; do \
         printf '%s\n' \
           '#!/bin/sh' \
           'if [ "$1" = "fail" ]; then exit 7; fi' \
           'printf "%s\\0" "$0" "$@"' \
           > "/usr/local/bin/$program"; \
         chmod 0755 "/usr/local/bin/$program"; \
       done

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 0755 /usr/local/bin/entrypoint.sh

EXPOSE 2222
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
