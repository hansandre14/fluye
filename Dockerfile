FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG FLUYE_PUBLIC_ORIGIN
ENV FLUYE_PUBLIC_ORIGIN=$FLUYE_PUBLIC_ORIGIN
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/scripts/start.mjs ./scripts/start.mjs
COPY --from=build --chown=node:node /app/src/server ./src/server
COPY --from=build --chown=node:node /app/docs/esquema-fluye.sql ./docs/esquema-fluye.sql
COPY --from=build --chown=node:node /app/scripts/promote-admin.mjs ./scripts/promote-admin.mjs
USER node
EXPOSE 3001
CMD ["node", "scripts/start.mjs"]
