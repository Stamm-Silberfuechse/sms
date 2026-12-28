# the handbook of this version (#97): built once here, published from the app (Verwaltung → Datenschutz) without mkdocs at runtime
FROM squidfunk/mkdocs-material:9.7.1 AS handbook
COPY --from=docs . /docs
RUN mkdocs build --strict --config-file /docs/mkdocs.yml --site-dir /site

# pinned by digest (Dependabot proposes new digests); the packages are updated at every build (apk upgrade)
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
# SEPA direct debits are built with python-sepaxml (schema-validated), see sepa/sepa_build.py; ffmpeg cuts video frames (src/frames.js)
RUN apk upgrade --no-cache && apk add --no-cache python3 py3-lxml py3-pip ffmpeg \
  && pip install --no-cache-dir --break-system-packages --root-user-action=ignore sepaxml==2.7.0 \
  && apk del py3-pip
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
# the running image needs no package manager (fewer packages to patch, nothing to install at runtime)
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY src ./src
COPY sepa ./sepa
# imprint and privacy notice templates (#96), from the repository's docs/ (build context "docs", see compose.yaml)
COPY --from=docs impressum.html datenschutz.html ./legal/
COPY --from=handbook /site ./docs-site
# where publishing writes (DOCS_PUBLISH_DIR, compose.yaml); a fresh named volume takes this owner
RUN mkdir -p /var/lib/sms-docs && chown node:node /var/lib/sms-docs
# version (<year>.<month>.<day>+<iteration>, from scripts/version.sh) and commit
ARG SMS_VERSION=
ARG SMS_COMMIT=
ENV SMS_VERSION=$SMS_VERSION SMS_COMMIT=$SMS_COMMIT
USER node
EXPOSE 3000
CMD ["node", "src/index.js"]
