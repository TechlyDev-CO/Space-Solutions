#!/usr/bin/env node
/**
 * Proves one signed-in shop cannot read another, and an anonymous key cannot list shops.
 * Usage: CABINET_BACKEND_URL CABINET_PUBLISHABLE_KEY CABINET_EMAIL_A CABINET_PASSWORD_A
 *        CABINET_EMAIL_B CABINET_PASSWORD_B node tools/tenant_isolation.mjs
 * Passwords stay in the environment. They are not written by this script.
 */
import { createClient } from "@aws-amplifygen3/backend-client-js";

const url = process.env.CABINET_BACKEND_URL ?? "";
const key = process.env.CABINET_PUBLISHABLE_KEY ?? "";
const emailA = process.env.CABINET_EMAIL_A ?? "";
const passwordA = process.env.CABINET_PASSWORD_A ?? "";
const emailB = process.env.CABINET_EMAIL_B ?? "";
const passwordB = process.env.CABINET_PASSWORD_B ?? "";

if (!url || !key || !emailA || !passwordA || !emailB || !passwordB) {
  console.error("Missing CABINET_BACKEND_URL, CABINET_PUBLISHABLE_KEY, or the two accounts.");
  process.exit(1);
}

const anon = createClient(url, key, { auth: { authMode: "token" } });
const anonRead = await anon.from("businesses").select("id");
if (!anonRead.error) {
  console.error("Anonymous read was allowed.");
  process.exit(1);
}

async function shopsFor(email, password) {
  const client = createClient(url, key, { auth: { authMode: "token" } });
  const signed = await client.auth.signIn.email({ email, password });
  if (signed.error) throw new Error(`${email} could not sign in`);
  const rows = await client.from("businesses").select("id,name");
  if (rows.error) throw new Error(rows.error.message ?? "shops could not be read");
  return new Set((rows.data ?? []).map((row) => String(row.id)));
}

const a = await shopsFor(emailA, passwordA);
const b = await shopsFor(emailB, passwordB);
const overlap = [...a].filter((id) => b.has(id));
if (a.size === 0 || b.size === 0 || overlap.length > 0) {
  console.error(`Isolation failed. A=${a.size} B=${b.size} shared=${overlap.length}`);
  process.exit(1);
}
console.log(`Isolated. Shop A has ${a.size}, shop B has ${b.size}, shared 0. Anonymous read denied.`);
