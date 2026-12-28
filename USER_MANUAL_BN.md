# RelayDesk — সম্পূর্ণ ইউজার ম্যানুয়াল ও পরিচালনা গাইড (বাংলা)

এই গাইডে **RelayDesk** মাল্টি-চ্যানেল সোশ্যাল মিডিয়া চ্যাট ম্যানেজমেন্ট, CRM, AI অ্যাসিস্ট্যান্ট এবং ই-কমার্স পেমেন্ট প্ল্যাটফর্ম ব্যবহার, সেটআপ ও লাইভ করার সম্পূর্ণ নিয়ম সহজ বাংলায় দেওয়া হয়েছে।

---

## ১. প্রজেক্ট পরিচিতি

**RelayDesk** একটি আধুনিক ফুল-স্ট্যাক SaaS প্ল্যাটফর্ম, যার মাধ্যমে একটি ড্যাশবোর্ড থেকেই একাধিক চ্যানেলের গ্রাহক মেসেজ, অর্ডার, পেমেন্ট ও AI অটো-রিপ্লাই পরিচালনা করা যায়।

**প্রজেক্ট কাঠামো:**
- **Frontend (`frontend/`):** React + Vite + TypeScript + Tailwind CSS (পোর্ট `3000`)
- **Backend (`backend/`):** Node.js + Express + Socket.IO + MongoDB/Mongoose (পোর্ট `4000`)

**মূল বৈশিষ্ট্যসমূহ:**
- ইউনিফাইড ইনবক্স (Facebook Messenger, Telegram ও Live Chat Widget)
- AI অ্যাসিস্ট্যান্ট ও AI Brain (বাংলা, Banglish ও ইংরেজি প্রশ্নে স্মার্ট রিপ্লাই)
- ই-কমার্স ক্যাটালগ, অর্ডার ম্যানেজমেন্ট ও পেমেন্ট হিস্ট্রি
- ডায়নামিক অনলাইন পেমেন্ট লিংক ও SSLCommerz পেমেন্ট গেটওয়ে ইন্টিগ্রেশন
- রোল-ভিত্তিক টিম অ্যাক্সেস (RBAC), 2FA নিরাপত্তা এবং SMTP ইমেইল সাপোর্ট
- দুই-মুখী ডোমেইন/অরিজিন ক্রস-চেক এবং লাইভ ডাটাবেজ কানেকশন মনিটরিং

---

## ২. প্রথমবার অ্যাকাউন্ট সেটআপ ও লগইন

1. **প্রাথমিক অ্যাডমিন সেটআপ:** প্রথমবার অ্যাপ ওপেন করলে অ্যাডমিন নাম, ইমেইল, কোম্পানির নাম ও শক্তিশালী পাসওয়ার্ড দিয়ে মূল অ্যাডমিন অ্যাকাউন্ট তৈরি করুন।
2. **লগইন ও রেজিস্ট্রেশন:** অ্যাডমিন সেটআপ হয়ে গেলে সাধারণ লগইন ফর্ম দিয়ে সাইন ইন করা যাবে।
3. **পাসওয়ার্ড রিসেট:** `Forgot Password` অপশন ব্যবহার করলে ইমেইলে রিসেট লিংক যাবে (এর জন্য `Settings` বা backend `.env`-এ SMTP অথবা Resend কনফিগার করা থাকতে হবে)।
4. **টু-ফ্যাক্টর অথেন্টিকেশন (2FA):** `Settings` প্যানেল থেকে 2FA চালু করে অ্যাকাউন্ট আরও সুরক্ষিত করতে পারবেন।

---

## ৩. ড্যাশবোর্ডের সকল মডিউল ব্যবহারের নিয়ম

বাম পাশের সাইডবার থেকে নিচের প্রতিটি মডিউল ব্যবহার করা যাবে:

### ক. Overview (ড্যাশবোর্ড)
- মোট মেসেজ, সক্রিয় কনভারসেশন, কন্টাক্ট, অর্ডার ও রেসপন্স স্ট্যাটাস এক নজরে দেখা যায়।

### খ. Unified Inbox (একীভূত ইনবক্স)
- সকল কানেক্টেড চ্যানেল (Messenger, Telegram ইত্যাদি) থেকে আসা মেসেজ এখানে রিয়েল-টাইমে দেখা যায়।
- এজেন্ট হিসেবে সরাসরি রিপ্লাই দেওয়া, কনভারসেশন স্ট্যাটাস পরিবর্তন করা ও এজেন্ট অ্যাসাইন করা যায়।
- গ্রাহক অনলাইনে পেমেন্ট করতে চাইলে ইনবক্স থেকেই **Payment Link** পাঠাতে পারবেন।

