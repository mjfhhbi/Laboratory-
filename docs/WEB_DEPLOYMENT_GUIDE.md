# راهنمای استقرار وب عمومی FoodSci AI (HTTPS + PWA موبایل)

این مستند مراحل فنی استقرار نسخه وب **FoodSci AI** (شامل رابط کاربری React، سرور API با Express، اتصال سرورمحور به Gemini و موتور آفلاین Pyodide/SciPy + IndexedDB) را روی سرویس رایگان **Render** بر اساس کد واقعی پروژه شرح می‌دهد.

---

## ۱. پیش‌نیازهای امنیتی و معماری پیاده‌سازی‌شده

- کلید `GEMINI_API_KEY` **فقط** از `Environment Variables` سرور خوانده می‌شود و در کد کلاینت (`dist/`) یا مخزن GitHub قرار نمی‌گیرد.
- متغیر `PORT` به‌صورت خودکار از محیط سرور (`process.env.PORT`) خوانده می‌شود.
- محدودیت حافظه اجرایی روی پلن رایگان (۵۱۲ مگابایت RAM) در `startCommand` فایل `render.yaml` با `NODE_OPTIONS=--max-old-space-size=384` اعمال شده است (نه در مرحله Build، تا `vite build` با محدودیت ۳۸۴ مگابایت دچار خطای حافظه نشود).
- مسیرهای `/api/chat` و `/api/chat/stream` دارای Rate Limiter درون‌حافظه‌ای (۲۰ درخواست در دقیقه به ازای هر IP با حداکثر ۵۰۰۰ IP فعال در حافظه و استفاده از `trust proxy`، که با ریستارت سرور پاک می‌شود)، اعتبارسنجی ورودی، محدودیت حجم ۲ مگابایت، کنترل لغو/Timeout (۵۵ ثانیه) و پاک‌سازی کلید/توکن از متن خطاها هستند.
- CORS روی مسیر `/api/*` برای درخواست‌های Same-Origin، اپلیکیشن Capacitor، `RENDER_EXTERNAL_URL` و دامنه‌های HTTPS ثبت‌شده در `APP_URL` و `ALLOWED_ORIGINS` مجاز است و Originهای نامعتبر با کد `403` رد می‌شوند.
- فایل‌های باینری Pyodide در `.gitignore` قرار دارند و دستور Build در `render.yaml` اسکریپت `npm run pyodide:restore` را برای بازیابی و راستی‌آزمایی `SHA-256` آن‌ها از انتشار رسمی GitHub اجرا می‌کند. *(اجرای واقعی این Build و فراخوانی زنده مدل `gemini-4-hydrogen` در فضای ابری Render تا زمان استقرار عملی روی Render در وضعیت «تأییدنشده» است.)*

---

## ۲. متغیرهای محیطی در Render Dashboard

| متغیر | اجباری؟ | مقدار نمونه | توضیح |
|---|---|---|---|
| `NODE_ENV` | بله | `production` | در `render.yaml` تنظیم شده است (برای اجرای محلی در `.env.example` مقدار `development` است) |
| `GEMINI_API_KEY` | بله (برای چت AI) | *(کلید Google AI Studio)* | کلید مخفی سرور؛ بدون آن سرور و ابزارهای آفلاین کار می‌کنند اما `/api/chat` کد `503` برمی‌گرداند |
| `GEMINI_MODEL` | اختیاری | `gemini-4-hydrogen` | مدل پیش‌فرض سرور |
| `APP_URL` | اختیاری | `https://foodsci-ai.onrender.com` | دامنه عمومی سرویس برای CORS (علاوه بر `RENDER_EXTERNAL_URL` خودکار Render) |
| `ALLOWED_ORIGINS` | اختیاری | `https://custom.domain` | فهرست دامنه‌های HTTPS مجاز اضافی با جداکننده ویرگول |

---

## ۳. بررسی سلامت پس از استقرار

1. بررسی `GET https://<your-service>.onrender.com/api/health`: سلامت سرور وب را با `status: "ok"` و `serverStatus: "healthy"` و وضعیت آمادگی هوش مصنوعی را جداگانه با `aiReady` (`true`/`false`) و `aiStatus` (`configured`/`unconfigured`) بدون افشای کلید برمی‌گرداند.
2. بررسی `GET https://<your-service>.onrender.com/api/chat/status`: باید `aiReady: true` و `hasApiKey: true` برگردد.
3. بررسی `GET https://<your-service>.onrender.com/pyodide/pyodide-lock.json`: باید پاسخ JSON (نه HTML) دریافت شود.
4. در گوشی آیفون (Safari): آدرس HTTPS را باز کرده، از منوی Share گزینه **Add to Home Screen** را انتخاب کنید تا نسخه PWA روی صفحه اصلی نصب شود.
5. برای استفاده آفلاین و کاهش مصرف پهنای باند خروجی سرویس (که سقف مجاز و میزان مصرف آن بسته به پلن انتخابی در **Render Dashboard** مشخص می‌شود)، در تنظیمات برنامه یک بار ذخیره‌سازی آفلاین Pyodide را در مرورگر انجام دهید.
