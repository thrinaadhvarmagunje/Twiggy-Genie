FROM node:22-alpine

WORKDIR /app
COPY agent/package.json ./
RUN npm install
COPY agent/tsconfig.json ./
COPY agent/src ./src
RUN npm run build

ENV AGENT_PORT=8787
EXPOSE 8787
CMD ["node", "dist/server.js"]
