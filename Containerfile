# Flowloom: the built app plus its local API, served by Vite preview.
FROM docker.io/library/node:24-slim
WORKDIR /app
RUN chown node:node /app && mkdir /data && chown node:node /data
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
RUN npm run build
ENV FLOWLOOM_HOME=/data
EXPOSE 5173
CMD ["node_modules/.bin/vite", "preview", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]
