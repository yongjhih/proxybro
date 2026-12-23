# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /src

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/proxy/package.json packages/proxy/
COPY packages/devices/package.json packages/devices/
COPY packages/workbench/package.json packages/workbench/
COPY packages/client/package.json packages/client/
COPY packages/server/package.json packages/server/
COPY packages/cli/package.json packages/cli/
COPY packages/ui/package.json packages/ui/
COPY packages/web/package.json packages/web/

RUN npm ci

COPY packages ./packages
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV HOME=/home/node

COPY --from=builder /src/packages/core/package.json ./packages/core/
COPY --from=builder /src/packages/core/dist ./packages/core/dist
COPY --from=builder /src/packages/proxy/package.json ./packages/proxy/
COPY --from=builder /src/packages/proxy/dist ./packages/proxy/dist
COPY --from=builder /src/packages/devices/package.json ./packages/devices/
COPY --from=builder /src/packages/devices/dist ./packages/devices/dist
COPY --from=builder /src/packages/workbench/package.json ./packages/workbench/
COPY --from=builder /src/packages/workbench/dist ./packages/workbench/dist
COPY --from=builder /src/packages/client/package.json ./packages/client/
COPY --from=builder /src/packages/client/dist ./packages/client/dist
COPY --from=builder /src/packages/server/package.json ./packages/server/
COPY --from=builder /src/packages/server/dist ./packages/server/dist
COPY --from=builder /src/packages/cli/package.json ./packages/cli/
COPY --from=builder /src/packages/cli/dist ./packages/cli/dist
COPY --from=builder /src/packages/web/package.json ./packages/web/
COPY --from=builder /src/packages/web/dist ./packages/web/dist

RUN mkdir -p /app/node_modules/@proxybro /home/node/.proxybro && \
    printf '{"name":"proxybro-runtime","private":true,"type":"module"}\n' > /app/package.json && \
    for pkg in core proxy devices workbench client server cli web; do \
      ln -s "../../packages/$pkg" "/app/node_modules/@proxybro/$pkg"; \
    done && \
    chown -R node:node /app /home/node/.proxybro

USER node
EXPOSE 8888
VOLUME ["/home/node/.proxybro"]

ENTRYPOINT ["node", "/app/packages/cli/dist/index.js"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8888", "--no-open"]
