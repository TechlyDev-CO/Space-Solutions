import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { register } from "node:module";
import { shopSaves } from "../apps/web/src/shop-saves.ts";
import { emptyBook, emptyDetails } from "../apps/web/src/book.ts";
register("./ts-shop-loader.mjs", import.meta.url);
const { callCommand, emptySession } = await import("../packages/shop/src/commands.ts");
const db = new PGlite();
await db.exec(`create role authenticated; create role anon; create schema auth; create table auth."user"(id text primary key);
create function auth.uid() returns text language sql as $$select current_setting('app.who')$$;
grant usage on schema auth to authenticated;
insert into auth."user" values ('a'),('b');`);
const migrations = new URL("../migrations/", import.meta.url);
for (const f of readdirSync(migrations)
  .filter((name) => name.endsWith(".sql"))
  .sort())
  await db.exec(readFileSync(new URL(f, migrations), "utf8"));
const guideId = "00000000-0000-4000-8000-000000000022";
await db.query("insert into cut_guides(id, payload) values ($1,'encrypted')", [guideId]);
for (const role of ["anon", "authenticated"]) {
  await db.exec(`set role ${role}`);
  await assert.rejects(db.exec("select * from cut_guides"));
  await assert.rejects(db.exec("insert into cut_guides(payload) values ('other')"));
  const read = async (id) => (await db.query("select read_cut_guide($1) as value", [id])).rows[0].value;
  assert.equal(await read(guideId), "encrypted");
  assert.equal(await read("00000000-0000-4000-8000-000000000023"), null);
  await db.exec("reset role");
}
await db.exec("set role authenticated; set app.who='a'");
// The web app creates a new account's first shop with insert ... returning.
assert.equal((await db.query("insert into businesses(name) values('A') returning id,name")).rows[0].name, "A");
await db.exec(`
insert into clients(business_id,name) values(1,'X');
insert into projects(business_id,client_id,name) values(1,1,'Run');
update projects set view_token='00000000-0000-4000-8000-000000000001',presentation='{"name":"Library"}' where id=1;
insert into quotes(business_id,project_id,token,snapshot) values (1,1,'secret','{"quote":{"totalCents":15000}}');
select save_cabinet_parts(1,1,'[{"id":"abc","label":"A","lengthIn":34,"widthIn":14,"qty":2,"grain":true,"bandLong":0,"bandShort":0}]','{"boxColorId":"white"}');
insert into documents(business_id,project_id,kind,title,image) values(1,1,'render','View','data:image/jpeg;base64,abc');`);
assert.equal((await db.query("select piece_key from parts")).rows[0].piece_key, "abc");
await assert.rejects(db.exec("select save_cabinet_parts(1,1,'[{}]',null)"));
assert.equal((await db.query("select count(*) from parts")).rows[0].count, 1);
// Exercise the command and web save paths together, using the same SQL as the hosted shop.
let session = callCommand(emptySession(), "jobs.create", { id: "1" }, "you").session;
const command = (name, args) => {
  const outcome = callCommand(session, name, { jobId: "1", ...args }, "you");
  assert.ok(outcome.ok);
  session = outcome.session;
};
for (let i = 0; i < 3; i++) command("pieces.add", { lengthIn: 34, widthIn: 14, qty: 1 });
command("pieces.remove", { partId: session.jobs[0].parts[0].id });
command("pieces.add", { lengthIn: 32, widthIn: 12, qty: 2 });
const file = { text: "part,length,width,qty\nShelf,22,12,1\nDoor,24,16,2" };
command("import.file", file);
command("import.file", file);
const parts = session.jobs[0].parts;
assert.equal(new Set(parts.map((p) => p.id)).size, 7);
let offline = true;
let status;
const writes = [];
const initial = emptyBook();
const queue = shopSaves(
  initial,
  {
    async project(id, pieces, details) {
      writes.push(pieces);
      if (offline) throw Error("offline");
      await db.query("select save_cabinet_parts(1,$1,$2,$3)", [
        id,
        pieces === null ? null : JSON.stringify(pieces),
        JSON.stringify(details),
      ]);
    },
    async catalog() {
      throw Error("unexpected catalog change");
    },
  },
  (next) => {
    status = next;
  },
);
let book = { ...initial, parts: { 1: parts } };
queue.update(book);
assert.equal(await queue.flush(), false);
assert.deepEqual(status, { pending: true, error: "offline" });
assert.equal((await db.query("select piece_key from parts")).rows[0].piece_key, "abc");
offline = false;
book = { ...book, details: { 1: { ...emptyDetails(), phone: "555" } } };
queue.update(book);
assert.ok(await queue.flush());
assert.equal(writes[1], parts);
assert.deepEqual(
  (await db.query("select piece_key from parts order by id")).rows.map((r) => r.piece_key),
  parts.map((p) => p.id),
);
assert.equal((await db.query("select job_details->>'phone' as phone from projects")).rows[0].phone, "555");
offline = true;
queue.update({ ...book, details: { 1: { ...book.details[1], phone: "556" } } });
assert.equal(await queue.flush(), false);
assert.equal(writes.at(-1), null);
offline = false;
queue.retry();
assert.ok(await queue.flush());
assert.equal(status.pending, false);
assert.equal((await db.query("select job_details->>'phone' as phone from projects")).rows[0].phone, "556");

