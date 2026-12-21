import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`create role authenticated; create role anon; create role service_role; create schema auth;
create table auth."user"(id text primary key, name text);
create function auth.uid() returns text language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub', nullif(current_setting('app.who',true),''))$$;
grant usage on schema auth to authenticated;
insert into auth."user"(id, name) values ('owner','Owner'),('admin','Admin'),('member','Member'),('outsider','Outsider');`);

const migrations = new URL("../migrations/", import.meta.url);
for (const f of readdirSync(migrations)
  .filter((name) => name.endsWith(".sql"))
  .sort()) {
  await db.exec(readFileSync(new URL(f, migrations), "utf8"));
}

const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const val = async (sql, params) => Object.values(await one(sql, params))[0];
const resetClaims = () => db.query("select set_config('request.jwt.claims','',false)");
const asPerson = async (who) => {
  await resetClaims();
  await db.exec(`set app.who='${who}'`);
};
const raises = async (sql, params, needle) => {
  await assert.rejects(() => db.query(sql, params), (err) => {
    const text = String(err?.message || err);
    if (needle) assert.match(text, new RegExp(needle));
    return true;
  });
};

await db.exec(`
insert into businesses(id,name,owner_id) overriding system value values (1,'Shop','owner');
insert into memberships(business_id,user_id,role) values (1,'admin','admin'),(1,'member','member');
insert into clients(id,business_id,name) overriding system value values (1,1,'Client');
insert into projects(id,client_id,business_id,name,created_by,visibility) overriding system value values
  (10,1,1,'Owner private','owner','private'),
  (11,1,1,'Member private','member','private'),
  (12,1,1,'Company','owner','company');
insert into parts(business_id,project_id,label,length_in,width_in,qty,grain,band_long,band_short,piece_key) values
  (1,10,'Side',30,12,1,false,1,0,'p10'),
  (1,11,'Shelf',24,11,2,true,0,1,'p11'),
  (1,12,'Door',28,14,1,true,1,1,'p12');
`);

const memberCtx = await val("select ai_context('member',1)");
assert.equal(memberCtx.member, true);
assert.equal(memberCtx.manager, false);
assert.equal(memberCtx.connection, null);
const ownerCtx = await val("select ai_context('owner',1)");
assert.equal(ownerCtx.member, true);
assert.equal(ownerCtx.manager, true);
const adminCtx = await val("select ai_context('admin',1)");
assert.equal(adminCtx.member, true);
assert.equal(adminCtx.manager, true);
const outsiderCtx = await val("select ai_context('outsider',1)");
assert.equal(outsiderCtx.member, false);
assert.equal(outsiderCtx.manager, false);
assert.equal(outsiderCtx.connection, null);
console.log("ai_context membership and manager flags passed");

const secret = { v: 1, data: "sealed-key" };
await raises(
  "select ai_set_connection('member',1,'anthropic','claude','Shop','abcd',$1::jsonb,500)",
  [JSON.stringify(secret)],
  "not allowed",
);
await raises(
  "select ai_set_connection('outsider',1,'anthropic','claude','Shop','abcd',$1::jsonb,500)",
  [JSON.stringify(secret)],
  "not allowed",
);
await db.query("select ai_set_connection('admin',1,'anthropic','claude','Shop','abcd',$1::jsonb,500)", [
  JSON.stringify(secret),
]);
const afterSet = await val("select ai_context('admin',1)");
assert.equal(afterSet.connection.provider, "anthropic");
assert.equal(afterSet.connection.model, "claude");
assert.equal(afterSet.connection.last4, "abcd");
assert.equal(afterSet.connection.monthlyLimit, 500);
assert.equal("secret" in afterSet.connection, false);
assert.equal(JSON.stringify(afterSet).includes("sealed-key"), false);
const memberSecret = await val("select ai_secret('member',1)");
assert.deepEqual(memberSecret.secret, secret);
assert.equal(await val("select ai_secret('outsider',1)"), null);
await raises("select ai_clear_connection('member',1)", [], "not allowed");
assert.equal((await q("select kind from ai_audit where kind='connection.set'")).length, 1);
await db.query("select ai_clear_connection('owner',1)");
assert.equal((await q("select * from ai_shop_connections")).length, 0);
assert.equal((await q("select kind from ai_audit where kind='connection.clear'")).length, 1);
console.log("ai_set_connection, ai_secret, ai_clear_connection and audit passed");

await db.query("select ai_set_connection('admin',1,'openai','gpt','Shop','wxyz',$1::jsonb,2)", [
  JSON.stringify(secret),
]);
const firstCount = await val("select ai_count('member',1,10,20,'{}'::jsonb)");
assert.equal(firstCount.requests, 1);
assert.equal(firstCount.over, false);
const usage1 = await one("select requests, input_tokens, output_tokens from ai_usage where business_id=1");
assert.equal(Number(usage1.requests), 1);
assert.equal(Number(usage1.input_tokens), 10);
assert.equal(Number(usage1.output_tokens), 20);
const secondCount = await val("select ai_count('owner',1,3,4,'{}'::jsonb)");
assert.equal(secondCount.requests, 2);
assert.equal(secondCount.limit, 2);
assert.equal(secondCount.over, true);
const usage2 = await one("select requests, input_tokens, output_tokens from ai_usage where business_id=1");
assert.equal(Number(usage2.requests), 2);
assert.equal(Number(usage2.input_tokens), 13);
assert.equal(Number(usage2.output_tokens), 24);
await raises("select ai_count('outsider',1,1,1,'{}'::jsonb)", [], "not allowed");
console.log("ai_count monthly usage and cap passed");

