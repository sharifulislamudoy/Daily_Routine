import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker, { tick } from "../worker.js";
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
async function ready(date) { const b = mk(); b.at(date, "00:00"); assert.equal((await b.setup()).status, 200); b.take(); await b.text("/start " + KEY); return b; }
const when = (o, re) => o.filter((x) => re.test(x[1])).map((x) => x[0]);

const datas = (m) => m.reply_markup.inline_keyboard.flat().map((x) => x.callback_data);
const btns = (m) => m.reply_markup.inline_keyboard.flat().map((x) => x.text);
const D = "2026-12-30";
test("access control", async () => {
  const b = mk(); b.at(D, "09:00");
  assert.equal((await b.setup("bad")).status, 403); await b.setup(); b.take();
  assert.equal((await b.post({}, "wrong")).status, 403);
  assert.equal((await b.text("/start nope")).length, 0); await b.text("/start " + KEY);
  assert.equal((await b.text("চা ২০", 99)).length, 0);
  const n = (await b.tap("sw|job", 99)); assert.equal(n.length, 1); assert.equal(n[0].method, "answerCallbackQuery");
  await b.tap("sw|chat"); assert.equal(b.db.prepare("SELECT v FROM settings WHERE k='chat'").get().v, "7");
});
test("a whole day sends at most two messages, both can be turned off", async () => {
  const b = await ready(D); b.at(D, "06:00"); await b.text("1000");
  assert.deepEqual((await b.day(D)).map((x) => x[0]), ["07:00", "23:00"]);
  await b.tap("sw|job"); await b.tap("sw|money");
  assert.equal((await b.day("2026-12-31")).length, 0);
});
test("failed send is retried once it works", async () => {
  const b = await ready(D); b.failNext(1);
  assert.deepEqual((await b.day(D, "06:59", "07:05")).map((x) => x[0]), ["07:01"]);
});
// লাইভ বটে এখন যে টেবিলগুলো আছে, সেগুলোর উপর আপগ্রেড
function legacy() {
  const b = mk();
  b.db.exec(`CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT); INSERT INTO settings VALUES ('chat','7'),('schema','3'),('seeded','1'),('lead','30'),('money_660','2026-12-29');
    CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, kind TEXT, dow INTEGER, date TEXT, start INTEGER, "end" INTEGER, travel INTEGER DEFAULT 0, note TEXT DEFAULT '', stop INTEGER DEFAULT 0);
    CREATE TABLE state (date TEXT, task_id INTEGER, name TEXT, kind TEXT, status TEXT, pre INTEGER DEFAULT 0, started INTEGER DEFAULT 0, stopped INTEGER DEFAULT 0, nags INTEGER DEFAULT 0, next_at INTEGER, PRIMARY KEY (date, task_id));
    CREATE TABLE money (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, type TEXT, amount INTEGER, note TEXT DEFAULT '', cat TEXT DEFAULT '');
    INSERT INTO tasks (name,kind,dow,date) VALUES ('ক','tuition',6,NULL),('দোকান','shop',6,NULL),('খ','tuition',0,NULL),('ক','tuition',1,NULL),('ক (মেকআপ)','tuition',NULL,'2026-12-27');
    INSERT INTO state (date,task_id,name,kind,status) VALUES ('2026-12-26',1,'ক','tuition','done'),('2026-12-27',5,'ক (মেকআপ)','tuition','done'),('2026-12-27',3,'খ','tuition','skip'),('2026-12-26',2,'দোকান','shop','done'),('2026-12-28',9,'পুরনো','tuition','done');
    INSERT INTO money (date,type,amount) VALUES ('2026-12-29','open',500000);`);
  b.env.SETUP_KEY = KEY; return b;
}
test("upgrade keeps money and lesson history, announces once in daytime", async () => {
  const b = legacy(), o = await b.day(D);
  assert.deepEqual(when(o, /বট বদলে গেছে/), ["08:00"]); assert.equal(o.find((x) => x[0] === "08:00")[2].reply_markup.keyboard[0][0], "➖ খরচ");
  assert.equal(o.length, 3); assert.match(o.at(-1)[1], /৳৫,০০০/);
  assert.equal(when(await b.day("2026-12-31"), /বদলে গেছে/).length, 0);
  assert.deepEqual(b.db.prepare("SELECT name, active FROM students ORDER BY id").all().map((x) => [x.name, x.active]), [["ক", 1], ["খ", 1], ["পুরনো", 0]]);
  await b.setup(); b.take();
  const m = (await b.tap("#m|2026-12"))[0].text; assert.match(m, /ক: ২ দিন<\/b>\n   তারিখ: ২৬, ২৭[\s\S]*খ: ০ দিন[\s\S]*পুরনো: ১ দিন/);
  assert.equal(b.db.prepare("SELECT count(*) c FROM state").get().c, 5); // পুরনো ডাটা অক্ষত
  assert.match((await b.tap("st|2026-12-26|1|done")).at(-1).text, /পুরনো রুটিনের/);
  assert.ok((await b.text("🗓 রুটিন"))[0].reply_markup.keyboard);
});
test("tuition: add, tick, untick, past day, remove", async () => {
  const b = await ready(D); b.at(D, "20:00"); await b.text("1000");
  assert.match((await b.text("📚 টিউশন"))[0].text, /স্টুডেন্ট নেই/);
  for (const n of ["রনি", "<মিম>"]) { await b.tap("#new"); await b.text(n); }
  let m = (await b.text("📚 টিউশন"))[0]; assert.deepEqual(btns(m).slice(0, 2), ["⬜ রনি", "⬜ <মিম>"]);
  assert.equal(btns((await b.tap(datas(m)[0]))[0])[0], "✅ রনি"); assert.equal(btns((await b.tap(datas(m)[0]))[0])[0], "⬜ রনি"); await b.tap(datas(m)[0]);
  await b.tap("#t|2026-12-03|1"); await b.tap("#x|1");
  m = (await b.tap("#m|2026-12"))[0].text; assert.match(m, /রনি: ২ দিন<\/b>\n   তারিখ: ৩, ৩০[\s\S]*&lt;মিম&gt;: ০ দিন/);
  assert.ok(!(await b.tap("#m|2026-11"))[0].text.includes("রনি"));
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
  const d = "2026-12-26", b = await ready(d); b.at(d, "09:00");
  assert.match((await b.text("📒 আজকের টাকা"))[0].text, /কত টাকা আছে/);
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
  const d = "2026-12-26", b = await ready(d); b.at(d, "09:00"); await b.text("1000"); await b.text("ভুল 100");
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
test("kakeibo: night close, export, print", async () => {
  const d = "2026-12-26", b = await ready(d); b.at(d, "09:00"); await b.text("1000");
  const o = await b.day(d, "10:00", "23:59");
  assert.deepEqual(when(o, /রাতের হিসাব:/), ["23:00"]);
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
test("job: once at 7am, app summary, silent if already applied", async () => {
  const d = "2026-12-26", b = await ready(d);
  let o = await b.day(d, "00:00", "22:00"); assert.deepEqual(when(o, /জবে অ্যাপ্লাই করো/), ["07:00"]); assert.equal(o.length, 1);
  assert.match((await b.tap(`j|${d}|done`))[0].text, /দারুণ/); assert.match((await b.tap(`j|${d}|undo`))[0].text, /এখনো/);
  Object.assign(b.env, { JOB_APP_URL: "https://jobs.dev/", JOB_API_KEY: "jk" });
  jobApi.followups = [{ company: "<Acme>", title: "Dev", due: "2026-12-28" }];
  o = await b.day("2026-12-28", "07:00", "07:01"); assert.match(o[0][1], /২\/৭টা[\s\S]*&lt;Acme&gt;/);
  jobApi.today = 1; assert.equal((await b.day("2026-12-29", "00:00", "12:00")).length, 0);
});
test("every keyboard button answers; unknown text shows help", async () => {
  const b = await ready("2026-12-26"); b.at("2026-12-26", "09:00"); await b.text("1000");
  const kb = (await b.text("/menu"))[0].reply_markup.keyboard.flat(); assert.equal(kb.length, 11);
  for (const t of kb) { const r = await b.text(t); assert.equal(r.length, 1, t); assert.ok(!r[0].reply_markup?.keyboard, t); await b.text("/menu"); }
  for (const t of ["হ্যালো", "কাল ৩টায় মিটিং", "7:30pm-8:30pm", "📅 আজ"]) assert.ok((await b.text(t))[0].reply_markup.keyboard, t);
});
test.after(() => (Date.now = realNow));
