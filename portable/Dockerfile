FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY lib/*.js ./lib/
COPY drizzle/*.sql ./drizzle/
COPY ui/ ./ui/
COPY portable/server.mjs portable/auth.mjs portable/db.mjs ./portable/
RUN mkdir /data && chown node:node /data
ENV DAYLINE_BIND=0.0.0.0 DAYLINE_DB_PATH=/data/dayline.sqlite PORT=8787 NODE_ENV=production
USER node
EXPOSE 8787
CMD ["node","portable/server.mjs"]
