FROM node:22.13-slim

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
ENV CONNECT_DB_PATH=/var/lib/sebei360/connect.sqlite

WORKDIR /app

COPY package.json package-lock.json server.js gemini-backend.js ./
COPY index.html workspace.js music.js tools.js offline-library.js control-room.html offline.html splash.html manifest.webmanifest service-worker.js ./
COPY icons ./icons
COPY resources ./resources

RUN npm ci --omit=dev --ignore-scripts

RUN mkdir -p /app/downloads /var/lib/sebei360
RUN chown -R node:node /app /var/lib/sebei360

USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
