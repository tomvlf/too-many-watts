# Stage 1 uses Node to turn editable source into browser-ready files.
# The digest fixes the exact base image; it must be updated deliberately for patches.
FROM docker.io/library/node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS build

WORKDIR /app

COPY package.json package-lock.json ./
# Install the exact dependency versions recorded in the lockfile. Install
# scripts are skipped: the build tooling ships prebuilt native binaries through
# optional dependencies, and a compromised package should not run code during
# the image build. Verify `npm run build` after changing dependencies.
RUN npm ci --ignore-scripts --no-audit --no-fund

RUN apk add --no-cache git

COPY . .
ARG TOO_MANY_WATTS_BUILD_VERSION=development
ARG TOO_MANY_WATTS_BUILD_REVISION=
# Require passing tests before embedding the release label and building the app.
# Security-header hashes must be regenerated whenever the built HTML changes.
RUN git init -q \
    && npm test -- --runInBand \
    && rm -rf .git \
    && node scripts/write-build-info.mjs src/platform/build-info.json \
    && npm run build \
    && node scripts/write-security-headers.mjs dist/index.html /app/security-headers.conf

# Stage 2 serves only the built files. Use the maintained NGINX unprivileged registry; the former
# nginxinc registry is archived. Pin the patched stable release, refresh every installed Alpine
# package, and let the vulnerability gate verify the complete runtime package set before publication.
FROM docker.io/nginx/nginx-unprivileged:1.31.10-alpine3.24@sha256:2f67b750ab262c5821e067286dd0dc1adaee0ee8418fbe4956e751ac614b668a

USER root
RUN apk upgrade --no-cache

COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/dist/ /usr/share/nginx/html/

USER 101:101
EXPOSE 8080
# Check that the local web page responds, not that a trainer or provider is connected.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/"]
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
