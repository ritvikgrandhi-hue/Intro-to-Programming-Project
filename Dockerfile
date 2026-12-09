FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY server.js store.js database.js menu.js ./
COPY public public
USER node
ENV DINO_DATA_DIR=/data
EXPOSE 8000
CMD ["node", "server.js"]
