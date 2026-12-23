# রুটিন বট: সেটআপ (শুধু ব্রাউজার লাগবে)

## ১. Telegram বট
1. Telegram-এ **@BotFather** খুলে `/newbot` লেখো, নাম দাও।
2. যে token দেবে সেটা কপি করে রাখো। কাউকে দিও না, চ্যাটেও না।

## ২. ডাটাবেস
[dash.cloudflare.com](https://dash.cloudflare.com) → **Storage & Databases → D1** → **Create Database** → নাম `routine`

## ৩. Worker
1. **Workers & Pages → Create → Worker** (Hello World) → নাম `routine-bot` → **Deploy**
2. **Edit code** → পুরনো সব কোড মুছে `worker.js`-এর পুরোটা পেস্ট → **Deploy**

## ৪. সংযোগ (Worker-এর পেজে)
| কোথায় | কী |
|---|---|
| **Bindings** → Add → D1 database | Variable name: `DB`, database: `routine` |
| **Settings → Variables and Secrets** → Add → Secret | `BOT_TOKEN` = BotFather-এর token |
| একই জায়গায় আরেকটা Secret | `SETUP_KEY` = নিজের বানানো পাসওয়ার্ড (১২–৬৪ অক্ষর, শুধু ইংরেজি অক্ষর, সংখ্যা, `_`, `-`) |
| **Settings → Triggers → Cron Triggers** → Add | `* * * * *` (প্রতি মিনিট) |

সবশেষে **Deploy** চাপো।

## ৫. চালু
1. ব্রাউজারে খোলো: `https://routine-bot.<তোমার-নাম>.workers.dev/setup?key=<SETUP_KEY>`
2. ✅ দেখালে নিচের লিংকে গিয়ে Telegram-এ **Start** চাপো।
3. ৫ মিনিট পর **⚙️ সেটিংস**-এ 🟢 দেখালে সব ঠিক আছে। 🔴 হলে Cron Trigger দেখো।

## পরে কোড বদলালে
নতুন `worker.js` পেস্ট করে Deploy করলেই হবে। রুটিন ডাটাবেসে থাকে, মুছবে না।

## টেস্ট
`npm test` (Node 22+)
