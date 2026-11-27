FROM node:22-alpine

WORKDIR /app

# Copy package files first (layer caching)
COPY package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev

# Copy source
COPY src/ ./src/
COPY scripts/ ./scripts/

# Data directory
RUN mkdir -p /app/data

EXPOSE 3000

CMD ["node", "src/index.js"]
