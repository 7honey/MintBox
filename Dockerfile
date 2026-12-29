FROM node:20-alpine
WORKDIR /app
COPY dist/server-sea.cjs /app/server.cjs
ENV PORT=3090
ENV HOST=0.0.0.0
ENV KAZETV_DATA_DIR=/app/data
VOLUME ["/app/data"]
EXPOSE 3090
CMD ["node", "/app/server.cjs"]
