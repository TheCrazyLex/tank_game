# Simple production image for Tank Game (Express + WebSocket)
FROM node:24-alpine

WORKDIR /app

# Install dependencies first (better layer caching)
# (No package-lock.json is shipped with this repo zip by design.)
COPY package.json ./
RUN npm install --omit=dev

# Copy only runtime-necessary directories
COPY server/ ./server/
COPY shared/ ./shared/
COPY public/ ./public/

ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

CMD ["npm", "start"]
