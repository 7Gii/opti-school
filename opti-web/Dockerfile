# Web image (static build served by nginx), built from the opti-web folder:
#   docker build -t opti-web --build-arg VITE_API_URL=https://api.example.org opti-web
FROM node:24-bookworm-slim AS build
ARG VITE_API_URL
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN VITE_API_URL=$VITE_API_URL npm run build

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
