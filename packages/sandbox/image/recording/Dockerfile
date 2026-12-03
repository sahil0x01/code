FROM node:24-bookworm-slim

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates curl \
        ripgrep jq unzip zip make g++ python3 python3-pip python3-venv \
    && corepack enable \
    && mkdir /workspace \
    && chown node:node /workspace \
    && mkdir /opt/prefill \
    && cd /opt/prefill \
    && npm install --no-audit --no-fund @playwright/test@1.65.0 \
    && npx playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm

# --- toolchains (identical in both images; a test checks) ---
ENV PIP_BREAK_SYSTEM_PACKAGES=1 \
    DOTNET_ROOT=/usr/share/dotnet \
    DOTNET_NOLOGO=1 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1

# Ruby, PHP, Java and the libraries their packages build against.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ruby-full bundler libyaml-dev libssl-dev libffi-dev zlib1g-dev libsqlite3-dev libpq-dev \
        php-cli php-xml php-mbstring php-curl php-zip php-sqlite3 php-pgsql php-intl php-bcmath \
        openjdk-17-jdk-headless maven \
        libicu72 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer

# Go, from the official release. A project that asks for a newer Go fetches it itself.
RUN arch="$(dpkg --print-architecture)" \
    && version="$(curl -fsSL 'https://go.dev/VERSION?m=text' | head -n 1)" \
    && curl -fsSL "https://go.dev/dl/${version}.linux-${arch}.tar.gz" | tar -C /usr/local -xz \
    && ln -s /usr/local/go/bin/go /usr/local/bin/go \
    && ln -s /usr/local/go/bin/gofmt /usr/local/bin/gofmt

# .NET, the current long-term support SDK.
RUN curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh \
    && bash /tmp/dotnet-install.sh --channel LTS --install-dir /usr/share/dotnet \
    && ln -s /usr/share/dotnet/dotnet /usr/local/bin/dotnet \
    && rm /tmp/dotnet-install.sh

# Python and JavaScript tools that projects expect to find.
RUN python3 -m venv /opt/pytools \
    && /opt/pytools/bin/pip install --no-cache-dir uv poetry pytest \
    && ln -s /opt/pytools/bin/uv /opt/pytools/bin/uvx /opt/pytools/bin/poetry /opt/pytools/bin/pytest /usr/local/bin/ \
    && npm install -g --no-audit --no-fund bun \
    && rm -rf /root/.npm

# Rust is installed for the user the sandbox runs as, so its toolchain is found without settings.
# Gems go to the user's folder, because the system one is not writable.
RUN su node -s /bin/sh -c 'curl --proto "=https" --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal -c rustfmt -c clippy --no-modify-path' \
    && for tool in cargo rustc rustup rustfmt cargo-clippy; do ln -s "/home/node/.cargo/bin/$tool" "/usr/local/bin/$tool"; done \
    && mkdir -p /home/node/.bundle \
    && printf 'BUNDLE_PATH: "/home/node/.bundle/gems"\n' > /home/node/.bundle/config \
    && printf 'gem: --user-install\n' > /home/node/.gemrc \
    && chown -R node:node /home/node
# Docker Engine with Compose, for the sandbox types that can run a daemon (Agent37 "vm"). Nothing starts it
# here: the driver does, as root, with its data on the user's disk. Without a daemon the client is harmless.
RUN install -m 0755 -d /etc/apt/keyrings \
    && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" > /etc/apt/sources.list.d/docker.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin iptables pigz \
    && rm -rf /var/lib/apt/lists/* \
    && usermod -aG docker node
# --- end toolchains ---
