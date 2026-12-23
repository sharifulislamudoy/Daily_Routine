import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker, { tick, parseRange } from "../worker.js";

const KEY = "test_key_12345", realNow = Date.now;
function mk() {
  const db = new DatabaseSync(":memory:");
  const prepare = (sql) => { let args = [];
    const o = { bind: (...a) => ((args = a), o),
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }) };
    return o; };
  const env = { BOT_TOKEN: "T", SETUP_KEY: KEY, DB: { prepare, batch: async (l) => { for (const s of l) await s.run(); } } };
  const sent = []; let fail = 0, hook;
  globalThis.fetch = async (u, o) => {
    const method = u.split("/").pop(), b = JSON.parse(o.body);
    if (method === "sendMessage" && fail > 0) { fail--; return Response.json({ ok: false, description: "boom" }); }
    if (method === "setWebhook") hook = b;
    if (b.text && method !== "answerCallbackQuery") {
      assert.ok(b.text.length <= 4096);
      for (const r of b.reply_markup?.inline_keyboard || []) for (const x of r) assert.ok(Buffer.byteLength(x.callback_data) <= 64);
    }
    sent.push({ method, ...b });
    return Response.json({ ok: true, result: { username: "mybot" } });
  };
  const at = (date, time) => { const ms = Date.parse(`${date}T${time}:00+06:00`); Date.now = () => ms; };
  const post = (u, sec) => worker.fetch(new Request("https://x.dev/hook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": sec ?? hook.secret_token }, body: JSON.stringify(u) }), env);
  const take = () => sent.splice(0);
  return { env, db, at, take, post, failNext: (n) => (fail = n),
    text: async (t, chat = 7) => { await post({ message: { text: t, chat: { id: chat, type: "private" } } }); return take(); },
    tap: async (d, chat = 7) => { await post({ callback_query: { id: "1", data: d, message: { message_id: 5, chat: { id: chat } } } }); return take(); },
    setup: (k = KEY) => worker.fetch(new Request("https://x.dev/setup?key=" + k), env),
    async day(date, from = "00:00", to = "23:59") { const out = [];
      const m = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
      for (let i = m(from); i <= m(to); i++) { const h = `${String(i / 60 | 0).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
        at(date, h); await tick(env); for (const x of take()) out.push([h, x.text, x]); } return out; } };
}
async function ready(date = "2026-12-26") { const b = mk(); b.at(date, "00:00"); assert.equal((await b.setup()).status, 200); b.take(); await b.text("/start " + KEY); return b; }
const id = (b, name, dow) => b.db.prepare("SELECT id FROM tasks WHERE name=? AND dow=?").get(name, dow).id;
const when = (o, re) => o.filter((x) => re.test(x[1])).map((x) => x[0]);

test("PDF: 23 classes, per-day totals", async () => {
  const b = await ready();
  const n = b.db.prepare("SELECT dow, count(*) c FROM tasks WHERE kind='tuition' GROUP BY dow ORDER BY dow").all().map((r) => r.c);
  assert.deepEqual(n, [3, 4, 4, 3, 4, 1, 4]);
  await b.setup(); // আবার সেটআপে ডাবল হয় না
  assert.equal(b.db.prepare("SELECT count(*) c FROM tasks WHERE kind='tuition'").get().c, 23);
  const rows = b.db.prepare('SELECT * FROM tasks ORDER BY dow,start').all();
  for (const x of rows) for (const y of rows) if (x.id < y.id && x.dow === y.dow) assert.ok(x.end <= y.start || y.end <= x.start, x.name + y.name);
});
test("access control", async () => {
  const b = mk(); b.at("2026-12-26", "00:00");
  assert.equal((await b.setup("bad")).status, 403);
  await b.setup(); b.take();
  assert.equal((await b.post({}, "wrong")).status, 403);
  assert.equal((await b.text("/start nope")).length, 0);
  await b.text("/start " + KEY);
  assert.equal((await b.text("📅 আজ", 99)).length, 0);
  assert.equal((await b.tap("off|2026-12-26", 99))[0].method, "answerCallbackQuery");
  assert.equal(b.db.prepare("SELECT count(*) c FROM settings WHERE k LIKE 'off:%'").get().c, 0);
});
test("Saturday timeline, no answers", async () => {
  const b = await ready(); const o = await b.day("2026-12-26");
  console.log(o.map((x) => x[0] + " " + x[1].split("\n").filter(Boolean).slice(0, 2).join(" | ")).join("\n"));
  assert.deepEqual(when(o, /শুভ সকাল/), ["07:00"]);
  assert.deepEqual(when(o, /সোহানা/).slice(1), ["18:45", "19:00", "19:15", "19:25", "19:35", "19:45", "22:55"]);
  assert.deepEqual(when(o, /থামো/), ["19:00"]);
  assert.deepEqual(when(o, /আজকের হিসাব/), ["22:55"]);
});
test("done stops nagging; snooze re-asks", async () => {
  const b = await ready(), i = id(b, "সোহানা", 6), d = "2026-12-26";
  await b.day(d, "18:40", "19:16"); 
  await b.tap(`st|${d}|${i}|snooze`);
  let o = await b.day(d, "19:17", "19:27"); assert.deepEqual(when(o, /আবার/), ["19:26"]);
  await b.tap(`st|${d}|${i}|done`);
  o = await b.day(d, "19:28", "19:54"); assert.equal(o.length, 0);
});
test("failed send is retried, missed minutes are caught up", async () => {
  const b = await ready(); b.failNext(1);
  let o = await b.day("2026-12-26", "12:45", "12:48"); assert.deepEqual(when(o, /ফামিদ/), ["12:46"]);
  o = await b.day("2026-12-26", "13:20", "13:20"); assert.match(o[0][1], /এখন সময়/);
});
test("skip tuition → makeup trims rest", async () => {
  const b = await ready(), d = "2026-12-26", i = id(b, "ফামিদ", 6); b.at(d, "12:50");
  const m = (await b.tap(`st|${d}|${i}|skip`))[0].reply_markup.inline_keyboard;
  assert.equal(m[0][0].callback_data, `mk|${d}|${i}|2026-12-27`);
  assert.match((await b.tap(m[0][0].callback_data))[0].text, /মেকআপ যোগ/);
  assert.match((await b.tap(m[0][0].callback_data))[0].text, /আগেই/);
  const o = await b.day("2026-12-27", "12:40", "14:20");
  assert.deepEqual(when(o, /ফামিদ \(মেকআপ\)/).slice(0, 2), ["12:45", "13:15"]);
  assert.deepEqual(when(o, /বিশ্রাম/), ["14:15"]);
});
test("time edits: one date, weekly, all days; clash warning", async () => {
  const b = await ready(), d = "2026-12-26", i = id(b, "সোহানা", 6);
  await b.day(d, "18:40", "18:50");
  await b.tap(`tm|o|${d}|${i}`);
  assert.match((await b.text("৭:৩০-৮:৩০"))[0].text, /সন্ধ্যা ৭:৩০ – রাত ৮:৩০[\s\S]*⚠️/);
  assert.deepEqual(when(await b.day(d, "18:51", "19:30"), /সোহানা/), ["19:00", "19:00", "19:30"]); // থামো + ৩০ মিনিট আগে + শুরু
  assert.deepEqual(when(await b.day("2027-01-02", "18:40", "18:50"), /সোহানা/), ["18:45"]);
  await b.tap(`tm|a|2027-01-02|${i}`); await b.text("6:50pm-7:50pm");
  assert.equal(b.db.prepare("SELECT count(*) c FROM tasks WHERE name='সোহানা' AND start=1130").get().c, 4);
});
test("add, day off, delete, reports, settings", async () => {
  const b = await ready(), d = "2026-12-26";
  await b.tap(`ak|${d}|adda`);
  assert.match((await b.text("10:50pm-11:30pm"))[0].text, /নামটাও/);
  assert.match((await b.text("<আড্ডা> 10:50pm-11:30pm"))[0].text, /&lt;আড্ডা&gt;/);
  assert.deepEqual(when(await b.day(d, "22:40", "22:52"), /এখন সময়.*[\s\S]*আড্ডা/), ["22:50"]);
  await b.tap(`off|2026-12-27`);
  const o = await b.day("2026-12-27"); assert.equal(o.length, 2);
  await b.tap(`delok|a|2026-12-28|${id(b, "মুন", 1)}`);
  assert.equal(b.db.prepare("SELECT count(*) c FROM tasks WHERE name='মুন'").get().c, 0);
  assert.match((await b.text("/morning 6:30am"))[0].text, /৬:৩০/);
  await b.tap("lead|15");
  for (let k = 0; k < 5; k++) await b.day(`2026-12-${28 + k > 31 ? "31" : 28 + k}`);
  const f = await b.day("2027-01-01"); const rep = f.find((x) => /রিপোর্ট/.test(x[1])); assert.match(rep[1], /সাজেশন/); console.log(rep[1]);
  for (const t of ["📅 আজ", "📆 কাল", "🗓 সপ্তাহ", "✏️ রুটিন বদল", "➕ নতুন কাজ", "📊 রিপোর্ট", "⚙️ সেটিংস", "hi"]) assert.equal((await b.text(t)).length, 1, t);
});
test("parseRange", () => {
  const p = (t, n) => { const r = parseRange(t, n); return r.error ? "err" : [r.start, r.end, r.name]; };
  assert.deepEqual(p("আড্ডা সন্ধ্যা ৭টা - রাত ৯:৩০"), [1140, 1290, "আড্ডা"]);
  assert.deepEqual(p("পড়া সকাল ৬:৩০ থেকে ৮টা"), [390, 480, "পড়া"]);
  assert.deepEqual(p("X 7-8pm"), [1140, 1200, "X"]);
  assert.deepEqual(p("11-1pm"), [660, 780, ""]);
  assert.deepEqual(p("7:15-8:15", 1155), [1155, 1215, ""]);
  assert.deepEqual(p("10pm-12am"), [1320, 1440, ""]);
  assert.equal(p("X 7-8"), "err"); assert.equal(p("9pm-8pm"), "err"); assert.equal(p("hello"), "err");
});
test.after(() => (Date.now = realNow));