// A details edit can arrive during an in-flight parts write. The newer snapshot must win.
let rejectFirst;
const delayed = new Promise((_, reject) => {
  rejectFirst = reject;
});
const sent = [];
const blocked = shopSaves(
  initial,
  {
    async project(id, pieces, details) {
      sent.push({ id, pieces, details });
      if (sent.length === 1) await delayed;
    },
    async catalog() {},
  },
  () => {},
);
blocked.update({ ...initial, parts: book.parts });
await Promise.resolve();
blocked.update(book);
rejectFirst(Error("timeout"));
assert.ok(await blocked.flush());
assert.equal(sent.length, 2);
assert.equal(sent[1].pieces, parts);
assert.equal(sent[1].details.phone, "555");
console.log("Repeated imports, failed writes, retry and concurrent edits passed");
await db.exec("set app.who='b'");
await assert.rejects(db.exec("select save_cabinet_parts(1,1,'[]',null)"));
assert.equal((await db.query("select * from documents")).rows.length, 0);
await db.exec("set app.who='a'; insert into memberships(business_id,user_id,role) values(1,'b','member'); set app.who='b'");
assert.equal((await db.query("select * from documents")).rows.length, 1);
await db.exec("select save_cabinet_parts(1,1,null,'{}')");
assert.equal((await db.query("update businesses set name='Not allowed' returning id")).rows.length, 0);
await db.exec("set app.who='a'; delete from memberships where user_id='b'; set app.who='b'");
assert.equal((await db.query("select * from projects")).rows.length, 0);
const value = async (sql, args = []) => (await db.query("select " + sql + " as result", args)).rows[0].result;
const inbox = () => value("work_inbox()");
const request =
  "request_work(1,'render','Door study','Check tone',null,'b','{\"version\":1,\"units\":\"in\",\"panels\":[{}]}')";
await assert.rejects(value(request));
await db.exec("set app.who='a'");
const task = await value(request);
const general = await value("request_work(1,'install','Measure','',null,null,null)");
const act = (id, action, claim = null, preview = null) =>
  value("change_work($1,$2,$3,'OK',$4)", [id, action, claim, preview]);
