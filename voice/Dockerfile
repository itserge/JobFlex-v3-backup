FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
# Every module the server is made of (2026-12-09: build 6 added models.mjs; a file left out here is a server that does
# not start). test/image.test.mjs checks each one the server imports is in the image.
COPY *.mjs ./
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
