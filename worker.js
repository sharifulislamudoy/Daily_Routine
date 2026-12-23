// রুটিন বট: Telegram + Cloudflare Workers + D1 (সব ফ্রি প্ল্যানে চলে)
// যা যা লাগবে:  Secret: BOT_TOKEN, SETUP_KEY | D1 binding: DB | Cron: * * * * *

// ───────────── শুরুর রুটিন (প্রথমবার সেটআপে একবারই ডাটাবেসে ঢোকে) ─────────────
// পরে বদলাতে হলে Telegram থেকেই বদলানো যায়, এখানে হাত দিতে হবে না।
const SUN = 0, MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5, SAT = 6;
const ROUTINE = [
  // নাম, ধরন, দিন, শুরু, শেষ, { travel: যাতায়াত মিনিট, note, stop: শেষে কড়া স্টপ }
  ["দোকান", "shop", [SAT, SUN, MON, TUE, WED, THU], "08:30", "13:00", { travel: 10 }],
  ["ফামিদ", "tuition", [SAT, MON, TUE, THU], "13:15", "14:15", { travel: 10 }],
  ["ইয়াম্মি", "tuition", [SAT, MON, WED], "14:30", "15:30", { travel: 10 }],
  ["জুনায়েদ", "tuition", [SUN, TUE, THU, FRI], "15:15", "16:15", { note: "অনলাইন, বাসা থেকে" }],
  ["সোহানা", "tuition", [SAT, SUN, TUE, THU], "19:15", "20:15", { travel: 10 }],
  ["সাদাফ", "tuition", [SUN, MON, TUE, WED, THU], "20:30", "21:30", { travel: 10 }],
  ["মুন", "tuition", [SAT, MON, WED], "21:40", "22:40", { travel: 10 }],

  ["প্যাকেজিং (দোকান)", "shop", [SAT, SUN, TUE, THU], "16:30", "19:00",
    { travel: 10, stop: 1, note: "৭:০০-এ কড়া স্টপ" }],
  ["দোকানে টানা", "shop", [MON, WED], "16:30", "20:00",
    { travel: 10, note: "প্যাকেজিং + দোকানের ১ ঘণ্টা" }],
  ["দোকান (রাতের ১ ঘণ্টা)", "shop", [SAT], "20:25", "21:25",
    { travel: 10, note: "বাকি প্যাকেজিং এখন শেষ করো" }],
  ["দোকান (রাতের ১ ঘণ্টা)", "shop", [SUN, TUE, THU], "21:40", "22:40",
    { travel: 10, note: "বাকি প্যাকেজিং এখন শেষ করো" }],

  ["খাওয়া + বিশ্রাম", "rest", [SUN], "13:15", "15:15", {}],
  ["খাওয়া + বিশ্রাম", "rest", [WED], "13:15", "14:15", {}],
  ["খাওয়া + বিশ্রাম", "rest", [TUE, THU], "14:30", "15:15", {}],
  ["খাওয়া + বিশ্রাম", "rest", [SAT, MON, WED], "15:30", "16:15", {}],
  ["খাওয়া + বিশ্রাম", "rest", [FRI], "13:15", "15:15", {}],

  // এই দুইটার আসল সময় PDF-এ ছিল না, আন্দাজে বসানো
  ["খেলা", "other", [FRI], "08:00", "10:00", {}],
  ["আড্ডা / ফ্রি টাইম", "adda", [FRI], "16:30", "22:00", { stop: 1 }],
];
// মেকআপ ক্লাস খোঁজার নিয়ম: সকাল ৮:৩০ থেকে রাত ১০:৪০-এর মধ্যে, সামনের ১০ দিনে
const SLOT = { from: 510, to: 1360, days: 10, show: 4 };

const KIND = {
  tuition: { icon: "📚", label: "টিউশন", track: true },
  shop: { icon: "🏪", label: "দোকান", track: true },
  study: { icon: "📖", label: "পড়া / স্কিল", track: true },
  other: { icon: "🎯", label: "অন্য কাজ", track: true },
  adda: { icon: "☕", label: "আড্ডা", track: false },
  rest: { icon: "🍽", label: "বিশ্রাম", track: false },
};
// track: true হলে আগে মনে করায়, হিসাব রাখে, উত্তর না দিলে আবার নক করে

const DAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
const MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
const KEEP_DAYS = 400; // এত দিনের হিসাব রাখে
const NAG_GAP = 10, MAX_NAGS = 3;
const B = { today: "📅 আজ", tomorrow: "📆 কাল", week: "🗓 সপ্তাহ", edit: "✏️ রুটিন বদল", add: "➕ নতুন কাজ", month: "🧾 মাসের হিসাব", makeup: "🔁 মেকআপ", report: "📊 রিপোর্ট", settings: "⚙️ সেটিংস" };
const KEYBOARD = { keyboard: [[B.today, B.tomorrow, B.week], [B.edit, B.add], [B.month, B.makeup], [B.report, B.settings]], resize_keyboard: true, is_persistent: true };

// ───────────── সময় আর লেখার সাহায্যকারী ─────────────
const bn = (x) => String(x).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const hm = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (date, n) => isoOf(Date.parse(date) + n * 864e5);
const dowOf = (date) => new Date(date + "T00:00:00Z").getUTCDay();
const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s);

function clock() { // বাংলাদেশ সময় = UTC+6
  const d = new Date(Date.now() + 6 * 36e5);
  return { date: isoOf(d.getTime()), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function fmt(min) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const p = h < 4 ? "রাত" : h < 12 ? "সকাল" : h < 15 ? "দুপুর" : h < 18 ? "বিকেল" : h < 20 ? "সন্ধ্যা" : "রাত";
  return `${p} ${bn(h % 12 || 12)}:${bn(String(m).padStart(2, "0"))}`;
}
const range = (t) => `${fmt(t.start)} – ${fmt(t.end)}`;
const short = (date) => `${bn(+date.slice(8))}/${bn(+date.slice(5, 7))}`;
const dayTitle = (date) => `${DAYS[dowOf(date)]}, ${bn(+date.slice(8))}/${bn(+date.slice(5, 7))}`;

const T_RE = /(সকাল|দুপুর|বিকেল|বিকাল|সন্ধ্যা|রাত)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:টা(?:য়|য়)?)?\s*(am|pm)?/iu;
const RANGE_RE = new RegExp(T_RE.source + "\\s*(?:-|–|—|to|থেকে)\\s*" + T_RE.source + "\\s*$", "iu");

function candidates(word, h, m, ap) { // সম্ভাব্য মিনিট; am/pm না বললে দুইটাই
  h = +h; m = +(m || 0);
  if (h > 24 || m > 59) return [];
  if (h > 12 || h === 0) return [h * 60 + m];
  const am = (h % 12) * 60 + m, pm = am + 720;
  if (ap) return [/a/i.test(ap) ? am : pm];
  if (word === "সকাল") return [am];
  if (word === "দুপুর") return [h === 11 ? am : pm];
  if (word === "রাত") return [h === 12 || h < 5 ? am : pm];
  if (word) return [pm];
  return [am, pm];
}
// "7:30pm-8:30pm", "সন্ধ্যা ৭:৩০ - ৮:৩০" → { start, end, name } বা { error }
export function parseRange(text, near) {
  const t = text.replace(/[০-৯]/g, (d) => "০১২৩৪৫৬৭৮৯".indexOf(d)).trim();
  const r = RANGE_RE.exec(t);
  if (!r) return { error: "সময়টা বুঝিনি। এভাবে লেখো: <code>7:30pm-8:30pm</code>" };
  let s = candidates(r[1], r[2], r[3], r[4]);
  if (s.length > 1 && r[8] && !r[5]) { // "7-8pm": শেষেরটা দেখে শুরু ঠিক করি
    const e = candidates(null, r[6], r[7], r[8])[0];
    const ok = s.filter((x) => x < e);
    if (ok.length) s = [Math.max(...ok)];
  }
  if (s.length > 1) {
    if (near == null) return { error: "সকাল না রাত বুঝিনি। am/pm দিয়ে লেখো: <code>7:30pm-8:30pm</code>" };
    s.sort((a, b) => Math.abs(a - near) - Math.abs(b - near));
  }
  const start = s[0];
  let ends = candidates(r[5], r[6], r[7], r[8]).map((x) => (x === 0 ? 1440 : x));
  ends = ends.filter((x) => x > start).sort((a, b) => a - b);
  if (start == null || !ends.length) return { error: "শেষের সময় শুরুর পরে আর রাত ১২টার মধ্যে হতে হবে।" };
  return { start, end: ends[0], name: t.slice(0, r.index).replace(/[\s,:\-–—]+$/, "").trim() };
}

