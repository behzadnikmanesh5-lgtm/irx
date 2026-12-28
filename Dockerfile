FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY . .

# The product, market and country pages in English and Persian, the catalogues,
# the sitemap and robots.txt are built from content.js here, so one edit there
# reaches every page on the next publish.
RUN node tools/pages.js

# The rules of P1 are checked in the build: a broken rule fails the publish
# instead of reaching the owner.
RUN node tools/selftest.js

# A key pasted into a file instead of a key card fails the build here: this
# repository is public, and a secret in it is a secret spent.
RUN node tools/secret-scan.js

# The pages the build just wrote are read back: a product, market or country
# page that is missing, a page in one language only, a link to nothing, a
# sitemap that skips or repeats a page, a shared title or a robots file that
# lets a password page into a search index fails the publish.
RUN node tools/site-test.js

# The publish output is built from an allowlist and proved here: if a document,
# a tool or a server file ever reaches `_site`, the publish fails instead of the
# report being served. It builds the folder and removes it again.
RUN node tools/publish-site.js --check

# The proposed migration and the code are compared here: a table the server
# writes and the migration forgets, or a foreign key to a table that does not
# exist, fails the publish. Nothing is connected to and nothing is executed.
RUN node tools/migration-check.js

# The status count is read from the matrix itself and from the P0 review, and the
# totals the review states are compared with the rows: a row missed by the count or
# a number that no longer matches its rows fails the publish, so a report cannot
# claim more than the table holds.
RUN node tools/matrix-count.js

# Every environment variable the server reads is compared with its inventory: a
# name the code reads and the inventory forgets fails the publish, and so does a
# value written into a file that is in the repository.
RUN node tools/env-check.js

# The server is started for real and asked what an anonymous caller gets and
# what the owner gets, so a guard that only looks right cannot be published.
RUN node tools/http-test.js

# Scenario E: the server is started with a database that cannot be reached, and
# must keep answering, say why, and keep a change in the memory it fell back to.
RUN node tools/offline-test.js

# The store's write rules in memory: a refused change leaves no trace, a valid one
# is kept, a repeat writes nothing. No database is opened, so a refused change
# cannot be saved later by the next write.
RUN node tools/store-test.js

# The outbox's delivery rules, with a stand-in channel that counts every hand-over:
# one message is one row, a restart keeps the row, a relay hands a row over once, a
# channel with no sender is not attempted, and a failing channel stops at its limit.
# No network and no database are used, so no real message can be sent here.
RUN node tools/outbox-test.js

ENV PORT=8080
EXPOSE 8080

CMD ["node", "server/index.js"]