const audit = await val("select ai_audit_list('admin',1,50)");
assert.ok(Array.isArray(audit) && audit.length >= 2);
for (let i = 1; i < audit.length; i++) {
  assert.ok(new Date(audit[i - 1].at) >= new Date(audit[i].at));
}
assert.ok(audit.every((row) => typeof row.who === "string" && row.who.length > 0));
assert.ok(audit.some((row) => row.who === "Admin" || row.who === "Owner" || row.who === "Member"));
await raises("select ai_audit_list('member',1,50)", [], "not allowed");
console.log("ai_audit_list manager access and order passed");

const memberSnap = await val("select mcp_snapshot('member',1)");
const memberIds = memberSnap.projects.map((p) => Number(p.id)).sort((a, b) => a - b);
assert.deepEqual(memberIds, [11, 12]);
const ownerSnap = await val("select mcp_snapshot('owner',1)");
assert.deepEqual(
  ownerSnap.projects.map((p) => Number(p.id)).sort((a, b) => a - b),
  [10, 11, 12],
);
await raises("select mcp_snapshot('outsider',1)", [], "not allowed");
const part = memberSnap.projects.find((p) => Number(p.id) === 11).parts[0];
assert.deepEqual(Object.keys(part).sort(), [
  "bandLong",
  "bandShort",
  "grain",
  "id",
  "label",
  "lengthIn",
  "qty",
  "widthIn",
]);
assert.equal(part.id, "p11");
assert.equal(part.label, "Shelf");
console.log("mcp_snapshot project visibility and part keys passed");

await db.exec(`insert into mcp_clients(client_id,name,redirect_uris) values ('claude','Claude','["https://example.test/cb"]')`);
const req1 = await val(
  `insert into mcp_requests(client_id,redirect_uri,challenge,scope,state)
   values ('claude','https://example.test/cb','chal','shop:read shop:write','s1') returning id`,
);
await raises("select mcp_grant('outsider',$1,1,false)", [req1], "not allowed");
const readGrant = await val("select mcp_grant('member',$1,1,false)", [req1]);
assert.equal(readGrant.scope, "shop:read");
await raises("select mcp_grant('member',$1,1,false)", [req1], "request expired");
const req2 = await val(
  `insert into mcp_requests(client_id,redirect_uri,challenge,scope)
   values ('claude','https://example.test/cb','chal2','shop:read shop:write') returning id`,
);
const writeGrant = await val("select mcp_grant('member',$1,1,true)", [req2]);
assert.equal(writeGrant.scope, "shop:read shop:write");
const reqExpired = await val(
  `insert into mcp_requests(client_id,redirect_uri,challenge,scope,expires_at)
   values ('claude','https://example.test/cb','chal3','shop:read shop:write', now() - interval '1 minute') returning id`,
);
await raises("select mcp_grant('member',$1,1,true)", [reqExpired], "request expired");
console.log("mcp_grant consent, scope and expiry passed");

const family = "11111111-1111-4111-8111-111111111111";
await db.query(
  `insert into mcp_tokens(token_hash,grant_id,kind,family,expires_at) values
    ('access-live',$1,'access',$2, now() + interval '1 hour'),
    ('refresh-live',$1,'refresh',$2, now() + interval '30 days'),
    ('access-old',$1,'access',$2, now() - interval '1 hour')`,
  [writeGrant.grant, family],
);
const live = await val("select mcp_token_grant('access-live')");
assert.equal(live.user, "member");
assert.equal(Number(live.shop), 1);
assert.equal(live.scope, "shop:read shop:write");
assert.equal(await val("select mcp_token_grant('access-old')"), null);
const rotated = await val(
  "select mcp_rotate('refresh-live','access-new','refresh-new', now() + interval '1 hour', now() + interval '30 days')",
);
assert.equal(rotated.grant, writeGrant.grant);
assert.equal((await q("select token_hash from mcp_tokens where token_hash in ('access-new','refresh-new')")).length, 2);
const reused = await val(
  "select mcp_rotate('refresh-live','access-x','refresh-x', now() + interval '1 hour', now() + interval '30 days')",
);
assert.equal(reused.error, "reused");
assert.equal(
  (await q("select token_hash from mcp_tokens where family=$1 and revoked_at is null", [family])).length,
  0,
);
assert.equal(await val("select mcp_token_grant('access-new')"), null);
console.log("mcp tokens, expiry, rotate and reuse passed");