### গ. Channels (চ্যানেল সংযোগ)
- **Facebook Messenger:** Meta App ID, Page ID, Verify Token, App Secret ও Page Access Token যুক্ত করে Messenger কানেক্ট করুন।
- **Telegram:** Bot Token, Bot Username ও Webhook Secret যুক্ত করে Telegram বট চালু করুন (লোকাল ডেভেলপমেন্টে polling মোড এবং লাইভে webhook মোড ব্যবহার করুন)।

### ঘ. CRM Contacts (কন্টাক্ট তালিকা)
- গ্রাহকদের নাম, মোবাইল নম্বর, ইমেইল, চ্যানেল আইডেন্টিটি ও কাস্টম ফিল্ড সংরক্ষণ এবং সার্চ করা যায়।
- AI অ্যাসিস্ট্যান্ট চ্যাট থেকে স্বয়ংক্রিয়ভাবে গ্রাহকের নাম, নম্বর ও ইমেইল সংগ্রহ করে এখানে আপডেট করে।

### ঙ. AI Assistant ও AI Brain
- **Auto-Reply:** Gemini AI ব্যবহার করে গ্রাহকের মেসেজে স্বয়ংক্রিয় ও স্বাভাবিক রিপ্লাই চালু বা বন্ধ করা যায়।
- **AI Knowledge & Brain:** আপনার ব্যবসার নিয়ম, ডেলিভারি চার্জ, অফার ও প্রশ্নের উত্তর যোগ করুন।
- **User Profiles:** গ্রাহকদের সংরক্ষিত তথ্য দেখে দ্রুত সাপোর্ট দেওয়া যায়।
- **অর্ডার/পেমেন্ট লিংক ডিটেকশন:** গ্রাহক বাংলা, Banglish বা ইংরেজিতে পণ্যের পরিমাণ (যেমন: "২টা লাগবে", "2 pcs") বললে AI সেটি বুঝে সঠিক মোট মূল্য হিসাব করে পেমেন্ট লিংক তৈরি করতে সাহায্য করে।

### চ. Ecommerce (ই-কমার্স ও পেমেন্ট)
- **Products:** পণ্যের নাম, ছবি, দাম, অফার প্রাইস (`salePrice`), স্টক ও বিবরণ যোগ বা আপডেট করুন।
- **Orders:** গ্রাহকের কনফার্মড অর্ডার তালিকা, ডেলিভারি ঠিকানা, পেমেন্ট স্ট্যাটাস ও অর্ডার স্ট্যাটাস দেখা যায়।
- **Payment History:** সকল সফল পেমেন্ট লেনদেনের বিস্তারিত রেকর্ড সংরক্ষিত থাকে।
- **Payment Gateways:** SSLCommerz (Sandbox বা Live) Store ID, Store Password ও কনফিগারেশন সেট করুন।

### ছ. Analytics (রিপোর্ট ও বিশ্লেষণ)
- চ্যানেল অনুযায়ী মেসেজ ট্রেন্ড, এজেন্ট পারফরম্যান্স ও রেসপন্স মেট্রিক্স গ্রাফ আকারে দেখা যায়।

### জ. Team & Agents (টিম পরিচালনা)
- নতুন এজেন্ট বা ম্যানেজার যোগ করা, টিম তৈরি করা ও রোল অনুযায়ী অনুমতি (`Permissions`) নির্ধারণ করা যায়।

### ঝ. Live Chat Widget (ওয়েবসাইট চ্যাট উইজেট)
- আপনার ওয়েবসাইটে লাইভ চ্যাট উইজেট বসাতে উইজেটের রঙ, নাম ও এমবেড কোড এখান থেকে কাস্টমাইজ করুন।

### ঞ. Billing & Plans (প্ল্যান ও বিলিং)
- ওয়ার্কস্পেসের সাবস্ক্রিপশন প্ল্যান, ফিচার লিমিট ও ইনভয়েস হিস্ট্রি দেখুন।

