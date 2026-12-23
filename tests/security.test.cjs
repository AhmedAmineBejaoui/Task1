const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { createDemoRecord, verifyDemoPassword, writeDemoRecord } = require("../secure-users");

const synthetic = "synthetic-demo-password-1";
test("unique salts and non-reversible verifier, never plaintext or system details", () => {
  const one = createDemoRecord("fictional", synthetic);
  const two = createDemoRecord("fictional", synthetic);
  assert.notEqual(one.salt, two.salt);
  assert.notEqual(one.verifier, two.verifier);
  assert.deepEqual(Object.keys(one), ["version","alias","createdAt","algorithm","parameters","salt","verifier"]);
  assert.equal(one.salt.length, 32);
  assert.equal(one.verifier.length, 64);
  assert.doesNotMatch(JSON.stringify(one), /synthetic-demo-password-1|hostname|launchArguments|workingDirectory/);
  assert.equal(verifyDemoPassword(one, synthetic), true);
  assert.equal(verifyDemoPassword(one, "synthetic-demo-password-2"), false);
});
test("invalid input and tampered records fail closed", () => {
  for (const alias of ["", "../x", "a\nb", "x".repeat(65)]) assert.throws(() => createDemoRecord(alias, synthetic));
  for (const password of ["short", "x".repeat(129)]) assert.throws(() => createDemoRecord("fictional", password));
  const one = createDemoRecord("fictional", synthetic);
  assert.equal(verifyDemoPassword({...one, parameters:{N:2 ** 30,r:8,p:1}},synthetic),false);
  assert.equal(verifyDemoPassword({...one, salt:"not-hex"},synthetic),false);
  assert.equal(verifyDemoPassword({...one, verifier:one.verifier.slice(1)},synthetic),false);
  assert.equal(verifyDemoPassword(null,synthetic),false);
});
test("local exclusive output is private on POSIX and omits real credential/system fields", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),"demo-verifier-test-"));
  try {
    const first = writeDemoRecord(directory,"fictional",synthetic);
    const second = writeDemoRecord(directory,"fictional",synthetic);
    assert.notEqual(first, second);
    assert.match(path.basename(first), /^demo-user-[a-f0-9-]+\.json$/);
    if (process.platform !== "win32") assert.equal(fs.statSync(first).mode & 0o077,0);
    const bytes = fs.readFileSync(first,"utf8");
    assert.doesNotMatch(bytes,/synthetic-demo-password-1|hostname|networkInterfaces|launchArguments/);
    assert.equal(verifyDemoPassword(JSON.parse(bytes),synthetic),true);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});
test("non-interactive launch refuses piped values and writes no record", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),"demo-cli-test-"));
  try {
    const result = spawnSync(process.execPath,[path.resolve(__dirname,"../secure-users.js")],{
      cwd:directory,input:"fictional\n"+synthetic+"\n",encoding:"utf8",timeout:10000
    });
    assert.equal(result.status,1);
    assert.match(result.stderr,/interactive terminal/);
    assert.doesNotMatch(result.stderr+result.stdout,/synthetic-demo-password-1/);
    assert.deepEqual(fs.readdirSync(directory),[]);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});
