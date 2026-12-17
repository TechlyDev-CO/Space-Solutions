#!/usr/bin/env node
/**
 * Studio Connector stub. Signs in, finishes queued picture jobs, and stops.
 * A shop PC with Blender replaces runConnectorStub. Passwords stay in the environment.
 *
 * CABINET_BACKEND_URL CABINET_PUBLISHABLE_KEY CABINET_EMAIL CABINET_PASSWORD node tools/studio-connector.mjs
 */
import { createClient } from "@aws-amplifygen3/backend-client-js";

function runConnectorStub(job) {
  return {
    status: "done",
    picture: job.projectName,
  };
}

const url = process.env.CABINET_BACKEND_URL ?? "";
const key = process.env.CABINET_PUBLISHABLE_KEY ?? "";
const email = process.env.CABINET_EMAIL ?? "";
const password = process.env.CABINET_PASSWORD ?? "";
if (!url || !key || !email || !password) {
  console.error("Set CABINET_BACKEND_URL, CABINET_PUBLISHABLE_KEY, CABINET_EMAIL, and CABINET_PASSWORD.");
  process.exit(1);
}

const client = createClient(url, key, { auth: { authMode: "token" } });
const signed = await client.auth.signIn.email({ email, password });
if (signed.error) {
  console.error("Sign-in failed.");
  process.exit(1);
}
const queued = await client.from("picture_jobs").select("id,status").eq("status", "queued");
if (queued.error) {
  console.error("Queued pictures could not be read.");
  process.exit(1);
}
const jobs = queued.data ?? [];
for (const job of jobs) {
  const result = runConnectorStub({ kind: "render-preview", projectName: "job" });
  const saved = await client.from("picture_jobs").update({ status: "done", picture: result.picture }).eq("id", job.id);
  if (saved.error) {
    console.error(`Job ${job.id} was not saved.`);
    process.exit(1);
  }
}
console.log(`Finished ${jobs.length} picture job${jobs.length === 1 ? "" : "s"}.`);
