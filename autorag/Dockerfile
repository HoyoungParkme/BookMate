# 빌드 기준 폴더는 저장소 루트다 (원문을 이미지에 함께 담기 위해)
FROM oven/bun:1 AS deps
WORKDIR /app
COPY autorag/package.json ./
RUN bun install

# AutoRAG의 검색 엔진(minsync)이 최신 glibc를 요구해서 실행 이미지는 Ubuntu 26.04를 쓴다
FROM ubuntu:26.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
COPY --from=deps /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY autorag/package.json ./
COPY corpus /corpus
COPY autorag/server.ts ./
ENV AUTORAG_HOME=/workspace/home
EXPOSE 8787
CMD ["bun", "run", "server.ts"]
