# রুটিন বট: সেটআপ (শুধু ব্রাউজার লাগবে)

## GitHub-এর সাথে যুক্ত থাকলে
প্রতি push-এ নিজে deploy হয়। ডাটাবেস আর Cron `wrangler.toml` থেকে বসে যায়, তাই নিচের ধাপ ২, ৩ আর Bindings/Cron লাগবে না।
শুধু ধাপ ১, ধাপ ৪-এর দুইটা Secret, আর ধাপ ৫ করতে হবে।

## ১. Telegram বট
1. Telegram-এ **@BotFather** খুলে `/newbot` লেখো, নাম দাও।
2. যে token দেবে সেটা কপি করে রাখো। কাউকে দিও না, চ্যাটেও না।

## ২. ডাটাবেস
[dash.cloudflare.com](https://dash.cloudflare.com) → **Storage & Databases → D1** → **Create Database** → নাম `routine`

## ৩. Worker
1. **Workers & Pages → Create → Worker** (Hello World) → নাম `daily-routine` → **Deploy**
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
1. ব্রাউজারে খোলো: `https://daily-routine.<তোমার-নাম>.workers.dev/setup?key=<SETUP_KEY>`
2. ✅ দেখালে নিচের লিংকে গিয়ে Telegram-এ **Start** চাপো।
3. ৫ মিনিট পর **⚙️ সেটিংস**-এ 🟢 দেখালে সব ঠিক আছে। 🔴 হলে Cron Trigger দেখো।

## বট যা পারে
- **মেকআপ:** টিউশন বাদ দিলে রুটিনের আসল ফাঁকা সময় দেখে নতুন দিন-সময় সাজেস্ট করে। নিজে সময়ও দেওয়া যায়। **🔁 মেকআপ**-এ বাকিগুলোর তালিকা থাকে।
- **মাসের হিসাব:** **🧾 মাসের হিসাব**-এ কাকে কয়দিন পড়ানো হলো, কোন তারিখে, কয়টা বাদ, কয়টা মেকআপ। পুরনো তারিখও ঠিক করা যায়। মাসের শেষ রাতে নিজে থেকেই আসে।

## পরে কোড বদলালে
নতুন `worker.js` পেস্ট করে Deploy করলেই হবে। রুটিন ডাটাবেসে থাকে, মুছবে না।

## টেস্ট
`npm test` (Node 22+)