await assert.rejects(act(task, "take"));
await act(general, "take");
await assert.rejects(act(general, "take"));
const firstTicket = (await inbox()).find((w) => w.id === general).ticket;
await act(general, "release", firstTicket);
await act(general, "take");
await assert.rejects(act(general, "finish", firstTicket));
await act(general, "finish", (await inbox()).find((w) => w.id === general).ticket);
await db.exec("set app.who='b'");
assert.equal((await inbox()).length, 1);
await assert.rejects(db.exec("select * from work_items"));
await assert.rejects(act(task, "cancel"));
await act(task, "take");
const [job] = await inbox();
assert.equal(job.member, false);
assert.ok(job.ticket);
assert.equal(job.scene, undefined);
assert.equal((await value("work_scene($1,$2)", [task, job.ticket])).units, "in");
await assert.rejects(act(task, "finish", job.ticket));
await assert.rejects(act(task, "finish", job.ticket, "data:image/jpeg;base64,abc"));
assert.equal((await inbox())[0].state, "working");
await db.exec("set app.who='a'");
assert.equal(await value("work_scene($1,$2)", [task, job.ticket]), null);
await db.exec("set app.who='b'");
const jpeg = "data:image/jpeg;base64,/9j/" + "A".repeat(100) + "/9k=";
await act(task, "finish", job.ticket, jpeg);
await assert.rejects(act(task, "finish", job.ticket, jpeg));
assert.equal((await db.query("select * from documents")).rows.length, 0);
await db.exec("set app.who='a'");
assert.equal(await value("(select image from documents where title='Door study')"), jpeg);
console.log("Assignments, claims, scoped drawings and atomic preview publication passed");
await db.exec("set role anon");
await assert.rejects(db.exec("select * from projects"));
assert.deepEqual((await db.query("select cabinet_view('00000000-0000-4000-8000-000000000001') as v")).rows[0].v, {
  name: "Library",
});
assert.equal((await db.query("select cabinet_view('00000000-0000-4000-8000-000000000002') as v")).rows[0].v, null);
assert.equal(
  (await db.query("select respond_quote('secret','accepted','Client') as result")).rows[0].result.status,
  "accepted",
);
assert.equal((await db.query("select respond_quote('secret','declined','') as result")).rows[0].result.status, "accepted");
console.log("SQL migrations, role isolation, atomic rollback and quote response passed");
const token = "00000000-0000-4000-8000-000000000001";
const messages = () => value("view_thread($1)", [token]);
const reply = (team) => value("reply_view($1,'Visitor','Hello',$2)", [token, team]);
await assert.rejects(inbox());
await assert.rejects(reply(false));
await db.exec(
  `set role authenticated;set app.who='a';update projects set presentation='{"feedback":true}' where id=1;set app.who='';set role anon`,
);
await assert.rejects(reply(true));
await reply(false);
await db.exec("set role authenticated;set app.who='b'");
await assert.rejects(reply(true));
assert.deepEqual(await value("awaiting_reply()"), []);
await db.exec("set app.who='a'");
assert.equal((await value("awaiting_reply()"))[0].body, "Hello");
assert.equal((await value("awaiting_reply()"))[0].token, token);
assert.equal(await value("publish_view(1,null,gen_random_uuid(),'{}')"), false);
await reply(true);
assert.deepEqual(await value("awaiting_reply()"), []);
assert.deepEqual(
  (await messages()).map((m) => m.team),
  [false, true],
);
const successor = "00000000-0000-4000-8000-000000000003";
assert.equal(await value("publish_view(1,$1,$2,$3)", [token, successor, JSON.stringify({ feedback: true })]), true);
assert.equal(await value("publish_view(1,$1,null,null)", [token]), false);
assert.equal(await value("publish_view(1,$1,gen_random_uuid(),'{}')", [token]), false);
assert.deepEqual(await value("view_thread($1)", [successor]), []);
await db.exec("set app.who='b'");
assert.equal(await value("publish_view(1,$1,null,null)", [successor]), false);
await db.exec("set role anon");
await assert.rejects(value("publish_view(1,$1,null,null)", [successor]));
assert.equal(await messages(), null);
await assert.rejects(reply(false));
console.log("View-only links, guest and team attribution and revocation passed");
await db.exec("set role authenticated;set app.who='a'");
const unfinished = await value("request_work(1,'install','Measure doorway','',null,'b',null)");
await db.exec("set app.who='b'");
await act(unfinished, "take");
await db.exec(`reset role; delete from auth."user" where id='b';set role authenticated;set app.who='a'`);
const history = await inbox();
assert.equal(history.find((t) => t.id === task).state, "done");
assert.equal(history.find((t) => t.id === task).result, "OK");
assert.equal(history.find((t) => t.id === unfinished).state, "queued");
await act(unfinished, "take");
assert.equal(await value("publish_view(1,$1,null,null)", [successor]), true);
console.log("Stale publications rejected, task history retained and abandoned claims released");
await db.close();
