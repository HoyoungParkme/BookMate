#!/usr/bin/env bash
# WSL 안에서 docker compose 를 실행한다. Docker Desktop 연동 소켓이 없으면 공유 소켓을 쓴다.
cd "$(dirname "$0")/.."
if [ ! -S /var/run/docker.sock ]; then
  export DOCKER_HOST=unix:///mnt/wsl/docker-desktop/shared-sockets/host-services/docker.proxy.sock
fi
exec docker compose "$@"
