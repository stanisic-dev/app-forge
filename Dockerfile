# Two targets:
#   docker build --target web -t app-forge-web .      static UI on nginx (replay, demo, your key)
#   docker build --target proxy -t app-forge-proxy .  optional key-holding proxy (off unless enabled)

FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/llm/package.json packages/llm/
COPY packages/sandbox/package.json packages/sandbox/
COPY packages/agent/package.json packages/agent/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM nginx:1.27-alpine AS web
COPY tools/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
EXPOSE 8080

FROM node:22-alpine AS proxy
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /src /app
USER node
EXPOSE 8787
CMD ["npx", "tsx", "apps/server/src/main.ts"]
