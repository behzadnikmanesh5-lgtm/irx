/* The build runs this: a key that was pasted into a file instead of a key card
   fails the publish. The app's keys belong in the app (or, for a server app, in
   its environment), never in the repository, which is public.

   It reads every text file of the project, skips the folders that are not the
   project's own (installed dependencies, the git history, images), and looks for
   the shapes a real secret has. A placeholder - `user:password@`, `npg_…`,
   `postgresql://x` - is deliberately not matched: the guides and the tests are
   full of them, and a check that cries wolf is a check nobody reads.

   A finding prints the file and the line, never the value itself: the log of a
   failed build is not a place to publish a key either. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SKIP = ["node_modules", ".git", "images", ".cache"];

const PATTERNS = [
  { name: "a Neon password", pattern: /npg_[A-Za-z0-9]{8,}/ },
  /* A guide writes `user:password@` and the tests write `user:pass@`: a real
     password is long, and the placeholder words are not. */
  { name: "a Postgres string with user:password", pattern: /postgres(ql)?:\/\/[A-Za-z0-9._-]+:(?!password|passphrase|secret)[A-Za-z0-9._-]{16,}@/ },
  { name: "an Anthropic key", pattern: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "an OpenAI key", pattern: /sk-[A-Za-z0-9]{32,}/ },
  { name: "an AWS key", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "a private key", pattern: /-----BEGIN[A-Z ]*PRIVATE KEY-----/ },
  { name: "a Telegram bot token", pattern: /[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}/ },
  { name: "a Slack token", pattern: /xox[baprs]-[A-Za-z0-9-]{20,}/ },
  { name: "a GitHub token", pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ }
];

/* A file of these extensions is read as text; anything else is a picture or a
   font, and a key pasted into one of those is a different problem. */
const TEXT = [".js", ".json", ".html", ".css", ".md", ".txt", ".yml", ".yaml", ".toml", ".xml", ".svg"];

function walk(dir, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP.indexOf(entry.name) !== -1) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, out); continue; }
    if (TEXT.indexOf(path.extname(entry.name).toLowerCase()) === -1) continue;
    out.push(full);
  }
  return out;
}

const failures = [];
let scanned = 0;

const files = fs.existsSync(ROOT) ? walk(ROOT, []) : [];
for (const file of files) {
  const relative = path.relative(ROOT, file);
  /* A file that is not meant to be committed, even if someone added it. */
  if (/(^|\/)\.env(\.|$)/.test(relative) && relative.indexOf(".env.example") === -1) {
    failures.push(relative + ": an env file is in the repository");
    continue;
  }
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    continue;
  }
  scanned += 1;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    for (const rule of PATTERNS) {
      if (rule.pattern.test(lines[i])) {
        failures.push(relative + ":" + (i + 1) + " looks like " + rule.name);
      }
    }
  }
}

if (!scanned) {
  console.error("[irx] secret scan could not read a single file");
  process.exit(1);
}

if (failures.length) {
  console.error("[irx] secret scan FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] secret scan: " + scanned + " files, no key in any of them");
