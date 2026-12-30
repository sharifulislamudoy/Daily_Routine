// হিসাবের বট: কাকিবো (টাকা) + টিউশনের দিন + জব অ্যাপ্লাই। Telegram + Cloudflare Workers + D1
// Secret: BOT_TOKEN, SETUP_KEY (জব অ্যাপের জন্য ঐচ্ছিক: JOB_APP_URL, JOB_API_KEY)
// টাকার কাজ money.js-এ, টিউশন tuition.js-এ, জব job.js-এ, কমন জিনিস lib.js-এ।
import { all, btn, clock, daily, delS, esc, hookSecret, nav, say, setS, tg } from "./lib.js";
import * as money from "./money.js";
import * as tuition from "./tuition.js";
import * as job from "./job.js";

const SETTINGS = "⚙️ সেটিংস";
const KEYBOARD = [...money.KEYS, [tuition.MENU, job.MENU], [SETTINGS]];
const HELP = `💡 <b>খরচ হলেই সরাসরি লিখে দাও:</b> <code>চা ২০</code>
আয় হলে সামনে + দাও: <code>+৫০০০ টিউশন</code>

নিচের বাটনে:
💰 আয়, খরচ, ধার, মাসের হিসাব, এক্সপোর্ট
📚 <b>টিউশন</b>: কাকে মাসে কয়দিন পড়ালে
💼 <b>জব</b>: আজ অ্যাপ্লাই করেছ কিনা`;

// ───────────── ডাটাবেস ─────────────
const SCHEMA_V = "4"; // নতুন টেবিল যোগ করলে এটা বাড়াতে হবে
const SCHEMA = [`CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)`, ...money.SCHEMA, ...tuition.SCHEMA, ...job.SCHEMA];

async function settings(env, fresh) {
  if (fresh) await env.DB.prepare(SCHEMA[0]).run(); // প্রথম সেটআপে টেবিলটাই থাকে না
  const s = { money: "1", job: "1" };
  for (const r of await all(env, `SELECT k,v FROM settings`)) s[r.k] = r.v;
  if (s.schema !== SCHEMA_V) { // কোড আপডেটের পর নতুন টেবিল নিজেই বানায়, আবার setup লাগে না
    const old = (await all(env, `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('tasks','state')`)).length === 2;
    await env.DB.batch([...SCHEMA, ...(old ? tuition.IMPORT : [])].map((x) => env.DB.prepare(x)));
    await setS(env, "schema", s.schema = SCHEMA_V);
    if (old) await setS(env, "news", s.news = "1");
  }
  return s;
}

// ───────────── প্রতি মিনিটে ─────────────
// দিনে বড়জোর দুইটা মেসেজ: সকালে জব, রাতে টাকার হিসাব। দুটোই সেটিংস থেকে বন্ধ করা যায়।
export async function tick(env) {
  const { date, min } = clock(), s = await settings(env);
  if (!s.chat) return;
  if (s.news === "1" && min >= 480 && min < 1320) { // আপডেটের পর একবার, পুরনো বাটন সরাতে
    await daily(env, s, "news", "done", () => nav(env, s.chat, "🔄 <b>বট বদলে গেছে</b>\n\nরুটিন আর ক্লাসের রিমাইন্ডার বাদ। এখন এটা শুধু তোমার হিসাবের খাতা।\n\n" + HELP, KEYBOARD));
  }
  await job.tick(env, s, s.chat, date, min);
  await money.tick(env, s, s.chat, date, min);
}

// ───────────── মেসেজ আর বাটন ─────────────
const settingsMsg = (s) => ["⚙️ <b>সেটিংস</b>\n\nদিনে শুধু এই দুইটা মেসেজ আসে। চাপ দিলে চালু বা বন্ধ হবে।", [
  [btn(`💼 সকাল ৭টায় জব: ${s.job === "1" ? "চালু ✅" : "বন্ধ ❌"}`, "sw", "job")],
  [btn(`💰 রাত ১১টায় টাকার হিসাব: ${s.money === "1" ? "চালু ✅" : "বন্ধ ❌"}`, "sw", "money")]]];