### ট. Settings (সেটিংস ও নিরাপত্তা)
- **Users & Roles:** ইউজার ও রোল পারমিশন পরিচালনা।
- **SMTP Email:** পাসওয়ার্ড রিসেট ও নোটিফিকেশন ইমেইল সেটআপ।
- **Two-Factor Auth (2FA):** বাড়তি লগইন নিরাপত্তা।
- **API Keys & Webhooks:** বাহ্যিক সিস্টেমে ইভেন্ট পাঠাতে আউটবাউন্ড ওয়েবহুক ও API কি ব্যবস্থাপনা।
- **Active Sessions:** লগইন থাকা ডিভাইস দেখে প্রয়োজনে রিমোট সাইন আউট করুন।

---

## ৪. অনলাইন পেমেন্ট লিংক ও SSLCommerz ফ্লো

গ্রাহক ইনবক্সে অনলাইন পেমেন্ট করতে চাইলে নিচের ধাপে পুরো প্রক্রিয়া সম্পন্ন হয়:

1. **পণ্যের পরিমাণ নির্ধারণ:** গ্রাহক ইনবক্সে পণ্যের পরিমাণ উল্লেখ করলে (যেমন: ২টা বা ৩টা) বর্তমান দাম (অথবা সক্রিয় `salePrice`), পরিমাণ ও ডেলিভারি চার্জ অনুযায়ী সার্ভার নিজেই সঠিক মোট টাকা হিসাব করে।
2. **নিরাপদ পেমেন্ট লিংক তৈরি:** ইউনিক টোকেনসহ একটি চেকআউট লিংক (`?pay_token=...`) তৈরি হয়ে গ্রাহকের ইনবক্সে যায়।
   - *গুরুত্বপূর্ণ:* লাইভ বা পাবলিক লিংক পেতে Settings-এ `appPublicUrl` অথবা `backend/.env`-এ `APP_PUBLIC_URL` সেট করুন।
3. **পাবলিক চেকআউট পেজ:** গ্রাহক লিংক ওপেন করে নাম, মোবাইল নম্বর, শহর, ডেলিভারি ঠিকানা ও পেমেন্ট মেথড নির্বাচন করে **Pay via SSLCommerz** বাটনে ক্লিক করবেন।
4. **স্বয়ংক্রিয় পোস্টকোড হ্যান্ডলিং:** ঠিকানায় পোস্টকোড থাকলে সেটি নেওয়া হয়, না থাকলে ডিফল্ট `1000` ব্যবহার করে SSLCommerz-এ পাঠানো হয়।
5. **পেমেন্ট সম্পন্ন ও নিশ্চিতকরণ:**
   - পেমেন্ট সফল হলে গ্রাহককে একটি **Payment Successful!** মোডাল (অর্ডার আইডি কপি করার বাটনসহ) দেখানো হয়।
   - একই সাথে অর্ডারটি **Orders** তালিকায় (`Confirmed` / `Paid`) যুক্ত হয়, **Payment History**-তে রেকর্ড হয়, পণ্যের স্টক কমে এবং ইনবক্সে রসিদ মেসেজ পাঠানো হয়।
   - একই পেমেন্ট লিংক দ্বিতীয়বার ব্যবহার করা যায় না (`409` প্রোটেকশন)।

---

## ৫. লোকাল কম্পিউটারে চালানোর নিয়ম

### ধাপ ১: এনভায়রনমেন্ট ফাইল তৈরি
- **Backend:** `backend/.env.example` কপি করে `backend/.env` তৈরি করুন এবং নিচের তথ্য দিন:
  ```env
  NODE_ENV=development
  PORT=4000
  APP_URL=http://localhost:3000
  APP_PUBLIC_URL=http://localhost:3000
  CORS_ORIGIN=http://localhost:3000
  ALLOWED_ORIGINS=http://localhost:3000
  MONGODB_URI=mongodb://127.0.0.1:27017/relaydesk
  REQUIRE_MONGODB=true
  AUTH_TOKEN_SECRET=your_random_32_byte_hex_secret
  SMTP_ENCRYPTION_KEY=your_random_32_byte_hex_secret
  GEMINI_API_KEY=your_gemini_api_key
  ```
- **Frontend:** `frontend/.env.development.example` কপি করে `frontend/.env.development.local` তৈরি করুন।
  - কোনো গোপন API key বা ডাটাবেজ পাসওয়ার্ড কখনোই `VITE_*` ফাইলে রাখবেন না।

### ধাপ ২: ডিপেন্ডেন্সি ইনস্টল ও রান
প্রজেক্টের মূল ফোল্ডারে টার্মিনাল খুলে চালান:
```bash
npm install
npm run dev
```
- **Frontend:** `http://localhost:3000`
- **Backend Health Check:** `http://localhost:4000/api/health`

