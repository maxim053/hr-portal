FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci
COPY . .
RUN npm run build --workspace=@hr-portal/api
RUN chown -R node:node /app/apps/api
ENV NODE_ENV=production
USER node
EXPOSE 3001
CMD ["npm", "run", "start:prod", "--workspace=@hr-portal/api"]
