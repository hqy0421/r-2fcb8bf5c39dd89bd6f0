FROM node:22.18.0-bookworm-slim
WORKDIR /workspace
COPY . .
USER node
ENV HOST=0.0.0.0
ENV MARSHGATE_STORE=/tmp/marshgate/sessions.json
EXPOSE 3000
CMD ["node", "server/main.js"]