async function onMessage(env, m) {
  const text = (m.text || "").trim(), chat = String(m.chat.id), s = await settings(env);
  if (text.startsWith("/start ") && text.slice(7).trim() === env.SETUP_KEY && m.chat.type === "private") {
    await setS(env, "chat", chat);
    await nav(env, chat, "✅ <b>বট তোমার সাথে যুক্ত হয়েছে!</b>\n\n" + HELP, KEYBOARD);
    return money.onStart(env, chat, clock().date);
  }
  if (chat !== s.chat) return; // অন্য কেউ মেসেজ দিলে চুপ
  const { date } = clock();
  const menu = KEYBOARD.flat().includes(text) || text.startsWith("/");
  if (menu) await delS(env, "pending");

  if (money.KEYS.flat().includes(text)) return money.onKey(env, chat, text, date);
  if (text === tuition.MENU) return say(env, chat, ...(await tuition.dayMenu(env, date)));
  if (text === job.MENU) return say(env, chat, ...(await job.menu(env, date)));
  if (text === SETTINGS) return say(env, chat, ...settingsMsg(s));

  const p = !menu && s.pending ? JSON.parse(s.pending) : null;
  if (p?.type === "#new") return tuition.onAnswer(env, chat, text);
  if (p?.type.startsWith("$")) return money.onAnswer(env, chat, p, text);
  if (!menu && money.looksLikeMoney(text)) return money.quickAdd(env, chat, text, "expense", date);
  return nav(env, chat, HELP, KEYBOARD); // /menu, পুরনো বাটন, বা না বোঝা লেখা
}

async function onCallback(env, c) {
  const s = await settings(env), chat = String(c.message?.chat.id);
  if (chat !== s.chat) return tg(env, "answerCallbackQuery", { callback_query_id: c.id });
  const [op, ...a] = (c.data || "").split("|");
  let toast;
  const edit = (text, rows) => tg(env, "editMessageText", {
    chat_id: chat, message_id: c.message.message_id, text, parse_mode: "HTML", reply_markup: { inline_keyboard: rows || [] } });

  if (op.startsWith("$")) toast = await money.onButton(env, s, chat, op, a, edit);
  else if (op.startsWith("#")) toast = await tuition.onButton(env, chat, op, a, edit);
  else if (op === "j") toast = await job.onButton(env, s, a, edit);
  else if (op === "sw" && (a[0] === "job" || a[0] === "money")) {
    await setS(env, a[0], s[a[0]] = s[a[0]] === "1" ? "0" : "1");
    await edit(...settingsMsg(s));
  } else toast = "এটা পুরনো রুটিনের বাটন, আর কাজ করে না।";
  return tg(env, "answerCallbackQuery", { callback_query_id: c.id, text: toast });
}

// ───────────── সেটআপ পেজ ─────────────
const page = (body, status = 200) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>হিসাব বট</title>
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
  await settings(env, true);
  const h = await tg(env, "setWebhook", { url: url.origin + "/hook", secret_token: await hookSecret(env), allowed_updates: ["message", "callback_query"] });
  if (!h.ok) return page(`<h2>❌ Webhook বসেনি</h2><p>${esc(h.description)}</p>`, 500);
  return page(`<h2>✅ সেটআপ হয়ে গেছে</h2><p>শেষ ধাপ: নিচের লিংকে গিয়ে <b>Start</b> চাপো।</p>
<p><a style="font-size:1.3rem" href="https://t.me/${me.result.username}?start=${env.SETUP_KEY}">@${me.result.username} খোলো →</a></p>
<p>এই লিংক কাউকে দিও না।</p>`);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    env = { ...env, ORIGIN: url.origin };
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
    if (url.pathname === "/print") return money.printPage(env, url);
    return page("<h2>হিসাব বট চলছে</h2>");
  },
  async scheduled(_ev, env) { await tick(env); },
};