### প্রোডাকশন বিল্ড ও চেক:
```bash
npm run lint
npm run build
npm start
```

---

## ৬. লাইভ ডিপ্লয়মেন্ট গাইড

### ক. Webuzo প্যানেলে Backend লাইভ করার নিয়ম
1. একটি API সাবডোমেইন তৈরি করুন (যেমন: `api.yourdomain.com`) এবং **Let's Encrypt SSL** চালু করুন।
2. Webuzo থেকে **Node.js 20 LTS** (বা 22 LTS) ইনস্টল করুন।
3. `node_modules` বাদ দিয়ে শুধু `backend/` ফোল্ডারের ফাইলগুলো সার্ভারে আপলোড করুন (যেমন: `/home/username/relaydesk-backend`)।
4. `backend/.env` ফাইলে প্রোডাকশন মান সেট করুন:
   - `NODE_ENV=production`
   - `MONGODB_URI=mongodb+srv://...` (MongoDB Atlas-এ সার্ভার IP বা `0.0.0.0/0` allow করুন)
   - `REQUIRE_MONGODB=true`
   - `AUTH_TOKEN_SECRET` ও `SMTP_ENCRYPTION_KEY` (দুটিই শক্তিশালী র‍্যান্ডম স্ট্রিং)
   - `APP_URL`, `APP_PUBLIC_URL`, `CORS_ORIGIN`, `ALLOWED_ORIGINS` = `https://yourdomain.com`
   - `STRICT_ORIGIN_CHECK=true`
   - `NGROK_AUTOSTART=false`
5. টার্মিনালে backend ফোল্ডারে গিয়ে রান করুন:
   ```bash
   npm install
   npm run build
   ```
6. **Application Manager → Add Application**:
   - **Application Type:** `Node.js`
   - **Domain:** `api.yourdomain.com`
   - **App Directory:** `/home/username/relaydesk-backend`
   - **Startup File / Command:** `dist/server.js` (বা `npm start`)
7. ব্রাউজারে `https://api.yourdomain.com/api/health` ওপেন করে নিশ্চিত করুন `status: "ok"` এবং `database.connected: true`।

### খ. Vercel-এ Backend ডিপ্লয় করার নিয়ম
প্রজেক্টে আগে থেকেই `backend/vercel.json` ও `backend/api/index.ts` প্রস্তুত করা আছে।
1. Vercel-এ প্রজেক্ট ইমপোর্ট করার সময় **Root Directory** হিসেবে `backend` সিলেক্ট করুন।
2. **Environment Variables** সেকশনে `MONGODB_URI`, `REQUIRE_MONGODB=true`, `AUTH_TOKEN_SECRET`, `SMTP_ENCRYPTION_KEY`, `APP_URL`, `APP_PUBLIC_URL`, `CORS_ORIGIN`, `ALLOWED_ORIGINS` ও `STRICT_ORIGIN_CHECK=true` যোগ করুন।
3. Deploy করুন (Vercel-এ `ngrok` এবং ব্যাকগ্রাউন্ড পোলিং স্বয়ংক্রিয়ভাবে বন্ধ থাকে)।

### গ. Frontend লাইভ করার নিয়ম
`frontend/.env.production.example` অনুযায়ী আপনার হোস্টিং প্ল্যাটফর্মে নিচের ভ্যারিয়েবলগুলো সেট করে `npm --prefix frontend run build` করুন:
```env
VITE_APP_NAME=RelayDesk
VITE_APP_ENV=production
VITE_APP_PUBLIC_URL=https://yourdomain.com
VITE_API_BASE_URL=https://api.yourdomain.com/api/v1
VITE_SERVER_ORIGIN=https://api.yourdomain.com
VITE_WS_URL=https://api.yourdomain.com
VITE_HEALTH_CHECK_URL=https://api.yourdomain.com/api/health
VITE_TRUSTED_BACKEND_ORIGINS=https://api.yourdomain.com
VITE_REQUIRE_DB_CONNECTION=true
VITE_REQUIRE_ORIGIN_VERIFICATION=true
VITE_ENABLE_DEBUG_LOGS=false
```

---

## ৭. নিরাপত্তা ও দুই-মুখী ডোমেইন ক্রস-চেক

