# pinned by digest (Dependabot proposes new digests); the packages are updated at every build (apk upgrade)
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
# SEPA direct debits are built with python-sepaxml (schema-validated), see sepa/sepa_build.py
RUN apk upgrade --no-cache && apk add --no-cache python3 py3-lxml py3-pip \
  && pip install --no-cache-dir --break-system-packages --root-user-action=ignore sepaxml==2.7.0 \
  && apk del py3-pip
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
# the running image needs no package manager (fewer packages to patch, nothing to install at runtime)
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY src ./src
COPY sepa ./sepa
# version (<year>.<month>.<day>+<iteration>, from scripts/version.sh) and commit
ARG SMS_VERSION=
ARG SMS_COMMIT=
ENV SMS_VERSION=$SMS_VERSION SMS_COMMIT=$SMS_COMMIT
USER node
EXPOSE 3000
CMD ["node", "src/index.js"]