await raises("select mcp_propose($1,11,'pieces.add','{}'::jsonb,'add')", [readGrant.grant], "read only");
await raises("select mcp_propose($1,10,'pieces.add','{}'::jsonb,'add')", [writeGrant.grant], "not allowed");
const proposalId = await val("select mcp_propose($1,11,'pieces.add','{}'::jsonb,'add shelf')", [writeGrant.grant]);
assert.match(String(proposalId), /^[0-9a-f-]{36}$/i);
await asPerson("member");
const mine = await val("select my_proposals(1)");
assert.equal(mine.length, 1);
assert.equal(mine[0].id, proposalId);
await asPerson("owner");
assert.equal(await val("select decide_proposal($1,true)", [proposalId]), false);
await asPerson("member");
assert.equal(await val("select decide_proposal($1,true)", [proposalId]), true);
assert.equal(await val("select decide_proposal($1,true)", [proposalId]), false);
console.log("mcp_propose, my_proposals and decide_proposal passed");

const pendingId = await val("select mcp_propose($1,11,'pieces.add','{}'::jsonb,'again')", [writeGrant.grant]);
await db.query(
  `insert into mcp_tokens(token_hash,grant_id,kind,family,expires_at)
   values ('access-keep',$1,'access',$2, now() + interval '1 hour')`,
  [writeGrant.grant, "22222222-2222-4222-8222-222222222222"],
);
await asPerson("member");
const connectors = await val("select my_connectors()");
assert.ok(connectors.some((c) => c.id === writeGrant.grant || c.id === readGrant.grant));
assert.equal(await val("select revoke_connector($1)", [writeGrant.grant]), true);
assert.ok((await q("select revoked_at from mcp_tokens where grant_id=$1", [writeGrant.grant])).every((t) => t.revoked_at));
assert.equal((await one("select status from ai_proposals where id=$1", [pendingId])).status, "declined");
console.log("my_connectors and revoke_connector passed");

const req3 = await val(
  `insert into mcp_requests(client_id,redirect_uri,challenge,scope)
   values ('claude','https://example.test/cb','chal4','shop:read shop:write') returning id`,
);
const laterGrant = await val("select mcp_grant('member',$1,1,true)", [req3]);
await val("select api_key_create('member',1,'Claude',true,'key-leaver','1234')");
await db.exec("delete from memberships where business_id=1 and user_id='member'");
await raises("insert into mcp_grants(client_id,user_id,business_id,scope) values ('claude','member',1,'shop:read')", [], "not allowed");
await db.exec("insert into memberships(business_id,user_id,role) values (1,'member','member')");
assert.equal(await val("select mcp_token_grant('key-leaver')"), null);
await db.exec("delete from memberships where business_id=1 and user_id='member'");
assert.ok((await one("select revoked_at from mcp_grants where id=$1", [laterGrant.grant])).revoked_at);
assert.ok((await one("select revoked_at from mcp_grants where id=$1", [readGrant.grant])).revoked_at);
console.log("ai_forget_member revokes grants when membership is deleted");

await raises("select api_key_create('outsider',1,'Claude',false,'key-x','abcd')", [], "not allowed");
const keyGrant = await val("select api_key_create('owner',1,'  ',true,'key-owner','wxyz')");
const keyed = await val("select mcp_token_grant('key-owner')");
assert.equal(keyed.grant, keyGrant);
assert.equal(keyed.user, "owner");
assert.equal(keyed.scope, "shop:read shop:write");
assert.equal(keyed.client, "Claude (key …wxyz)");
const readKey = await val("select api_key_create('admin',1,'Desk',false,'key-admin','abcd')");
assert.equal((await val("select mcp_token_grant('key-admin')")).scope, "shop:read");
// A refresh token never opens the endpoint, and a key can't be rotated like one.
assert.equal((await val("select mcp_rotate('key-owner','a','b',now(),now())")).error, "invalid");
await asPerson("owner");
const listed = (await val("select my_connectors()")).find((row) => row.id === keyGrant);
assert.equal(listed.key, true);
assert.ok(listed.expiresAt);
assert.equal(await val("select revoke_connector($1)", [keyGrant]), true);
assert.equal(await val("select mcp_token_grant('key-owner')"), null);
await resetClaims();
assert.ok(readKey);
for (let i = 0; i < 19; i += 1) await val("select api_key_create('admin',1,'More',false,$1,'abcd')", [`key-more-${i}`]);
await raises("select api_key_create('admin',1,'One too many',false,'key-21','abcd')", [], "too many keys");
console.log("api_key_create, key tokens, listing, revoking and the key limit passed");

await resetClaims();
await db.exec("set role authenticated; set app.who='member'");
await raises("select * from ai_shop_connections");
await raises("select * from ai_usage");
await raises("select * from ai_audit");
await raises("select * from mcp_tokens");
await raises("select ai_secret('member',1)");
await raises("select api_key_create('member',1,'x',false,'k','abcd')");
assert.equal(await val("select ai_whoami()"), "member");
await db.exec("reset role");
console.log("authenticated table and function privileges passed");

await db.close();