- **Backend সুরক্ষা:**
  - `CORS_ORIGIN` / `ALLOWED_ORIGINS`: শুধুমাত্র অনুমোদিত ফ্রন্টএন্ড ডোমেইন API ডাটা পাবে।
  - `BLOCKED_ORIGINS` / `DENIED_ORIGINS`: এখানে কোনো ডোমেইন (যেমন: `evil.com`, `https://blocked.com`, `*.spam.com`) থাকলে সেটি allowlist-এ থাকলেও কখনো ডাটা পাবে না (`403` ব্লক হবে)।
  - `STRICT_ORIGIN_CHECK=true`: ভেরিফাইড `Origin` / `Referer` / `X-Frontend-Origin` ছাড়া API রিকোয়েস্ট ব্লক করবে।
  - `ENFORCE_ENV_ALLOWLIST=true`: শুধুমাত্র `.env`-এ তালিকাভুক্ত ডোমেইনই অনুমোদিত হবে।
  - SSLCommerz কলব্যাক ও `/webhooks/*` আলাদাভাবে সার্ভার-সাইডে ভেরিফাই হয়।
- **Frontend সুরক্ষা:**
  - প্রতিটি রিকোয়েস্টে `X-Frontend-Origin` পাঠানো হয়।
  - ব্যাকএন্ড রেসপন্সে `X-Backend-Origin-Verified: true` এবং সঠিক `X-Authorized-Origin` না মিললে ফ্রন্টএন্ড কোনো ডাটা গ্রহণ করে না।
  - `VITE_TRUSTED_BACKEND_ORIGINS`-এর বাইরের কোনো ব্যাকএন্ড URL থেকে ডাটা ব্লক করা হয়।

---

## ৮. API হেলথ চেক এন্ডপয়েন্টসমূহ

| এন্ডপয়েন্ট | উদ্দেশ্য |
| --- | --- |
| `GET /health` | ব্যাকএন্ড স্ট্যাটাস ও ডাটাবেজ কানেকশন |
| `GET /api/health` | ফ্রন্টএন্ড গেট ও মনিটরিং হেলথ চেক |
| `GET /api/v1/health` | API v1 হেলথ চেক |
| `GET /api/health/ready` | রেডিনেস চেক (ডাটাবেজ কানেক্ট না থাকলে `503`) |

---

## ৯. সাধারণ সমস্যা ও সমাধান (FAQ)

- **ফ্রন্টএন্ডে "Database Not Connected / Connection Error" দেখাচ্ছে:**
  - `backend/.env`-এ সঠিক `MONGODB_URI` বসান ও ব্যাকএন্ড রিস্টার্ট করুন। ডাটাবেজ কানেক্ট হলে প্রতি ৫ সেকেন্ডে অটো-চেক হয়ে এরর নিজে থেকেই চলে যাবে (অথবা **Retry Connection** চাপুন)।
- **"Frontend Domain Not Authorized / Domain Blocked by Backend" দেখাচ্ছে:**
  - আপনার লাইভ ফ্রন্টএন্ড URL-টি ব্যাকএন্ডের `CORS_ORIGIN` ও `ALLOWED_ORIGINS`-এ আছে কিনা এবং `BLOCKED_ORIGINS`-এ নেই কিনা তা নিশ্চিত করুন।
- **Webuzo-তে `502 Bad Gateway` আসছে:**
  - SSH দিয়ে `npm run build` চালানো হয়েছে কিনা, `PORT` ঠিক আছে কিনা এবং `MONGODB_URI` সঠিক কিনা Node.js app log-এ চেক করুন।
- **পেমেন্ট লিংকে `localhost` আসছে:**
  - Settings প্যানেল বা `backend/.env`-এ `APP_PUBLIC_URL`-এ আপনার লাইভ ডোমেইন (`https://yourdomain.com`) সেট করুন।
- **পাসওয়ার্ড রিসেট ইমেইল যাচ্ছে না:**
  - `Settings → SMTP Email` অথবা `backend/.env`-এ SMTP / Resend তথ্য ঠিকমতো সেট করে টেস্ট ইমেইল পাঠিয়ে চেক করুন।

---

**নিরাপত্তা টিপস:** কখনোই `.env` ফাইল, `MONGODB_URI`, `AUTH_TOKEN_SECRET`, `SMTP_ENCRYPTION_KEY`, `GEMINI_API_KEY` বা SSLCommerz Store Password GitHub-এ আপলোড বা কারো সাথে শেয়ার করবেন না।
