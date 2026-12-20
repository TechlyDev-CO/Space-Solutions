import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { register } from "node:module";
import { shopSaves } from "../apps/web/src/shop-saves.ts";
import { emptyBook, emptyDetails } from "../apps/web/src/book.ts";
register("./ts-shop-loader.mjs", import.meta.url);
const { callCommand, emptySession } = await import("../packages/shop/src/commands.ts");
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`create role authenticated; create role anon; create schema auth; create table auth."user"(id text primary key,name text,email text,"emailVerified" boolean);
create function auth.uid() returns text language sql as $$select nullif(current_setting('app.who',true),'')$$;
grant usage on schema auth to authenticated;
insert into auth."user"(id) values ('a'),('b');
insert into auth."user" values ('c','Admin','admin@example.test',true);`);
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
  if (role === "anon") await assert.rejects(db.query("select read_cut_guide($1)", [guideId]));
  await db.exec("reset role");
}
await db.exec("set role authenticated; set app.who='a'");
// The web app creates a new account's first shop with insert ... returning.
assert.equal((await db.query("insert into businesses(name) values('A') returning id,name")).rows[0].name, "A");
await db.exec(`
insert into clients(business_id,name) values(1,'X');
insert into projects(business_id,client_id,name) values(1,1,'Run');
reset role; update cut_guides set project_id=1; set role authenticated;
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
await db.exec(
  "set app.who='a'; insert into memberships(business_id,user_id,role) values(1,'b','member'); set app.who='b'",
);
assert.equal((await db.query("select * from documents")).rows.length, 0);
const resource = async (sql, args = []) => (await db.query("select " + sql + " as result", args)).rows[0].result;
assert.equal(await resource("read_cut_guide($1)", [guideId]), null);
await assert.rejects(resource("set_project_access(1,0,'company','[]')"));
await assert.rejects(db.exec("update projects set visibility='company'"));
await db.exec("set app.who='a'");
assert.equal(await resource("read_cut_guide($1)", [guideId]), "encrypted");
await resource("set_project_access(1,0,'selected',$1)", [JSON.stringify([{ id: "b", share: false }])]);
await assert.rejects(resource("set_project_access(1,0,'company','[]')"));
await db.exec("set app.who='b'");
assert.equal(await resource("read_cut_guide($1)", [guideId]), "encrypted");
assert.equal(await resource("project_access(1,'share')"), false);
await assert.rejects(resource("share_resource(1,'design','Test','{}',1,'',false,false)"));
await db.exec("set app.who='a'");
await resource("set_project_access(1,1,'company',$1)", [JSON.stringify([{ id: "b", share: true }])]);
await db.exec("set app.who='b'");
assert.equal(await resource("project_access(1,'share')"), true);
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
await value("invite_shop_member(1,'admin@example.test','admin')");
await db.exec("set app.who='c'");
assert.equal(await value("project_access(1,'manage')"), true);
await assert.rejects(value("set_project_access(1,2,'private','[]')"));
await db.exec("set app.who='a'");
await value("set_project_access(1,2,'private','[]')");
await db.exec("set app.who='c'");
assert.equal(await value("project_access(1)"), false);
assert.deepEqual(await inbox(), []);
await db.exec("set app.who='a'");
const publish = (kind, data, pass = "", comments = false) =>
  value("share_resource(1,$1,'Preview',$2,7,$3,false,$4)", [kind, JSON.stringify(data), pass, comments]);
const guest = (token, pass = "", op = "open", team = false) =>
  value("open_resource($1,$2,$3,'Guest','Hello',$4)", [token, pass, op, team]);
const pass = "example passphrase";
const token = await publish("cut", { sheets: [{}], pdf: "private", excel: "private" }, pass, true);
const quote = await publish("quote", { quote: { totalCents: 15000 } }, pass);
const design = await publish("design", { name: "Library" });
await db.exec("set app.who='';set role anon");
await assert.rejects(db.exec("select * from projects"));
await assert.rejects(db.exec("select * from resource_links"));
await assert.rejects(value("customer_quote($1)", [quote]));
await assert.rejects(value("view_thread($1)", [token]));
await assert.rejects(value("change_link(1,$1,false)", [token]));
assert.equal((await guest(design)).snapshot.name, "Library");
assert.equal((await guest(token)).locked, true);
assert.equal((await guest(token, "wrong", "thread")).locked, true);
assert.equal(await guest(token, "", "comment", true), null);
assert.deepEqual((await guest(token, pass)).snapshot, { sheets: [{}] });
assert.equal((await guest(token, pass, "comment")).length, 1);
assert.equal((await guest(quote, "", "accepted")).locked, true);
assert.equal((await guest(quote, pass, "accepted")).status, "accepted");
assert.equal((await guest(quote, pass, "declined")).status, "accepted");
await db.exec("set role authenticated;set app.who='b'");
assert.deepEqual(await value("awaiting_reply()"), []);
assert.equal(await guest(token, "", "thread", true), null);
await assert.rejects(value("change_link(1,$1,true)", [token]));
await db.exec("set app.who='a'");
assert.equal((await value("awaiting_reply()"))[0].token, token);
assert.equal((await guest(token, "", "comment", true))[1].team, true);
assert.deepEqual(await value("awaiting_reply()"), []);
const successor = await value("change_link(1,$1,true)", [token]);
assert.equal(await guest(token, pass), null);
assert.deepEqual(await guest(successor, pass, "thread"), []);
await assert.rejects(value("change_link(1,$1,false)", [token]));
await value("change_link(1,$1,false)", [successor]);
assert.equal(await guest(successor, pass), null);
assert.equal(await guest(successor, pass, "comment"), null);
await db.exec("reset role; update resource_links set expires_at=now()-interval '1 second';set role authenticated");
assert.equal(await guest(quote, pass, "accepted"), null);
assert.equal(await guest(design), null);
const summary = await value("access_summary(1)");
assert.equal(summary.links.length, 0);
assert.ok(summary.history.some((e) => e.event === "Revoked"));
console.log(
  "Private projects, selected people, encrypted guides, expiring links, guest actions and revocation passed",
);
const fileLink = await publish("image", { images: [] });
await assert.rejects(value("make_private(1,0)"));
assert.equal((await guest(fileLink)).kind, "image");
await value("make_private(1,3)");
assert.equal(await guest(fileLink), null);
const unfinished = await value("request_work(1,'install','Measure doorway','',null,'b',null)");
await db.exec("set app.who='b'");
await act(unfinished, "take");
await db.exec(`reset role; delete from auth."user" where id='b';set role authenticated;set app.who='a'`);
const history = await inbox();
assert.equal(history.find((t) => t.id === task).state, "done");
assert.equal(history.find((t) => t.id === task).result, "OK");
assert.equal(history.find((t) => t.id === unfinished).state, "queued");
await act(unfinished, "take");

console.log("Stale publications rejected, task history retained and abandoned claims released");
await db.close();
