FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

# The product pages, the catalogue, the sitemap and robots.txt are built from
# content.js here, so one edit there reaches every page on the next publish.
RUN node tools/pages.js

# The rules of P1 are checked in the build: a broken rule fails the publish
# instead of reaching the owner.
RUN node tools/selftest.js

# A key pasted into a file instead of a key card fails the build here: this
# repository is public, and a secret in it is a secret spent.
RUN node tools/secret-scan.js

# The pages the build just wrote are read back: a product page that is missing,
# a catalogue link to nothing, a sitemap that skips a page or names one twice, or
# a robots file that lets a password page into a search index fails the publish.
RUN node tools/site-test.js

# The proposed migration and the code are compared here: a table the server
# writes and the migration forgets, or a foreign key to a table that does not
# exist, fails the publish. Nothing is connected to and nothing is executed.
RUN node tools/migration-check.js

# The server is started for real and asked what an anonymous caller gets and
# what the owner gets, so a guard that only looks right cannot be published.
RUN node tools/http-test.js

# Scenario E: the server is started with a database that cannot be reached, and
# must keep answering, say why, and keep a change in the memory it fell back to.
RUN node tools/offline-test.js

ENV PORT=8080
EXPOSE 8080

CMD ["node", "server/index.js"]
