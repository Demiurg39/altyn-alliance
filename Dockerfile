FROM docker.io/library/node:22-alpine

ENV TZ=Asia/Bishkek \
    LANG=C.UTF-8 \
    HOST=0.0.0.0 \
    PORT=8080

RUN apk add --no-cache tzdata postgresql16-client \
    && ln -snf "/usr/share/zoneinfo/${TZ}" /etc/localtime \
    && echo "${TZ}" > /etc/timezone

WORKDIR /usr/src/app

COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix ./server ci --include=dev

ENV NODE_ENV=production

COPY --chown=node:node eslint.config.js .prettierrc.json .prettierignore ./
COPY --chown=node:node server ./server
COPY --chown=node:node app ./app

RUN mkdir -p /usr/src/app/server/backups \
    && chown -R node:node /usr/src/app/server

USER node

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/src/server.js"]
