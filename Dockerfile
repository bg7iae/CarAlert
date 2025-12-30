FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

ENV HTTP_PROXY=
ENV HTTPS_PROXY=

COPY . .

EXPOSE 3000

CMD ["node", "server.js"]