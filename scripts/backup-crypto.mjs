#!/usr/bin/env node

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { createReadStream, createWriteStream, openSync, readSync, closeSync, statSync } from "node:fs";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("PAYR2V1\0");
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + SALT_BYTES + IV_BYTES;

const [mode, inputPath, outputPath] = process.argv.slice(2);
const passphrase = process.env.R2_BACKUP_ENCRYPTION_KEY;

if (!passphrase || passphrase.length < 32) {
  throw new Error("R2_BACKUP_ENCRYPTION_KEY must contain at least 32 characters");
}

if (!inputPath || !outputPath || !["encrypt", "decrypt"].includes(mode)) {
  throw new Error("Usage: backup-crypto.mjs <encrypt|decrypt> <input> <output>");
}

const encrypt = async () => {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const output = createWriteStream(outputPath, { mode: 0o600 });
  output.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(inputPath), cipher, output, { end: false });
  await new Promise((resolve, reject) => {
    output.on("error", reject);
    output.end(cipher.getAuthTag(), resolve);
  });
};

const decrypt = async () => {
  const size = statSync(inputPath).size;
  if (size <= HEADER_BYTES + TAG_BYTES) throw new Error("Encrypted backup is truncated");

  const descriptor = openSync(inputPath, "r");
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    readSync(descriptor, header, 0, HEADER_BYTES, 0);
    readSync(descriptor, tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    closeSync(descriptor);
  }

  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Encrypted backup header is invalid");
  }

  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
  const iv = header.subarray(MAGIC.length + SALT_BYTES, HEADER_BYTES);
  const key = scryptSync(passphrase, salt, 32);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  await pipeline(
    createReadStream(inputPath, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
    decipher,
    createWriteStream(outputPath, { mode: 0o600 }),
  );
};

await (mode === "encrypt" ? encrypt() : decrypt());
