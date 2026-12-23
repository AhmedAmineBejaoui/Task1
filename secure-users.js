// Offline educational password-verifier demo. Never enter an existing account password.
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, randomUUID, scryptSync, timingSafeEqual } = require("node:crypto");
const readline = require("node:readline/promises");
const { Writable } = require("node:stream");

const KDF = Object.freeze({ N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const validPassword = value => typeof value === "string" &&
  Buffer.byteLength(value, "utf8") >= 12 && Buffer.byteLength(value, "utf8") <= 128;
const validAlias = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);

function createDemoRecord(alias, password) {
  if (!validAlias(alias)) throw new Error("Choose a demo alias (1–64 letters, digits, _ or -).");
  if (!validPassword(password)) throw new Error("Choose a new demo password of 12–128 UTF-8 bytes.");
  const salt = randomBytes(SALT_BYTES);
  const verifier = scryptSync(password, salt, KEY_BYTES, KDF);
  return {
    version: 1,
    alias,
    createdAt: new Date().toISOString(),
    algorithm: "scrypt",
    parameters: { N: KDF.N, r: KDF.r, p: KDF.p },
    salt: salt.toString("hex"),
    verifier: verifier.toString("hex")
  };
}

// Fixed cost parameters: a modified file cannot cause unbounded memory or CPU use.
function verifyDemoPassword(record, password) {
  if (!record || record.version !== 1 || record.algorithm !== "scrypt" ||
      !validAlias(record.alias) || !validPassword(password) ||
      record.parameters?.N !== KDF.N || record.parameters?.r !== KDF.r || record.parameters?.p !== KDF.p ||
      typeof record.salt !== "string" || !/^[0-9a-f]{32}$/.test(record.salt) ||
      typeof record.verifier !== "string" || !/^[0-9a-f]{64}$/.test(record.verifier)) return false;
  const expected = Buffer.from(record.verifier, "hex");
  const actual = scryptSync(password, Buffer.from(record.salt, "hex"), KEY_BYTES, KDF);
  return timingSafeEqual(actual, expected);
}

function writeDemoRecord(directory, alias, password) {
  // Construct the record ourselves; do not persist arbitrary caller-supplied fields.
  const record = createDemoRecord(alias, password);
  const filename = path.join(directory, `demo-user-${randomUUID()}.json`);
  fs.writeFileSync(filename, JSON.stringify(record, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return filename;
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("This offline demo requires an interactive terminal; do not pipe passwords or use command-line password arguments.");
    process.exitCode = 1;
    return;
  }

  console.log("Offline educational demo only. Never enter a real account password or personal username.");
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (muted) return callback();
      process.stdout.write(chunk, encoding, callback);
    }
  });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const controller = new AbortController();
  rl.on("SIGINT", () => controller.abort());

  try {
    const alias = (await rl.question("Demo alias: ", { signal: controller.signal })).trim();
    if (!validAlias(alias)) throw new Error("invalid alias");
    process.stdout.write("New demo password (hidden, 12–128 bytes): ");
    muted = true;
    const password = await rl.question("", { signal: controller.signal });
    muted = false;
    process.stdout.write("\n");
    if (!validPassword(password)) throw new Error("invalid demo password");
    const filename = writeDemoRecord(process.cwd(), alias, password);
    console.log(`Demo verifier created: ${path.basename(filename)}`);
  } catch {
    if (muted) process.stdout.write("\n");
    console.error("Demo cancelled or could not create a verifier. No password or system details will be logged.");
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

if (require.main === module) void main();
module.exports = { createDemoRecord, verifyDemoPassword, writeDemoRecord };
