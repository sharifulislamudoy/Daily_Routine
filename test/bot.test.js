import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker, { tick } from "../worker.js";
import { parseRange } from "../lib.js";
import { parseMoney, tk } from "../money.js";

let jobApi = { today: 0, week: 2, goal: 7, total: 9, followups: [] };
const KEY = "test_key_12345", realNow = Date.now;
const origLog = console.log; console.log = (...a) => { if (/^\w*Error/.test(String(a[0]))) process.exitCode = 1, origLog("SWALLOWED", ...a); else origLog(...a); };
function mk() {
  const db = new DatabaseSync(":memory:");
  let used = 0; const count = () => { if (++used > 50) throw new Error("50-query free plan limit"); };
  const prepare = (sql) => { let args = [];
    const o = { bind: (...a) => ((args = a), o),
      all: async () => (count(), { results: db.prepare(sql).all(...args) }),
      run: async () => (count(), { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }) };
    return o; };
  const env = { BOT_TOKEN: "T", SETUP_KEY: KEY, DB: { prepare, batch: async (l) => { used -= l.length - 1; for (const s of l) await s.run(); } } };
  const sent = []; let fail = 0, hook;
  globalThis.fetch = async (u, o) => {
    if (String(u).startsWith("https://jobs.dev")) { assert.equal(o.headers.authorization, "Bearer jk"); return Response.json(jobApi); }
    const method = u.split("/").pop(), b = o.body instanceof FormData ? { doc: await o.body.get("document").text(), name: o.body.get("document").name } : JSON.parse(o.body);
    if (method === "sendMessage" && fail > 0) { fail--; return Response.json({ ok: false, description: "boom" }); }
    if (method === "setWebhook") hook = b;
    if (b.text && method !== "answerCallbackQuery") {
      assert.ok(b.text.length <= 4096);
      for (const r of b.reply_markup?.inline_keyboard || []) for (const x of r) assert.ok(Buffer.byteLength(x.callback_data || "") <= 64);
    }
    sent.push({ method, ...b });
    return Response.json({ ok: true, result: { username: "mybot" } });
  };
  const at = (date, time) => { const ms = Date.parse(`${date}T${time}:00+06:00`); Date.now = () => ms; };
  const post = (u, sec) => (used = 0, worker.fetch(new Request("https://x.dev/hook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": sec ?? hook.secret_token }, body: JSON.stringify(u) }), env));
  const take = () => sent.splice(0);
  return { env, db, at, take, post, failNext: (n) => (fail = n),
    text: async (t, chat = 7) => { await post({ message: { text: t, chat: { id: chat, type: "private" } } }); return take(); },
    tap: async (d, chat = 7) => { await post({ callback_query: { id: "1", data: d, message: { message_id: 5, chat: { id: chat } } } }); return take(); },
    setup: (k = KEY) => (used = 0, worker.fetch(new Request("https://x.dev/setup?key=" + k), env)),
    async day(date, from = "00:00", to = "23:59") { const out = [];
      const m = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
      for (let i = m(from); i <= m(to); i++) { const h = `${String(i / 60 | 0).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
        at(date, h); used = 0; await tick(env); for (const x of take()) out.push([h, x.text, x]); } return out; } };
}
// রুটিনের টেস্টে টাকা/জবের মেসেজ বন্ধ থাকে
async function ready(date = "2026-12-26", extra) { const b = await base0(date); if (!extra) { await b.tap("sw|money"); await b.tap("sw|job"); } return b; }
async function base0(date) { const b = mk(); b.at(date, "00:00"); assert.equal((await b.setup()).status, 200); b.take(); await b.text("/start " + KEY); return b; }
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
  assert.equal(m[0][0].callback_data, `mk|${d}|${i}|2026-12-27|795`);
  assert.match((await b.tap(m[0][0].callback_data))[0].text, /মেকআপ ঠিক হলো/);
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
  for (const t of ["📅 আজ", "📆 কাল", "🗓 সপ্তাহ", "✏️ রুটিন বদল", "➕ নতুন কাজ", "📊 রিপোর্ট", "🧾 মাসের হিসাব", "🔁 মেকআপ", "⚙️ সেটিংস", "hi"]) assert.equal((await b.text(t)).length, 1, t);
});
const datas = (m) => m.reply_markup.inline_keyboard.flat().map((x) => x.callback_data);
const btns = (m) => m.reply_markup.inline_keyboard.flat().map((x) => x.text);
test("suggestions come from real gaps; every one is clash-free", async () => {
  for (const [name, dow, d] of [["ফামিদ", 6, "2026-12-26"], ["জুনায়েদ", 0, "2026-12-27"], ["মুন", 1, "2026-12-28"], ["সাদাফ", 4, "2026-12-31"], ["ইয়াম্মি", 3, "2026-12-30"]]) {
    const b = await ready(d); b.at(d, "09:00");
    const m = (await b.tap(`st|${d}|${id(b, name, dow)}|skip`))[0]; console.log(name, btns(m).join(" | "));
    const mk = datas(m).filter((x) => x.startsWith("mk")); assert.ok(mk.length >= 3);
    for (const x of mk) { const b2 = await ready(d); b2.at(d, "09:00"); await b2.tap(`st|${d}|${id(b2, name, dow)}|skip`);
      assert.match((await b2.tap(x))[0].text, /মেকআপ ঠিক হলো/);
      const day = b2.db.prepare(`SELECT * FROM tasks WHERE (dow=? OR date=?) AND kind NOT IN ('rest','adda')`).all(new Date(x.split("|")[3]).getUTCDay(), x.split("|")[3]);
      const k = day.find((t) => t.date); for (const t of day) if (t !== k) assert.ok(t.end <= k.start || t.start >= k.end, x); }
  }
});
test("a freed slot of another student is offered", async () => {
  const d = "2026-12-26", b = await ready(d); b.at(d, "09:00");
  await b.tap(`st|2026-12-28|${id(b, "সাদাফ", 1)}|skip`);
  const m = (await b.tap(`st|${d}|${id(b, "সোহানা", 6)}|skip`))[0];
  assert.ok(datas(m).some((x) => x.startsWith("mk") && x.includes("2026-12-28|1215")), datas(m).join());
});
test("custom time, cancel, waive, undo restore the day", async () => {
  const d = "2026-12-26", b = await ready(d), i = id(b, "ফামিদ", 6); b.at(d, "09:00");
  const n = (q) => b.db.prepare(q).get().c;
  await b.tap(`st|${d}|${i}|skip`);
  assert.equal(datas((await b.tap(`mc|${d}|${i}`))[0]).filter((x) => x.startsWith("md")).length, 14);
  await b.tap(`md|${d}|${i}|2027-01-01`);
  assert.match((await b.text("5pm-6pm"))[0].text, /মেকআপ ঠিক হলো[\s\S]*বিকেল ৫:০০/);
  assert.equal(n("SELECT start c FROM overrides"), 1080); // আড্ডা ৬টা থেকে
  assert.match((await b.text("🔁 মেকআপ"))[0].text, /ঠিক করা আছে[\s\S]*বাকি নেই/);
  await b.tap(`st|${d}|${i}|undo`);
  assert.equal(n("SELECT count(*) c FROM tasks WHERE date IS NOT NULL"), 0);
  assert.equal(n("SELECT count(*) c FROM overrides") + n("SELECT count(*) c FROM makeups"), 0);
  await b.tap(`st|${d}|${i}|skip`); await b.tap(`mw|${d}|${i}`);
  assert.match((await b.text("🔁 মেকআপ"))[0].text, /বাকি নেই/);
});
test("monthly report counts days, makeups, gaps; past days can be fixed", async () => {
  const d = "2026-12-05", b = await ready(d), f = id(b, "ফামিদ", 6), f1 = id(b, "ফামিদ", 1);
  await b.day(d, "13:00", "13:16"); await b.tap(`st|${d}|${f}|skip`); await b.tap(`mk|${d}|${f}|2026-12-06|795`);
  const mk = b.db.prepare("SELECT id FROM tasks WHERE date='2026-12-06'").get().id;
  await b.day("2026-12-06", "13:00", "13:16"); await b.tap(`st|2026-12-06|${mk}|done`);
  await b.day("2026-12-07", "13:00", "13:16"); await b.tap(`st|2026-12-07|${f1}|done`);
  await b.day("2026-12-12", "13:00", "13:16"); b.at("2026-12-13", "09:00");
  let t = (await b.text("🧾 মাসের হিসাব"))[0].text; console.log(t);
  assert.match(t, /ফামিদ: ২ দিন<\/b>, মেকআপ ১টা সহ\n   ✅ তারিখ: ৬, ৭\n   ❌ বাদ: ৫ \(মেকআপ ৬\/১২ ✅\)\n   ❔ উত্তর দাওনি: ১২/);
  assert.match(t, /মুন: ০ দিন/);
  assert.ok(btns((await b.tap("fix|2026-12"))[0]).includes("১২❔"));
  await b.tap("pd|2026-12-12"); await b.tap(`ps|2026-12-12|${f}|done`);
  await b.tap("pl|2026-12-09"); await b.tap(`px|2026-12-09|${f}`);
  await b.tap(`ps|2026-12-02|${id(b, "মুন", 3)}|done`); // বট বসানোর আগের দিন
  t = (await b.tap("mon|2026-12"))[0].text; assert.match(t, /ফামিদ: ৪ দিন[\s\S]*৬, ৭, ৯, ১২/); assert.match(t, /মুন: ১ দিন/);
  await b.tap(`delok|a|2026-12-13|${id(b, "ফামিদ", 2)}`); // রুটিন থেকে মুছলেও হিসাব থাকে
  assert.match((await b.tap("mon|2026-12"))[0].text, /ফামিদ: ৪ দিন/);
  const o = await b.day("2026-12-31", "22:50", "23:00"); assert.equal(when(o, /কাকে কয়দিন/).length, 1);
  assert.match(o.find((x) => /মাসের|হিসাব/.test(x[1]))[1], /হিসাব/);
});
test("day off marks classes missed; cancelling restores them", async () => {
  const b = await ready(), c = () => b.db.prepare("SELECT count(*) c FROM state WHERE status='skip'").get().c;
  await b.tap("off|2026-12-27"); assert.equal(c(), 3);
  assert.match((await b.text("🔁 মেকআপ"))[0].text, /এখনো বাকি/);
  await b.tap("off|2026-12-27"); assert.equal(c(), 0);
});
test("upgrades a live database from the previous version", async () => {
  const b = await ready(); b.db.exec("DROP TABLE makeups; DELETE FROM settings WHERE k='schema'");
  await b.day("2026-12-26", "22:55", "22:55");
  assert.equal(b.db.prepare("SELECT count(*) c FROM makeups").get().c, 0);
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
const cash = (b) => b.db.prepare("SELECT SUM(CASE WHEN type IN ('expense','lend','payback') THEN -amount ELSE amount END)/100.0 c FROM money").get().c;
test("parseMoney", () => {
  const p = (t) => { const r = parseMoney(t); return r && [r.amount / 100, r.note, r.type]; };
  assert.deepEqual(p("চা ২০"), [20, "চা", undefined]);
  assert.deepEqual(p("৫০০ টাকা বাজার"), [500, "বাজার", undefined]);
  assert.deepEqual(p("২ কেজি চাল ১৫০"), [150, "২ কেজি চাল".replace("২", "2"), undefined]);
  assert.deepEqual(p("150 চাল ২ কেজি"), [150, "চাল 2 কেজি", undefined]);
  assert.deepEqual(p("+5,000 টিউশন"), [5000, "টিউশন", "income"]);
  assert.deepEqual(p("আয় ৫ হাজার ফামিদ"), [5000, "ফামিদ", "income"]);
  assert.deepEqual(p("আয়না ৩০০"), [300, "আয়না".normalize("NFC"), undefined]);
  assert.deepEqual(p("rent 1.5k"), [1500, "rent", undefined]);
  assert.deepEqual(p("বাস 12.50"), [12.5, "বাস", undefined]);
  assert.equal(p("01712345678 কল"), null); assert.equal(p("হ্যালো"), null);
  assert.equal(tk(12345650), "৳১,২৩,৪৫৬.৫০"); assert.equal(tk(-50000), "−৳৫০০"); assert.equal(tk(0), "৳০");
});
test("kakeibo: opening, quick entries, loans, carry-over", async () => {
  const d = "2026-12-26", b = await ready(d, true); b.at(d, "09:00");
  assert.match((await b.text("💰 কাকিবো"))[0].text, /কত টাকা আছে/);
  assert.match((await b.text("5000"))[0].text, /চালু[\s\S]*শুরুর টাকা: <b>৳৫,০০০/);
  let m = (await b.text("চা ২০"))[0]; assert.match(m.text, /লিখে রাখলাম[\s\S]*এখন হাতে: <b>৳৪,৯৮০/);
  await b.tap(datas(m)[0]); assert.equal(b.db.prepare("SELECT cat FROM money WHERE note='চা'").get().cat, "need");
  await b.text("➕ আয়"); await b.text("টিউশন ৩০০০"); assert.equal(cash(b), 7980);
  await b.text("বাজার ৫০০\n+২০০ বোনাস\nকিছু না"); assert.equal(cash(b), 7680);
  await b.tap(`$add|lend|${d}`); assert.match((await b.text("৫০০"))[0].text, /নাম আর টাকা/); await b.text("রাকিব ৫০০");
  await b.tap(`$add|borrow|${d}`); await b.text("সুমন ১০০০"); assert.equal(cash(b), 8180);
  m = (await b.text("🤝 ধার"))[0]; assert.match(m.text, /আমি পাব:<\/b> ৳৫০০[\s\S]*দিতে হবে:<\/b> ৳১,০০০/);
  await b.tap(datas(m).find((x) => x.startsWith("$ret|lendback"))); assert.match((await b.text("২০০"))[0].text, /বাকি থাকল: ৳৩০০/);
  assert.equal(cash(b), 8380);
  b.at("2026-12-27", "09:00"); assert.match((await b.text("📒 আজকের টাকা"))[0].text, /শুরুর টাকা: <b>৳৮,৩৮০/);
});
test("kakeibo: edit, delete, move, reconcile", async () => {
  const d = "2026-12-26", b = await ready(d, true); b.at(d, "09:00"); await b.text("💰 কাকিবো"); await b.text("1000"); await b.text("ভুল 100");
  const i = b.db.prepare("SELECT id FROM money WHERE note='ভুল'").get().id;
  await b.tap(`$set|amount|${i}`); await b.text("৩০০"); assert.equal(cash(b), 700);
  await b.tap(`$set|note|${i}`); await b.text("ঠিক নাম"); await b.tap(`$type|${i}|income`); assert.equal(cash(b), 1300);
  await b.tap(`$move|${i}|-1`); assert.equal(b.db.prepare("SELECT date FROM money WHERE id=?").get(i).date, "2026-12-25");
  await b.tap(`$move|${i}|1`); await b.tap(`$move|${i}|1`); assert.equal(b.db.prepare("SELECT date FROM money WHERE id=?").get(i).date, d);
  await b.tap(`$del|${i}`); assert.equal(cash(b), 1300); await b.tap(`$delok|${i}`); assert.equal(cash(b), 1000);
  await b.text("🔧 হাতের টাকা মিলাও"); assert.match((await b.text("950"))[0].text, /মিলিয়ে দিলাম \(−৳৫০\)/); assert.equal(cash(b), 950);
  await b.text("🔧 হাতের টাকা মিলাও"); assert.match((await b.text("0"))[0].text, /এখন হাতে: <b>৳০/);
  assert.equal((await b.tap(`$delok|1`)).length, 1); assert.equal(cash(b), 0);
});
test("kakeibo: 6-hourly nudges, night close, export, print", async () => {
  const d = "2026-12-26", b = await ready(d, true); b.at(d, "09:00"); await b.text("💰 কাকিবো"); await b.text("1000");
  const o = await b.day(d, "10:00", "23:59");
  assert.deepEqual(when(o, /কিছু খরচ বা আয়/), ["11:00", "17:00"]); assert.deepEqual(when(o, /রাতের হিসাব:/), ["23:00"]);
  b.at("2026-12-27", "00:20"); await b.tap(`$add|expense|${d}`); await b.text("রাতের খাবার 150"); // রাত ১২টার পরও আগের দিনেই লেখে
  assert.equal(b.db.prepare("SELECT date FROM money WHERE amount=15000").get().date, d);
  assert.match((await b.tap(`$ok|${d}`))[0].text, /কালকের শুরুর টাকা: <b>৳৮৫০/);
  await b.text('=HYPER("x") <b> 10');
  const x = await b.tap("$x|w0"); const doc = x.find((y) => y.doc); assert.match(doc.name, /2026-12-26_2026-12-27/); assert.match(doc.doc, /"HYPER\(""x""\) <b>"/);
  const link = x.find((y) => y.reply_markup).reply_markup.inline_keyboard[0][0].url;
  const get = (u) => worker.fetch(new Request(u), b.env);
  let r = await get(link); assert.equal(r.status, 200); const h = await r.text(); assert.ok(!h.includes('<b> 10') && h.includes("&lt;b&gt;")); assert.match(h, /৮৫০/);
  assert.equal((await get(link.replace("from=2026-12-26", "from=2026-01-01"))).status, 403);
  b.at("2026-12-29", "09:00"); assert.equal((await get(link)).status, 403);
  assert.match((await b.text("📈 মাসের খরচ"))[0].text, /খরচ: <b>৳১৬০/);
  assert.equal((await b.tap("$x|m1")).filter((y) => y.doc).length, 0);
});
test("job: 7am, one evening re-ask, snooze, app link", async () => {
  const d = "2026-12-26", b = await ready(d, true);
  let o = await b.day(d, "06:30", "17:00"); assert.deepEqual(when(o, /জবে অ্যাপ্লাই করো|অ্যাপ্লাই করেছ\?/), ["07:00", "16:20"]);
  const n = "2026-12-27"; await b.day(n, "06:59", "07:05"); await b.tap(`j|${n}|snooze`);
  o = await b.day(n, "07:06", "08:20"); assert.deepEqual(when(o, /অ্যাপ্লাই করেছ\?/), ["08:05"]);
  await b.tap(`j|${n}|done`); o = await b.day(n, "16:00", "17:00"); assert.equal(when(o, /অ্যাপ্লাই/).length, 0);
  Object.assign(b.env, { JOB_APP_URL: "https://jobs.dev/", JOB_API_KEY: "jk" });
  jobApi.followups = [{ company: "<Acme>", title: "Dev", due: "2026-12-28" }];
  o = await b.day("2026-12-28", "07:00", "07:01"); assert.match(o.find((x) => /অ্যাপ্লাই/.test(x[1]))[1], /২\/৭টা[\s\S]*&lt;Acme&gt;/);
  jobApi.today = 1; o = await b.day("2026-12-28", "16:00", "17:00"); assert.equal(when(o, /অ্যাপ্লাই/).length, 0); // অ্যাপে লেখা হয়েছে
});
test("menus", async () => {
  const b = await ready("2026-12-26", true); b.at("2026-12-26", "09:00");
  assert.match((await b.text("হ্যালো"))[0].text, /বুঝিনি/);
  assert.equal((await b.text("🗓 রুটিন"))[0].reply_markup.keyboard.at(-1).at(-1), "🏠 মেনু");
  for (const t of ["🏠 মেনু", "💰 কাকিবো", "💼 জব", "📤 এক্সপোর্ট", "✏️ টাকার ভুল ঠিক"]) assert.equal((await b.text(t)).length, 1, t);
  assert.match((await b.text("🏠 মেনু"))[0].text, /কোনটা নিয়ে/); assert.match((await b.text("কাল ৩টায় মিটিং"))[0].text, /বুঝিনি/); assert.match((await b.text("7:30pm-8:30pm"))[0].text, /বুঝিনি|সংখ্যাটা/);
});
test.after(() => (Date.now = realNow));