// ───────────── Telegram ─────────────
async function tg(env, method, body) {
  const r = await fetch(`${env.TG_API || "https://api.telegram.org"}/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({ ok: false, description: "HTTP " + r.status }));
  if (!j.ok) console.log("telegram", method, j.description);
  return j;
}
const say = (env, chat, text, rows, extra) => tg(env, "sendMessage", {
  chat_id: chat, text, parse_mode: "HTML",
  reply_markup: rows ? { inline_keyboard: rows } : KEYBOARD, ...extra,
});
const btn = (text, ...data) => ({ text, callback_data: data.join("|") });

async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const hookSecret = (env) => sha("hook:" + env.SETUP_KEY + ":" + env.BOT_TOKEN);

// ───────────── ডাটাবেস ─────────────
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)`,
  // কোন বাদ যাওয়া ক্লাসের মেকআপ কবে; mk_id NULL মানে "মেকআপ লাগবে না"
  `CREATE TABLE IF NOT EXISTS makeups (date TEXT, task_id INTEGER, slot TEXT, mk_id INTEGER, PRIMARY KEY (date, task_id))`,
  // dow থাকলে প্রতি সপ্তাহে, date থাকলে শুধু ওই তারিখে
  `CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, kind TEXT, dow INTEGER, date TEXT,
     start INTEGER, "end" INTEGER, travel INTEGER DEFAULT 0, note TEXT DEFAULT '', stop INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS overrides (date TEXT, task_id INTEGER, start INTEGER, "end" INTEGER, PRIMARY KEY (date, task_id))`,
  `CREATE TABLE IF NOT EXISTS state (date TEXT, task_id INTEGER, name TEXT, kind TEXT, status TEXT,
     pre INTEGER DEFAULT 0, started INTEGER DEFAULT 0, stopped INTEGER DEFAULT 0, nags INTEGER DEFAULT 0, next_at INTEGER,
     PRIMARY KEY (date, task_id))`,
];
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const all = async (env, sql, ...a) => (await q(env, sql, ...a).all()).results;
const run = async (env, sql, ...a) => (await q(env, sql, ...a).run()).meta.changes;
const setS = (env, k, v) => run(env, `INSERT INTO settings VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, k, String(v));
const delS = (env, k) => run(env, `DELETE FROM settings WHERE k=?`, k);
async function settings(env) {
  const s = { lead: "30", morning: "420", night: "1375" };
  for (const r of await all(env, `SELECT k,v FROM settings`)) s[r.k] = r.v;
  if (s.schema !== "2") { // কোড আপডেটের পর নতুন টেবিল নিজেই বানায়, আবার setup লাগে না
    await env.DB.batch(SCHEMA.map((x) => env.DB.prepare(x)));
    await setS(env, "schema", s.schema = "2");
  }
  return s;
}

async function install(env) {
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  // "seeded" আর রুটিন একসাথে ঢোকে, তাই মাঝপথে থেমে অর্ধেক রুটিন থাকে না
  if ((await settings(env)).seeded) return;
  const ins = [q(env, `INSERT INTO settings VALUES ('seeded','1')`)];
  for (const [name, kind, dows, s, e, o] of ROUTINE)
    for (const d of dows)
      ins.push(q(env, `INSERT INTO tasks (name,kind,dow,start,"end",travel,note,stop) VALUES (?,?,?,?,?,?,?,?)`,
        name, kind, d, hm(s), hm(e), o.travel || 0, o.note || "", o.stop || 0));
  await env.DB.batch(ins);
}

const DAY_SQL = `SELECT t.id, t.name, t.kind, t.dow, t.date AS once, t.travel, t.note, t.stop,
  COALESCE(o.start,t.start) AS start, COALESCE(o."end",t."end") AS "end",
  s.status, COALESCE(s.pre,0) AS pre, COALESCE(s.started,0) AS started, COALESCE(s.stopped,0) AS stopped,
  COALESCE(s.nags,0) AS nags, s.next_at
  FROM tasks t LEFT JOIN overrides o ON o.task_id=t.id AND o.date=?1
  LEFT JOIN state s ON s.task_id=t.id AND s.date=?1
  WHERE t.dow=?2 OR t.date=?1 ORDER BY start, t.id`;
const dayTasks = (env, date) => all(env, DAY_SQL, date, dowOf(date));
const findTask = async (env, date, id) => (await dayTasks(env, date)).find((t) => t.id === +id);
const ensureState = (env, date, t) =>
  run(env, `INSERT OR IGNORE INTO state (date,task_id,name,kind) VALUES (?,?,?,?)`, date, t.id, t.name, t.kind);
async function setStatus(env, date, t, status) {
  await ensureState(env, date, t);
  await run(env, `UPDATE state SET status=? WHERE date=? AND task_id=?`, status, date, t.id);
  if (status !== "skip") await cancelMakeup(env, date, t.id); // ক্লাস হলে মেকআপের দরকার নেই
}

// ───────────── প্রতি মিনিটের কাজ ─────────────
const head = (t) => `${KIND[t.kind].icon} <b>${esc(t.name)}</b>${t.kind === "tuition" ? " (টিউশন)" : ""}\n🕒 ${range(t)}`;
const noteLine = (t) => (t.note ? `\n📝 ${esc(t.note)}` : "");
const actionRow = (date, t) => [
  [btn("✅ শুরু করেছি", "st", date, t.id, "done")],
  [btn("⏰ ১০ মিনিট পর", "st", date, t.id, "snooze"), btn("❌ আজ বাদ", "st", date, t.id, "skip")],
];

// আগে দখল, পরে পাঠানো: দুইবার যায় না, আর পাঠাতে না পারলে পরের মিনিটে আবার চেষ্টা হয়
async function once(env, date, t, col, send) {
  await ensureState(env, date, t);
  if (!(await run(env, `UPDATE state SET ${col}=1 WHERE date=? AND task_id=? AND ${col}=0`, date, t.id))) return;
  let ok = false;
  try { ok = (await send()).ok; } finally {
    if (!ok) await run(env, `UPDATE state SET ${col}=0 WHERE date=? AND task_id=?`, date, t.id);
  }
}
async function daily(env, s, key, date, send) {
  if (s[key] === date) return;
  await setS(env, key, date);
  let ok = false;
  try { ok = (await send()).ok; } finally { if (!ok) await setS(env, key, s[key] || ""); }
}

export async function tick(env) {
  const { date, min } = clock();
  const s = await settings(env);
  await setS(env, "last_tick", Date.now());
  if (!s.chat) return;
  const chat = s.chat, off = !!s["off:" + date], lead = +s.lead;
  const tasks = await dayTasks(env, date);

  if (min >= +s.morning && min < +s.morning + 60)
    await daily(env, s, "morning_sent", date, () => say(env, chat, "🌅 <b>শুভ সকাল!</b>\n\n" + dayText(date, tasks, off)));

  if (!off) for (const t of tasks) {
    if (t.status === "skip") continue;
    const k = KIND[t.kind], left = t.start - min;
    if (k.track && !t.status && !t.pre && left > 0 && left <= lead) {
      const go = t.travel ? `\n🚶 ${fmt(t.start - t.travel)}-এ বের হতে হবে` : "";
      await once(env, date, t, "pre", () => say(env, chat, `⏳ আর <b>${bn(left)} মিনিট</b> পর\n\n${head(t)}${go}${noteLine(t)}`,
        [[btn("❌ আজ বাদ", "st", date, t.id, "skip")]]));
    } else if (!t.status && !t.started && left <= 0 && left > -20 && min < t.end) {
      await once(env, date, t, "started", async () => {
        await run(env, `UPDATE state SET next_at=? WHERE date=? AND task_id=?`, min + NAG_GAP, date, t.id);
        return say(env, chat, `🔔 <b>এখন সময়:</b>\n\n${head(t)}${noteLine(t)}`, k.track ? actionRow(date, t) : null);
      });
    } else if (k.track && !t.status && t.started && t.next_at != null && min >= t.next_at && t.nags < MAX_NAGS && min < t.end) {
      // একই next_at একবারই ধরা যায়, তাই ডাবল নক হয় না
      if (await run(env, `UPDATE state SET nags=nags+1, next_at=? WHERE date=? AND task_id=? AND next_at=? AND status IS NULL`,
        min + NAG_GAP, date, t.id, t.next_at))
        await say(env, chat, `🔁 <b>আবার মনে করাচ্ছি:</b> শুরু করেছ?\n\n${head(t)}`, actionRow(date, t));
    }
    if (t.stop && !t.stopped && min >= t.end && min < t.end + 10)
      await once(env, date, t, "stopped", () => {
        const next = tasks.find((x) => x.start >= t.end && x.status !== "skip");
        return say(env, chat, `🛑 <b>${esc(t.name)}: এখন থামো!</b>` +
          (next ? `\n\nএর পর ${head(next)}` : ""));
      });
  }

  if (min >= +s.night) await daily(env, s, "night_sent", date, async () => {
    const ask = !off && tasks.some((t) => t.kind === "tuition" && !t.status);
    const r = await say(env, chat, await nightText(env, date, tasks, off), ask ? [[btn("✏️ কোনটা পড়িয়েছি বলে দিই", "pd", date)]] : null);
    if (r.ok && addDays(date, 1).endsWith("-01")) await say(env, chat, ...(await monthReport(env, date.slice(0, 7))));
    if (r.ok && dowOf(date) === FRI) await say(env, chat, await weekReport(env, date));
    await run(env, `DELETE FROM state WHERE date<?`, addDays(date, -KEEP_DAYS));
    await run(env, `DELETE FROM makeups WHERE date<?`, addDays(date, -KEEP_DAYS));
    await run(env, `DELETE FROM overrides WHERE date<?`, addDays(date, -KEEP_DAYS));
    await run(env, `DELETE FROM tasks WHERE date<?`, addDays(date, -KEEP_DAYS));
    return r;
  });
}

// ───────────── লেখা বানানো ─────────────
const mark = (t) => (t.status === "done" ? "✅" : t.status === "skip" ? "❌" : KIND[t.kind].icon);
function dayText(date, tasks, off) {
  let out = `<b>${dayTitle(date)}</b>\n`;
  if (off) return out + "\n🏖 এই দিন ছুটি, কোনো রিমাইন্ডার যাবে না।";
  if (!tasks.length) return out + "\nকোনো কাজ নেই, পুরো দিন ফ্রি 🎉";
  for (const t of tasks) out += `\n${mark(t)} ${range(t)}\n      <b>${esc(t.name)}</b>${t.status === "skip" ? " (বাদ)" : ""}`;
  const n = tasks.filter((t) => t.kind === "tuition" && t.status !== "skip").length;
  return out + `\n\nমোট টিউশন: <b>${bn(n)}টা</b>`;
}
async function weekText(env) {
  const rows = await all(env, `SELECT * FROM tasks WHERE dow IS NOT NULL ORDER BY start`);
  return "🗓 <b>সাপ্তাহিক রুটিন</b>\n" + [6, 0, 1, 2, 3, 4, 5].map((d) =>
    `\n<b>${DAYS[d]}</b>\n` + (rows.filter((t) => t.dow === d).map((t) => `${KIND[t.kind].icon} ${range(t)}: ${esc(t.name)}`).join("\n") || "ফ্রি")).join("\n");
}
async function nightText(env, date, tasks, off) {
  let out = `🌙 <b>আজকের হিসাব</b> (${dayTitle(date)})\n`;
  const tr = tasks.filter((t) => KIND[t.kind].track);
  if (off) out += "\n🏖 আজ ছুটি ছিল।";
  else if (tr.length) {
    const done = tr.filter((t) => t.status === "done"), skip = tr.filter((t) => t.status === "skip"), none = tr.filter((t) => !t.status);
    out += `\n✅ হয়েছে: <b>${bn(done.length)}/${bn(tr.length)}</b>`;
    if (skip.length) out += `\n❌ বাদ: ${skip.map((t) => esc(t.name)).join(", ")}`;
    if (none.length) out += `\n❔ উত্তর দাওনি: ${none.map((t) => esc(t.name)).join(", ")}`;
    if (done.length === tr.length) out += "\n\n🏆 সবগুলো শেষ, দারুণ!";
  }
  const owed = await owedMakeups(env, date);
  if (owed.length) out += `\n\n🔁 মেকআপ বাকি: ${owed.map((x) => `${esc(base(x.name))} (${short(x.date)})`).join(", ")}`;
  const tm = addDays(date, 1), s = await settings(env);
  const first = (await dayTasks(env, tm)).find((t) => t.status !== "skip");
  if (s["off:" + tm]) out += "\n\nকাল ছুটি 🏖";
  else if (first) out += `\n\nকাল প্রথম কাজ: <b>${esc(first.name)}</b>, ${fmt(first.start)}`;
  return out;
}
function stats(rows) {
  const m = {};
  for (const r of rows) {
    if (!KIND[r.kind]?.track || !(r.started || r.status)) continue;
    const x = (m[base(r.name)] ||= { kind: r.kind, done: 0, total: 0 });
    x.total++; if (r.status === "done") x.done++;
  }
  const v = Object.values(m), total = v.reduce((a, x) => a + x.total, 0), done = v.reduce((a, x) => a + x.done, 0);
  return { m, total, done, pct: total ? Math.round((done * 100) / total) : null };
}
async function weekReport(env, date) {
  const get = (a, b) => all(env, `SELECT * FROM state WHERE date>? AND date<=?`, addDays(date, a), addDays(date, b));
  const cur = stats(await get(-7, 0)), old = stats(await get(-14, -7));
  let out = "📊 <b>শেষ ৭ দিনের রিপোর্ট</b>\n";
  if (!cur.total) return out + "\nএখনো কোনো হিসাব জমেনি। কাজের সময় ✅ চাপলে এখানে হিসাব আসবে।";
  out += `\nমোট: <b>${bn(cur.done)}/${bn(cur.total)}</b> (${bn(cur.pct)}%)`;
  if (old.pct != null) out += cur.pct === old.pct ? "\n➡️ আগের সপ্তাহের সমান" :
    `\n${cur.pct > old.pct ? "📈 আগের সপ্তাহের চেয়ে বেড়েছে" : "📉 আগের সপ্তাহের চেয়ে কমেছে"}: ${bn(old.pct)}% → ${bn(cur.pct)}%`;
  out += "\n";
  for (const [n, x] of Object.entries(cur.m)) out += `\n${KIND[x.kind].icon} ${esc(n)}: ${bn(x.done)}/${bn(x.total)}`;

  const tips = [];
  for (const [n, x] of Object.entries(cur.m).sort((a, b) => (b[1].total - b[1].done) - (a[1].total - a[1].done))) {
    const miss = x.total - x.done;
    if (miss < 2 || miss / x.total < 0.4 || tips.length >= 3) continue;
    tips.push(`<b>${esc(n)}</b> ${bn(x.total)} বারের মধ্যে ${bn(miss)} বার হয়নি বা উত্তর দাওনি। ` +
      (x.kind === "tuition" ? "সময়টা ঠিক আছে কিনা দেখো, আর 🔁 মেকআপ থেকে বাদ যাওয়া ক্লাসগুলো তুলে নাও।" : "সময়টা একটু সরিয়ে বা ছোট করে দেখো।"));
  }
  // সাপ্তাহিক রুটিনে কাজের মাঝে সবচেয়ে বড় ফাঁকা জায়গা
  const rows = await all(env, `SELECT * FROM tasks WHERE dow IS NOT NULL ORDER BY dow, start`);
  let gap = null;
  for (let d = 0; d < 7; d++) {
    let end = null;
    for (const t of rows.filter((x) => x.dow === d)) {
      if (end != null && t.start - end >= 45 && (!gap || t.start - end > gap.end - gap.start)) gap = { d, start: end, end: t.start };
      end = Math.max(end ?? 0, t.end);
    }
  }
  if (gap) tips.push(`<b>${DAYS[gap.d]} ${range(gap)}</b> ফাঁকা আছে। পড়া বা নতুন স্কিলের জন্য রাখতে পারো (➕ নতুন কাজ)।`);
  if (cur.pct >= 85) tips.push("খুব ভালো চলছে, এই রুটিনটাই ধরে রাখো 💪");
  return out + (tips.length ? "\n\n💡 <b>সাজেশন</b>\n" + tips.map((x) => "• " + x).join("\n") : "");
}

// ───────────── রুটিন বদল ─────────────
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
async function clashText(env, date, t) {
  const c = (await dayTasks(env, date)).filter((x) => x.id !== t.id && x.status !== "skip" && overlaps(x, t));
  return c.length ? `\n\n⚠️ ${DAYS[dowOf(date)]} এর সাথে সময় মিলে যাচ্ছে: ${c.map((x) => `${esc(x.name)} (${range(x)})`).join(", ")}` : "";
}
// ───────────── মেকআপ ক্লাস ─────────────
const base = (name) => name.replace(/ \(মেকআপ\)$/, "");
const soft = (t) => t.kind === "rest" || t.kind === "adda"; // দরকারে এই সময়ে ক্লাস বসানো যায়
const linkOf = async (env, date, id) => (await all(env, `SELECT * FROM makeups WHERE date=? AND task_id=?`, date, id))[0];

// বাদ যাওয়া ক্লাসের তথ্য; কাজটা পরে রুটিন থেকে মুছে গেলেও হিসাব থেকে পাওয়া যায়
async function missed(env, date, id) {
  const st = (await all(env, `SELECT * FROM state WHERE date=? AND task_id=? AND status='skip'`, date, id))[0];
  if (!st) return null;
  const t = await findTask(env, date, id);
  return { id: +id, date, name: base(st.name), len: t ? t.end - t.start : 60, travel: t ? t.travel : 10, note: t?.note || "" };
}
const owedMakeups = (env, date) => all(env, `SELECT s.date, s.task_id, s.name FROM state s
  LEFT JOIN makeups m ON m.date=s.date AND m.task_id=s.task_id
  WHERE s.status='skip' AND s.kind='tuition' AND m.date IS NULL AND s.date>=? ORDER BY s.date`, addDays(date, -45));

// এক দিনের ফাঁকা জায়গা: দোকান/ক্লাস/খেলার মাঝে, যাতায়াতের সময় বাদ দিয়ে
export function openings(tasks, m) {
  const hard = tasks.filter((t) => !soft(t) && t.status !== "skip"), out = [];
  let from = SLOT.from;
  const tryAt = (to) => {
    for (const step of [15, 5]) {
      const start = Math.ceil(from / step) * step;
      if (start + m.len <= to) return out.push({ start, end: start + m.len });
    }
  };
  for (const t of hard) {
    const gap = Math.max(t.travel, m.travel);
    tryAt(Math.min(SLOT.to, t.start - gap));
    from = Math.max(from, t.end + gap);
  }
  tryAt(SLOT.to);
  return out;
}
async function suggest(env, m) {
  const s = await settings(env), today = clock().date, first = m.date > today ? m.date : today, out = [];
  for (let i = 1; i <= SLOT.days; i++) {
    const date = addDays(first, i);
    if (s["off:" + date]) continue;
    const tasks = await dayTasks(env, date);
    const same = tasks.some((t) => t.kind === "tuition" && t.status !== "skip" && base(t.name) === m.name);
    for (const o of openings(tasks, m)) {
      const over = tasks.find((t) => soft(t) && t.status !== "skip" && overlaps(t, o));
      out.push({ ...o, date, same, over });
    }
  }
  // যেদিন ওর ক্লাস নেই সেই দিনগুলো আগে
  return out.sort((a, b) => a.same - b.same).slice(0, SLOT.show);
}
async function makeupMenu(env, date, id) {
  const m = await missed(env, date, id);
  if (!m) return ["এই ক্লাসটা এখন আর বাদ দেওয়া নেই।", []];
  const link = await linkOf(env, date, id), title = `❌ <b>${esc(m.name)}</b>: ${dayTitle(date)}-এর ক্লাস বাদ`;
  if (link) return [title + (link.mk_id ? `\n\n🔁 মেকআপ রাখা আছে: <b>${dayTitle(link.slot)}</b>` : "\n\nমেকআপ লাগবে না বলেছ।"),
    [[btn("🔄 মেকআপের সময় বদলাও", "mx", date, id)]]];
  const list = await suggest(env, m);
  const rows = list.map((o) => [btn(`${dayTitle(o.date)} · ${fmt(o.start)}${o.same ? " (ওই দিন ক্লাসও আছে)" : o.over ? ` (${KIND[o.over.kind].label} থেকে)` : ""}`, "mk", date, id, o.date, o.start)]);
  rows.push([btn("🕒 অন্য দিন / সময় দেব", "mc", date, id)], [btn("🚫 মেকআপ লাগবে না", "mw", date, id)]);
  return [`${title}\n\n` + (list.length ? "💡 কবে পড়াবে? তোমার রুটিনে এই সময়গুলো ফাঁকা:" : "সামনের ১০ দিনে ফাঁকা সময় পেলাম না। নিজে সময় দিতে পারো।"), rows];
}
// ক্লাস বসলে বিশ্রাম/আড্ডা যতটুকু বাঁচে ততটুকু রাখি, ১৫ মিনিটের কম হলে ওই দিন বাদ
async function trimSoft(env, date, c) {
  for (const r of (await dayTasks(env, date)).filter((x) => soft(x) && x.status !== "skip" && overlaps(x, c))) {
    const before = c.start - r.start, after = r.end - c.end;
    if (Math.max(before, after) < 15) await setStatus(env, date, r, "skip");
    else await run(env, `INSERT OR REPLACE INTO overrides VALUES (?,?,?,?)`, date, r.id, ...(after >= before ? [c.end, r.end] : [r.start, c.start]));
  }
}
async function addMakeup(env, date, id, slot, start, end, force) {
  const m = await missed(env, date, id);
  if (!m) return "এই ক্লাসটা এখন আর বাদ দেওয়া নেই।";
  if (await linkOf(env, date, id)) return "এই ক্লাসের মেকআপ আগেই ঠিক করা আছে।";
  const now = clock(), c = { id: -1, start, end: end ?? start + m.len };
  if (slot < now.date || (slot === now.date && start <= now.min)) return "ওই সময়টা পার হয়ে গেছে।";
  const clash = (await dayTasks(env, slot)).filter((x) => !soft(x) && x.status !== "skip" && overlaps(x, c));
  if (clash.length && !force) return "ওই সময়ে এখন অন্য কাজ আছে। 🔁 মেকআপ থেকে আবার সময় বেছে নাও।";
  const name = m.name + " (মেকআপ)";
  const mk = (await all(env, `INSERT INTO tasks (name,kind,date,start,"end",travel,note) VALUES (?,?,?,?,?,?,?) RETURNING id`,
    name, "tuition", slot, c.start, c.end, m.travel, m.note))[0].id;
  await run(env, `INSERT OR REPLACE INTO makeups VALUES (?,?,?,?)`, date, +id, slot, mk);
  await trimSoft(env, slot, c);
  return `✅ মেকআপ ঠিক হলো: <b>${esc(m.name)}</b>\n📅 ${dayTitle(slot)}\n🕒 ${range(c)}\n\nওই দিন আগে থেকেই মনে করিয়ে দেব।` +
    (clash.length ? `\n\n⚠️ সময় মিলে যাচ্ছে: ${clash.map((x) => `${esc(x.name)} (${range(x)})`).join(", ")}` : "");
}
async function cancelMakeup(env, date, id) {
  const link = await linkOf(env, date, id);
  if (!link) return;
  await run(env, `DELETE FROM makeups WHERE date=? AND task_id=?`, date, id);
  if (!link.mk_id) return;
  const mk = await findTask(env, link.slot, link.mk_id);
  if (mk && !mk.status) { await run(env, `DELETE FROM tasks WHERE id=?`, mk.id); await dropped(env, link.slot, mk.id); }
}
// একটা এক-দিনের ক্লাস উঠে গেলে ওই দিনের বিশ্রাম/আড্ডা আগের জায়গায় ফেরাই
async function dropped(env, date, id) {
  await run(env, `DELETE FROM makeups WHERE mk_id=?`, id);
  await run(env, `DELETE FROM state WHERE date=? AND task_id=? AND status IS NULL`, date, id);
  const day = await dayTasks(env, date);
  for (const t of day.filter(soft)) {
    await run(env, `DELETE FROM overrides WHERE date=? AND task_id=?`, date, t.id);
    await run(env, `UPDATE state SET status=NULL WHERE date=? AND task_id=? AND status='skip'`, date, t.id);
  }
  for (const c of day.filter((t) => t.once && t.kind === "tuition" && t.status !== "skip")) await trimSoft(env, date, c);
}
async function owedMenu(env) {
  const { date } = clock(), owed = await owedMakeups(env, date);
  const next = await all(env, `SELECT m.date, m.task_id, m.slot, t.name, t.start FROM makeups m JOIN tasks t ON t.id=m.mk_id WHERE m.slot>=? ORDER BY m.slot, t.start`, date);
  let out = "🔁 <b>মেকআপ ক্লাস</b>\n";
  out += next.length ? "\n<b>ঠিক করা আছে:</b>\n" + next.map((x) => `📚 ${esc(base(x.name))}: ${dayTitle(x.slot)}, ${fmt(x.start)}`).join("\n") + "\n" : "";
  out += owed.length ? "\n<b>এখনো বাকি:</b> কোনটার সময় ঠিক করবে?" : "\nকোনো মেকআপ বাকি নেই 👍";
  return [out, [...owed.slice(-20).map((x) => [btn(`❌ ${base(x.name)} · ${dayTitle(x.date)}`, "mm", x.date, x.task_id)]),
    ...next.map((x) => [btn(`🔄 ${base(x.name)} · ${dayTitle(x.slot)}`, "mm", x.date, x.task_id)])]];
}

// ───────────── মাসের হিসাব ─────────────
const monthTitle = (ym) => `${MONTHS[+ym.slice(5) - 1]} ${bn(ym.slice(0, 4))}`;
const shiftMonth = (ym, n) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
async function monthReport(env, ym) {
  const today = clock().date, cur = today.slice(0, 7);
  const rows = await all(env, `SELECT s.*, m.slot, m.mk_id, m.date AS linked, k.status AS mk_status FROM state s
    LEFT JOIN makeups m ON m.date=s.date AND m.task_id=s.task_id
    LEFT JOIN state k ON k.task_id=m.mk_id AND k.date=m.slot
    WHERE s.kind='tuition' AND s.date>=? AND s.date<=? ORDER BY s.date`, ym + "-01", ym + "-31");
  const people = {};
  const get = (n) => (people[n] ||= { done: [], skip: [], none: [], extra: 0 });
  if (ym === cur) for (const t of await all(env, `SELECT name FROM tasks WHERE kind='tuition' AND dow IS NOT NULL ORDER BY start`)) get(base(t.name));
  for (const x of rows) {
    const p = get(base(x.name)), d = bn(+x.date.slice(8));
    if (x.status === "done") { p.done.push(d); if (base(x.name) !== x.name) p.extra++; }
    else if (x.status === "skip") p.skip.push(d + (x.mk_id ? ` (মেকআপ ${short(x.slot)}${x.mk_status === "done" ? " ✅" : ""})` : x.linked ? "" : " (মেকআপ বাকি)"));
    else if (x.started && x.date < today) p.none.push(d);
  }
  const list = Object.entries(people), total = list.reduce((a, [, p]) => a + p.done.length, 0);
  let out = `🧾 <b>${monthTitle(ym)}: কাকে কয়দিন পড়ালাম</b>\n\nমোট: <b>${bn(total)}টা ক্লাস</b>\n`;
  for (const [n, p] of list) {
    const days = new Set(p.done).size;
    out += `\n📚 <b>${esc(n)}: ${bn(days)} দিন</b>` + (p.done.length > days ? ` (${bn(p.done.length)}টা ক্লাস)` : "") + (p.extra ? `, মেকআপ ${bn(p.extra)}টা সহ` : "");
    if (p.done.length) out += `\n   ✅ তারিখ: ${[...new Set(p.done)].join(", ")}`;
    if (p.skip.length) out += `\n   ❌ বাদ: ${p.skip.join(", ")}`;
    if (p.none.length) out += `\n   ❔ উত্তর দাওনি: ${p.none.join(", ")}`;
    out += "\n";
  }
  if (!list.length) out += "\nএই মাসের কোনো হিসাব নেই।\n";
  if (list.some(([, p]) => p.none.length)) out += "\n❔ দেওয়া দিনগুলো গোনা হয়নি। নিচের বাটন দিয়ে ঠিক করে দাও।";
  const nav = [btn(`◀️ ${monthTitle(shiftMonth(ym, -1))}`, "mon", shiftMonth(ym, -1))];
  if (ym < cur) nav.push(btn(`${monthTitle(shiftMonth(ym, 1))} ▶️`, "mon", shiftMonth(ym, 1)));
  return [out, [[btn("✏️ কোনো দিনের হিসাব ঠিক করো", "fix", ym)], nav]];
}
async function fixMenu(env, ym) {
  const today = clock().date, rows = [];
  const open = new Set((await all(env, `SELECT DISTINCT date FROM state WHERE kind='tuition' AND status IS NULL AND started=1 AND date>=? AND date<=?`, ym + "-01", ym + "-31")).map((x) => x.date));
  for (let d = ym + "-01"; d.startsWith(ym) && d <= today; d = addDays(d, 1)) {
    if ((+d.slice(8) - 1) % 7 === 0) rows.push([]);
    rows[rows.length - 1].push(btn(bn(+d.slice(8)) + (open.has(d) ? "❔" : ""), "pd", d));
  }
  rows.push([btn("⬅️ পেছনে", "mon", ym)]);
  return [`<b>${monthTitle(ym)}</b>\n\nকোন তারিখ? (❔ = উত্তর দেওয়া বাকি)`, rows];
}
async function pastDay(env, date) {
  const seen = new Set(), list = [];
  for (const t of await dayTasks(env, date)) if (t.kind === "tuition") { seen.add(t.id); list.push(t); }
  for (const x of await all(env, `SELECT task_id AS id, name, status FROM state WHERE date=? AND kind='tuition' AND status IS NOT NULL`, date)) if (!seen.has(x.id)) list.push(x);
  const rows = list.map((t) => [btn(`${t.status === "done" ? "✅" : t.status === "skip" ? "❌" : "❔"} ${t.name}`, "ps", date, t.id, "none"),
    btn("পড়িয়েছি", "ps", date, t.id, "done"), btn("যাইনি", "ps", date, t.id, "skip")]);
  rows.push([btn("➕ রুটিনের বাইরে কাউকে পড়িয়েছি", "pl", date)], [btn("⬅️ মাসের হিসাব", "mon", date.slice(0, 7))]);
  return [`<b>${dayTitle(date)}</b>\n\nকাকে পড়িয়েছ? নামের উপর চাপলে উত্তর মুছে যাবে।`, rows];
}

function dayPicker(n = 7, to = (d) => ["day", d]) {
  const { date } = clock();
  const rows = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(date, i);
    const b = btn((i === 0 ? "আজ · " : i === 1 ? "কাল · " : "") + dayTitle(d), ...to(d));
    if (i % 2 === 0) rows.push([b]); else rows[rows.length - 1].push(b);
  }
  return rows;
}
async function dayMenu(env, date) {
  const s = await settings(env), tasks = await dayTasks(env, date), off = !!s["off:" + date];
  const rows = tasks.map((t) => [btn(`${mark(t)} ${t.name} · ${fmt(t.start)}`, "t", date, t.id)]);
  rows.push([btn(off ? "🔔 ছুটি বাতিল" : "🏖 এই দিন পুরো ছুটি", "off", date)]);
  return [`<b>${dayTitle(date)}</b>${off ? " (ছুটি)" : ""}\n\nকোনটা বদলাবে?`, rows];
}
function taskMenu(date, t) {
  const rows = [];
  if (t.status) rows.push([btn("↩️ ✅/❌ মুছে আগের মতো", "st", date, t.id, "undo")]);
  else rows.push([btn("✅ হয়েছে", "st", date, t.id, "done"), btn("❌ এই দিন বাদ", "st", date, t.id, "skip")]);
  rows.push([btn("🕒 শুধু এই তারিখের সময় বদল", "tm", "o", date, t.id)]);
  if (t.dow != null) {
    rows.push([btn(`🕒 প্রতি ${DAYS[t.dow]} সময় বদল`, "tm", "w", date, t.id)]);
    rows.push([btn("🕒 সব দিনেরই সময় বদল", "tm", "a", date, t.id)]);
  }
  rows.push([btn("🗑 রুটিন থেকে মুছো", "del", date, t.id)], [btn("⬅️ পেছনে", "day", date)]);
  return [`${dayTitle(date)}\n\n${mark(t)} <b>${esc(t.name)}</b>\n🕒 ${range(t)}${noteLine(t)}`, rows];
}
// একই নাম + একই সময়ের সব বারের সারি
const siblings = (env, id) => all(env, `SELECT b.id, b.dow FROM tasks a JOIN tasks b
  ON b.name=a.name AND b.start=a.start AND b.kind=a.kind AND b.dow IS NOT NULL WHERE a.id=?`, id);

async function changeTime(env, p, r) {
  const t = await findTask(env, p.date, p.id);
  if (!t) return "কাজটা আর রুটিনে নেই।";
  let ids = [t.id], where = `শুধু ${dayTitle(p.date)}`;
  if (p.scope === "o") await run(env, `INSERT OR REPLACE INTO overrides VALUES (?,?,?,?)`, p.date, t.id, r.start, r.end);
  else {
    const today = clock().date;
    where = `প্রতি ${DAYS[t.dow]}`;
    if (p.scope === "a") {
      const sib = await siblings(env, t.id);
      ids = sib.map((x) => x.id); where = sib.map((x) => DAYS[x.dow]).join(", ");
    }
    for (const id of ids) {
      await run(env, `UPDATE tasks SET start=?, "end"=? WHERE id=?`, r.start, r.end, id);
      await run(env, `DELETE FROM overrides WHERE task_id=? AND date>=?`, id, today);
    }
  }
  // নতুন সময়ে আবার মনে করানোর জন্য পুরনো "পাঠানো হয়েছে" চিহ্ন মুছি
  for (const id of ids) await run(env, `DELETE FROM state WHERE task_id=? AND date>=? AND status IS NULL`, id, p.scope === "o" ? p.date : clock().date);
  let clash = "";
  if (p.scope === "a") for (let i = 0; i < 7; i++) {
    const d = addDays(clock().date, i), x = (await dayTasks(env, d)).find((y) => ids.includes(y.id));
    if (x) clash += await clashText(env, d, x);
  } else clash = await clashText(env, p.date, { id: t.id, ...r });
  return `✅ বদলেছি: <b>${esc(t.name)}</b>\n🕒 ${range(r)}\n📅 ${where}${clash}`;
}
async function addTask(env, p, r) {
  if (!r.name) return null;
  const name = r.name.slice(0, 60), ins = (dow, date) =>
    run(env, `INSERT INTO tasks (name,kind,dow,date,start,"end") VALUES (?,?,?,?,?,?)`, name, p.kind, dow, date, r.start, r.end);
  const today = clock().date;
  let where, dates;
  if (isDate(p.when)) { await ins(null, p.when); where = `শুধু ${dayTitle(p.when)}`; dates = [p.when]; }
  else {
    const dows = p.when === "all" ? [0, 1, 2, 3, 4, 5, 6] : [+p.when];
    for (const d of dows) await ins(d, null);
    where = p.when === "all" ? "প্রতিদিন" : `প্রতি ${DAYS[+p.when]}`;
    dates = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(today, i)).filter((d) => dows.includes(dowOf(d)));
  }
  let clash = "";
  for (const d of dates) {
    const x = (await dayTasks(env, d)).filter((y) => y.name === name && y.start === r.start).pop();
    if (x) clash += await clashText(env, d, x);
  }
  return `✅ যোগ হলো: ${KIND[p.kind].icon} <b>${esc(name)}</b>\n🕒 ${range(r)}\n📅 ${where}${clash}`;
}

// ───────────── মেসেজ আর বাটন ─────────────
async function settingsMsg(env, s) {
  const age = s.last_tick ? Math.round((Date.now() - +s.last_tick) / 6e4) : null;
  return [`⚙️ <b>সেটিংস</b>\n\n⏳ আগে মনে করাই: <b>${bn(s.lead)} মিনিট</b>\n🌅 সকালের রুটিন: <b>${fmt(+s.morning)}</b>\n🌙 রাতের হিসাব: <b>${fmt(+s.night)}</b>` +
    `\n\n${age != null && age < 5 ? "🟢 রিমাইন্ডার ঠিকমতো চলছে" : "🔴 রিমাইন্ডার চলছে না! Cloudflare-এ Cron Trigger আছে কিনা দেখো।"}` +
    `\n\nসময় বদলাতে লেখো:\n<code>/morning 7:00am</code>\n<code>/night 10:55pm</code>`,
  [[10, 15, 30, 45, 60].map((n) => btn((+s.lead === n ? "✔️ " : "") + bn(n), "lead", n))]];
}

async function onMessage(env, m) {
  const text = (m.text || "").trim(), chat = String(m.chat.id), s = await settings(env);
  if (text.startsWith("/start ") && text.slice(7).trim() === env.SETUP_KEY && m.chat.type === "private") {
    await setS(env, "chat", chat);
    return say(env, chat, "✅ <b>বট তোমার সাথে যুক্ত হয়েছে!</b>\n\nএখন থেকে প্রতিটা কাজের আগে মনে করিয়ে দেব। নিচের বাটনগুলো দিয়ে রুটিন দেখা আর বদলানো যাবে।");
  }
  if (chat !== s.chat) return; // অন্য কেউ মেসেজ দিলে চুপ
  const { date } = clock();
  const menu = Object.values(B).includes(text) || text.startsWith("/");
  if (menu) await delS(env, "pending");

  if (text === B.today || text === "/today") return say(env, chat, dayText(date, await dayTasks(env, date), !!s["off:" + date]));
  if (text === B.tomorrow) { const d = addDays(date, 1); return say(env, chat, dayText(d, await dayTasks(env, d), !!s["off:" + d])); }
  if (text === B.week) return say(env, chat, await weekText(env));
  if (text === B.month || text === "/month") return say(env, chat, ...(await monthReport(env, date.slice(0, 7))));
  if (text === B.makeup) return say(env, chat, ...(await owedMenu(env)));
  if (text === B.report) return say(env, chat, await weekReport(env, date));
  if (text === B.settings) return say(env, chat, ...(await settingsMsg(env, s)));
  if (text === B.edit) return say(env, chat, "কোন দিনের রুটিন?", dayPicker());
  if (text === B.add) return say(env, chat, "নতুন কাজটা কবে?", [
    [btn("শুধু আজ", "aw", date), btn("শুধু কাল", "aw", addDays(date, 1)), btn("প্রতিদিন", "aw", "all")],
    [6, 0, 1, 2].map((d) => btn(DAYS[d], "aw", d)), [3, 4, 5].map((d) => btn(DAYS[d], "aw", d))]);
  const cmd = /^\/(morning|night)\s+(.+)$/i.exec(text);
  if (cmd) {
    const key = cmd[1].toLowerCase(), r = parseRange(cmd[2] + "-11:59pm", key === "morning" ? 420 : 1375);
    if (r.error || r.name) return say(env, chat, `সময়টা বুঝিনি। এভাবে লেখো: <code>/${key} ${key === "morning" ? "7:00am" : "10:55pm"}</code>`);
    await setS(env, key, r.start);
    return say(env, chat, `✅ এখন থেকে ${key === "morning" ? "সকালের রুটিন" : "রাতের হিসাব"} যাবে ${fmt(r.start)}-এ।`);
  }

  const p = !menu && s.pending ? JSON.parse(s.pending) : null;
  if (p) {
    const r = parseRange(text, p.near);
    if (r.error) return say(env, chat, r.error);
    const out = p.type === "time" ? await changeTime(env, p, r)
      : p.type === "makeup" ? await addMakeup(env, p.date, p.id, p.slot, r.start, r.end, true) : await addTask(env, p, r);
    if (!out) return say(env, chat, "কাজের নামটাও লেখো, যেমন: <code>আড্ডা 5:00pm-7:00pm</code>");
    await delS(env, "pending");
    return say(env, chat, out);
  }
  return say(env, chat, "নিচের বাটনগুলো ব্যবহার করো 👇");
}

async function onCallback(env, c) {
  const s = await settings(env), chat = String(c.message?.chat.id);
  if (chat !== s.chat) return tg(env, "answerCallbackQuery", { callback_query_id: c.id });
  const [op, ...a] = (c.data || "").split("|");
  let toast;
  const edit = (text, rows) => tg(env, "editMessageText", {
    chat_id: chat, message_id: c.message.message_id, text, parse_mode: "HTML", reply_markup: { inline_keyboard: rows || [] } });
  const ask = (p, text) => setS(env, "pending", JSON.stringify(p)).then(() => edit(text));
  const gone = () => edit("এই কাজটা আর রুটিনে নেই।");

  if (op === "st") {
    const [date, id, what] = a, t = await findTask(env, date, id), now = clock();
    if (!t) await gone();
    else if (what === "snooze") {
      if (date !== now.date || now.min + 10 >= t.end) toast = "এই কাজের সময় প্রায় শেষ, আর পেছানো যাবে না।";
      else {
        await ensureState(env, date, t);
        await run(env, `UPDATE state SET next_at=?, nags=0, status=NULL WHERE date=? AND task_id=?`, now.min + 10, date, t.id);
        await edit(`⏰ ঠিক আছে, ${fmt(now.min + 10)}-এ আবার বলব।\n\n${head(t)}`, [[btn("✅ শুরু করেছি", "st", date, t.id, "done")]]);
      }
    } else if (what === "undo") {
      await setStatus(env, date, t, null);
      await edit(...taskMenu(date, { ...t, status: null }));
    } else if (what === "done" || what === "skip") {
      await setStatus(env, date, t, what);
      const undo = [btn("↩️ ভুলে চেপেছি", "st", date, t.id, "undo")];
      if (what === "skip" && t.kind === "tuition") { const [text, rows] = await makeupMenu(env, date, t.id); await edit(text, [...rows, undo]); }
      else await edit(`${what === "done" ? "✅ দারুণ!" : "❌ বাদ দেওয়া হলো"}\n\n${head(t)}`, [undo]);
    }
  } else if (op === "mk") await edit(await addMakeup(env, a[0], a[1], a[2], +a[3] || 795));
  else if (op === "mm") await edit(...(await makeupMenu(env, a[0], a[1])));
  else if (op === "mx") { await cancelMakeup(env, a[0], a[1]); await edit(...(await makeupMenu(env, a[0], a[1]))); }
  else if (op === "mw") {
    if (!(await linkOf(env, a[0], a[1]))) await run(env, `INSERT INTO makeups VALUES (?,?,NULL,NULL)`, a[0], +a[1]);
    await edit("👌 ঠিক আছে, এই ক্লাসের মেকআপ লাগবে না।", [[btn("↩️ না, মেকআপ লাগবে", "mx", a[0], a[1])]]);
  } else if (op === "mc") {
    await edit("কোন দিন পড়াবে?", [...dayPicker(14, (d) => ["md", a[0], a[1], d]), [btn("⬅️ পেছনে", "mm", a[0], a[1])]]);
  } else if (op === "md") {
    const m = await missed(env, a[0], a[1]);
    if (!m) await gone();
    else await ask({ type: "makeup", date: a[0], id: +a[1], slot: a[2] }, `<b>${esc(m.name)}</b>, ${dayTitle(a[2])}\n\nকয়টা থেকে কয়টা? লিখে পাঠাও, যেমন:\n<code>5:00pm-6:00pm</code>`);
  } else if (op === "mon") await edit(...(await monthReport(env, a[0])));
  else if (op === "fix") await edit(...(await fixMenu(env, a[0])));
  else if (op === "pd") await edit(...(await pastDay(env, a[0])));
  else if (op === "ps") {
    const [date, id, what] = a, t = (await findTask(env, date, id)) || (await all(env, `SELECT task_id AS id, name, kind FROM state WHERE date=? AND task_id=?`, date, id))[0];
    if (t) await setStatus(env, date, t, what === "none" ? null : what);
    if (what === "none" && date < clock().date) await run(env, `UPDATE state SET started=0 WHERE date=? AND task_id=?`, date, id);
    if (what === "skip") toast = "🔁 মেকআপ বাটনে গিয়ে এর নতুন সময় ঠিক করতে পারবে।";
    await edit(...(await pastDay(env, date)));
  } else if (op === "pl") {
    const st = await all(env, `SELECT MIN(id) AS id, name FROM tasks WHERE kind='tuition' AND dow IS NOT NULL GROUP BY name ORDER BY MIN(start)`);
    await edit(`<b>${dayTitle(a[0])}</b>\n\nকাকে পড়িয়েছ?`, [...st.map((x) => [btn(x.name, "px", a[0], x.id)]), [btn("⬅️ পেছনে", "pd", a[0])]]);
  } else if (op === "px") {
    const t = (await all(env, `INSERT INTO tasks (name,kind,date,start,"end",travel) SELECT name,kind,?,start,"end",travel FROM tasks WHERE id=? RETURNING *`, a[0], a[1]))[0];
    if (t) await setStatus(env, a[0], t, "done");
    await edit(...(await pastDay(env, a[0])));
  }
  else if (op === "day") await edit(...(await dayMenu(env, a[0])));
  else if (op === "t") { const t = await findTask(env, a[0], a[1]); await (t ? edit(...taskMenu(a[0], t)) : gone()); }
  else if (op === "off") {
    const k = "off:" + a[0];
    // ছুটির দিনের ক্লাসগুলো "বাদ" ধরা হয়, যাতে মেকআপ আর মাসের হিসাবে আসে
    for (const t of await dayTasks(env, a[0])) if (t.kind === "tuition") {
      if (!s[k] && !t.status) await setStatus(env, a[0], t, "skip");
      if (s[k] && t.status === "skip" && !(await linkOf(env, a[0], t.id))) await setStatus(env, a[0], t, null);
    }
    if (s[k]) await delS(env, k); else await setS(env, k, 1);
    if (!s[k]) toast = "🔁 মেকআপ বাটনে গিয়ে এই দিনের ক্লাসগুলোর নতুন সময় ঠিক করতে পারবে।";
    await edit(...(await dayMenu(env, a[0])));
  } else if (op === "tm") {
    const [scope, date, id] = a, t = await findTask(env, date, id);
    if (!t) await gone();
    else await ask({ type: "time", scope, date, id: +id, near: t.start },
      `<b>${esc(t.name)}</b>, এখন ${range(t)}\n\nনতুন সময়টা লিখে পাঠাও, যেমন:\n<code>7:30pm-8:30pm</code>`);
  } else if (op === "del") {
    const t = await findTask(env, a[0], a[1]);
    if (!t) await gone();
    else await edit(`🗑 <b>${esc(t.name)}</b> রুটিন থেকে মুছব?`, [
      [btn(t.dow == null ? "হ্যাঁ, মুছো" : `শুধু প্রতি ${DAYS[t.dow]}`, "delok", "w", ...a)],
      ...(t.dow == null ? [] : [[btn("সব দিন থেকে", "delok", "a", ...a)]]), [btn("না, থাক", "t", ...a)]]);
  } else if (op === "delok") {
    const [scope, date, id] = a, t = await findTask(env, date, id);
    if (!t) await gone();
    else {
      const ids = scope === "a" ? (await siblings(env, t.id)).map((x) => x.id) : [t.id];
      for (const i of ids) {
        await run(env, `DELETE FROM tasks WHERE id=?`, i);
        await run(env, `DELETE FROM overrides WHERE task_id=?`, i);
      }
      if (t.once) await dropped(env, t.once, t.id);
      await edit(`🗑 মুছে দিয়েছি: <b>${esc(t.name)}</b>`);
    }
  } else if (op === "aw") {
    const ks = Object.entries(KIND).map(([k, v]) => btn(`${v.icon} ${v.label}`, "ak", a[0], k));
    await edit("কী ধরনের কাজ?", [ks.slice(0, 3), ks.slice(3)]);
  } else if (op === "ak" && KIND[a[1]]) {
    await ask({ type: "add", when: a[0], kind: a[1] }, "কাজের নাম আর সময় একসাথে লিখে পাঠাও, যেমন:\n<code>আড্ডা 5:00pm-7:00pm</code>");
  } else if (op === "lead" && +a[0] > 0) {
    await setS(env, "lead", +a[0]);
    await edit(...(await settingsMsg(env, { ...s, lead: String(+a[0]) })));
  }
  return tg(env, "answerCallbackQuery", { callback_query_id: c.id, text: toast });
}

// ───────────── সেটআপ পেজ ─────────────
const page = (body, status = 200) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>রুটিন বট</title>
<body style="font:18px/1.6 system-ui;max-width:34rem;margin:3rem auto;padding:0 1rem">${body}`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer", "cache-control": "no-store" } });

async function setup(env, url) {
  const miss = [!env.BOT_TOKEN && "BOT_TOKEN (Secret)", !env.SETUP_KEY && "SETUP_KEY (Secret)", !env.DB && "DB (D1 binding)"].filter(Boolean);
  if (miss.length) return page(`<h2>❌ বাকি আছে</h2><p>Cloudflare-এ এগুলো বসাও: <b>${miss.join(", ")}</b></p>`, 500);
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(env.SETUP_KEY))
    return page("<h2>❌ SETUP_KEY ঠিক নেই</h2><p>১২–৬৪ অক্ষর হতে হবে, শুধু ইংরেজি অক্ষর, সংখ্যা, _ আর -</p>", 500);
  if (url.searchParams.get("key") !== env.SETUP_KEY) return page("<h2>❌ key মেলেনি</h2>", 403);
  const me = await tg(env, "getMe", {});
  if (!me.ok) return page(`<h2>❌ BOT_TOKEN কাজ করছে না</h2><p>${esc(me.description)}</p>`, 500);
  await install(env);
  const h = await tg(env, "setWebhook", { url: url.origin + "/hook", secret_token: await hookSecret(env), allowed_updates: ["message", "callback_query"] });
  if (!h.ok) return page(`<h2>❌ Webhook বসেনি</h2><p>${esc(h.description)}</p>`, 500);
  return page(`<h2>✅ সেটআপ হয়ে গেছে</h2><p>শেষ ধাপ: নিচের লিংকে গিয়ে <b>Start</b> চাপো।</p>
<p><a style="font-size:1.3rem" href="https://t.me/${me.result.username}?start=${env.SETUP_KEY}">@${me.result.username} খোলো →</a></p>
<p>এই লিংক কাউকে দিও না।</p>`);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/setup") {
      try { return await setup(env, url); } catch (e) { console.log(e.stack); return page(`<h2>❌ সমস্যা</h2><p>${esc(e.message)}</p>`, 500); }
    }
    if (url.pathname === "/hook" && req.method === "POST") {
      if (!env.SETUP_KEY || req.headers.get("x-telegram-bot-api-secret-token") !== (await hookSecret(env))) return new Response("no", { status: 403 });
      try {
        const u = await req.json();
        if (u.message) await onMessage(env, u.message);
        else if (u.callback_query) await onCallback(env, u.callback_query);
      } catch (e) { console.log(e.stack); }
      return new Response("ok"); // সবসময় ok, না হলে Telegram একই জিনিস বারবার পাঠায়
    }
    return page("<h2>রুটিন বট চলছে</h2>");
  },
  async scheduled(_ev, env) { await tick(env); },
};
