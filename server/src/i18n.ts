/**
 * The server's messages to players in Persian. The games send `Accept-Language: fa` when they are in Persian
 * (and `en` otherwise); the error handler then answers with these instead of the English. Keyed by the English
 * message exactly as the routes write it; messages with a number or a name in them are matched by PATTERNS.
 * Messages only admins see stay in English.
 */
import type { Request } from 'express';

const FA: Readonly<Record<string, string>> = {
  // Sign-in codes (routes/codes.ts)
  'Signing in by text message is off for now. Use your username and password.': 'ورود با پیامک فعلاً خاموش است. با نام کاربری و رمز عبورت وارد شو.',
  'Enter a valid mobile number, like 0912 345 6789.': 'یک شماره موبایل درست وارد کن، مثل ۰۹۱۲ ۳۴۵ ۶۷۸۹.',
  'Codes by text message go to Iranian mobile numbers only.': 'کد پیامکی فقط به شماره‌های موبایل ایرانی فرستاده می‌شود.',
  'Codes by text message go to Iranian mobile numbers only. Sign in with Google instead.':
    'کد پیامکی فقط به شماره‌های موبایل ایرانی فرستاده می‌شود. به‌جایش با Google وارد شو.',
  'Too many codes for this number. Try again in an hour.': 'برای این شماره کد زیادی خواسته شده. یک ساعت دیگر دوباره امتحان کن.',
  'Too many codes for this number today. Try again tomorrow.': 'امروز برای این شماره کد زیادی خواسته شده. فردا دوباره امتحان کن.',
  "Text messages can't be sent right now. Try again tomorrow.": 'فعلاً امکان فرستادن پیامک نیست. فردا دوباره امتحان کن.',
  "Text messages can't be sent right now. Sign in with Google, or try again tomorrow.": 'فعلاً امکان فرستادن پیامک نیست. با Google وارد شو یا فردا دوباره امتحان کن.',
  "Couldn't send the text message. Try again in a moment.": 'پیامک فرستاده نشد. کمی بعد دوباره امتحان کن.',
  'Enter the 6-digit code.': 'کد ۶ رقمی را وارد کن.',
  'That code was already used. Ask for a new one.': 'این کد قبلاً استفاده شده. یک کد تازه بخواه.',
  'That code has expired. Ask for a new one.': 'این کد منقضی شده. یک کد تازه بخواه.',
  'Too many wrong tries. Ask for a new code.': 'تعداد تلاش‌های اشتباه زیاد شد. یک کد تازه بخواه.',
  "That code isn't right. Check it and try again.": 'این کد درست نیست. دوباره نگاهش کن و امتحان کن.',
  'Pick a username for your new account.': 'برای حساب تازه‌ات یک نام کاربری انتخاب کن.',
  'Usernames are 3 to 20 letters, digits or underscores.': 'نام کاربری باید ۳ تا ۲۰ حرف انگلیسی، عدد یا _ باشد.',
  'That username is taken. Try another one.': 'این نام کاربری قبلاً گرفته شده. یکی دیگر امتحان کن.',
  'That username was just taken. Ask for a new code and pick another one.': 'این نام کاربری همین الان گرفته شد. یک کد تازه بخواه و نام دیگری انتخاب کن.',

  // Google (google.ts, routes/google.ts)
  "Signing in with Google isn't available yet.": 'ورود با Google هنوز فعال نشده.',
  "Google didn't confirm the sign-in. Try again.": 'Google ورودت را تأیید نکرد. دوباره امتحان کن.',
  "Couldn't reach Google. Try again in a moment.": 'به Google وصل نشدیم. کمی بعد دوباره امتحان کن.',
  'Your Google account has no verified email address.': 'حساب Google تو ایمیل تأییدشده ندارد.',
  'That Google sign-in has expired. Sign in with Google again.': 'مهلت ورود با Google تمام شد. دوباره با Google وارد شو.',
  "That Google account's email address belongs to another account.": 'ایمیل این حساب Google مال حساب دیگری است.',
  'That email address has an account with a password. Sign in with your username and password.': 'این ایمیل حسابی با رمز عبور دارد. با نام کاربری و رمز عبورت وارد شو.',

  // Accounts (routes/public.ts, routes/account.ts, auth.ts, gate.ts)
  'This account has been suspended.': 'این حساب مسدود شده است.',
  'Wrong username or password.': 'نام کاربری یا رمز عبور اشتباه است.',
  "There's no account with that username.": 'حسابی با این نام کاربری نیست.',
  'Your current password is wrong.': 'رمز عبور فعلی‌ات اشتباه است.',
  'Sign in first.': 'اول وارد حسابت شو.',
  'Your session has expired. Sign in again.': 'زمان ورودت تمام شده. دوباره وارد شو.',
  'The games are not open to everyone yet: sign in to the admin panel first.': 'بازی‌ها هنوز برای همه باز نشده‌اند؛ اول وارد پنل مدیریت شو.',

  // Matchday (routes/public.ts)
  'Pick one of the clubs in the game.': 'یکی از باشگاه‌های بازی را انتخاب کن.',
  'Pick your club first.': 'اول باشگاهت را انتخاب کن.',
  "That level isn't available.": 'این مرحله در دسترس نیست.',
  "That player isn't here.": 'این بازیکن پیدا نشد.',

  // Challenges between players (routes/race-challenges.ts)
  "That challenge isn't here.": 'این چالش پیدا نشد.',
  "There's no player with that name.": 'بازیکنی با این نام نیست.',
  "You can't challenge yourself.": 'نمی‌شود خودت را به چالش بکشی.',
  'Drive this level while signed in first: your best there is the distance to beat.': 'اول با حسابت در این مرحله رانندگی کن: رکوردت در آن‌جا فاصله‌ای است که حریف باید از آن جلو بزند.',
  'You two already have a challenge going. Finish that one first.': 'شما دو نفر همین حالا یک چالش در جریان دارید. اول آن را تمام کنید.',
  'You have too many challenges going. Wait for some to finish.': 'چالش‌های در جریانت زیاد است. صبر کن چندتایشان تمام شوند.',
  "This challenge isn't open anymore.": 'این چالش دیگر باز نیست.',
  'Run not found.': 'این دور بازی پیدا نشد.',
  'This run has already been sent.': 'نتیجه‌ی این دور قبلاً فرستاده شده.',
  "These moves don't match this run's board, so the result can't be counted.": 'این حرکت‌ها با صفحه‌ی این دور جور نیست، برای همین نتیجه حساب نمی‌شود.',
  'Season not found.': 'این فصل پیدا نشد.',

  // Road Atlas (routes/race.ts, routes/race-levels.ts)
  'Your progress was saved from another device first.': 'پیشرفتت پیش‌تر از یک دستگاه دیگر ذخیره شده بود.',
  'Pick one of the cars in the game.': 'یکی از ماشین‌های بازی را انتخاب کن.',
  "That distance isn't possible in the time the run took, so it can't be counted.": 'این مسافت در زمان این دور ممکن نیست، برای همین حساب نمی‌شود.',
  'Level not found.': 'این مرحله پیدا نشد.',
  'Level names are 3 to 32 letters, digits or spaces.': 'اسم مرحله باید ۳ تا ۳۲ حرف، عدد یا فاصله باشد.',
  "Pick one of the game's places for the level.": 'برای مرحله یکی از مکان‌های بازی را انتخاب کن.',
  "It's your own level: it's open for you already.": 'این مرحله‌ی خودت است و از قبل برایت باز است.',
  "You can't rate your own level.": 'نمی‌توانی به مرحله‌ی خودت امتیاز بدهی.',
  'Finish a run on this level first, then rate it.': 'اول یک بار این مرحله را تا آخر برو، بعد امتیاز بده.',
  'An admin has stopped you from making levels.': 'مدیر بازی اجازه‌ی ساختن مرحله را از تو گرفته است.',
  "An admin gave this level its name, so you can't change it.": 'اسم این مرحله را مدیر بازی گذاشته، برای همین نمی‌توانی عوضش کنی.',
  "An admin unpublished this level, so you can't list it.": 'مدیر بازی این مرحله را از فهرست برداشته، برای همین نمی‌توانی دوباره آن را در فهرست بگذاری.',
  "An admin approved this level with its name, so you can't change it.": 'مدیر بازی این مرحله را با همین اسم تأیید کرده، برای همین نمی‌توانی عوضش کنی.',
  "An admin didn't approve this level, so you can't list it.": 'مدیر بازی این مرحله را تأیید نکرده، برای همین نمی‌توانی آن را در فهرست بگذاری.',
  "You can't report your own level.": 'نمی‌توانی مرحله‌ی خودت را گزارش کنی.',
  "Say what's inappropriate in a few words.": 'در چند کلمه بگو چه چیزی نامناسب است.',

  // Bug reports (routes/race-reports.ts)
  'Say what went wrong in a few words.': 'در چند کلمه بگو چه مشکلی پیش آمده.',

  // Coin store (routes/race-store.ts)
  'Unknown coin pack.': 'این بسته‌ی سکه ناشناخته است.',
  "Purchases from this store can't be checked right now.": 'فعلاً نمی‌شود خریدهای این فروشگاه را بررسی کرد.',
  'This purchase was already added to another account.': 'این خرید قبلاً به حساب دیگری اضافه شده است.',
  'Too many purchases the store turned down. Try again tomorrow.': 'فروشگاه خریدهای زیادی را رد کرد. فردا دوباره امتحان کن.',
  "The store didn't confirm this purchase.": 'فروشگاه این خرید را تأیید نکرد.',
  "The store's answer was incomplete. Try again later; your purchase is safe.": 'جواب فروشگاه کامل نبود. بعداً دوباره امتحان کن؛ خریدت محفوظ است.',
  'This purchase was made for another account.': 'این خرید برای حساب دیگری انجام شده است.',

  // Any request (app.ts)
  'Not found.': 'پیدا نشد.',
  'Something went wrong on the server. Try again.': 'مشکلی در سرور پیش آمد. دوباره امتحان کن.',
};

/** Western digits as Persian ones, with Persian separators in lists (،) and thousands (٬). */
const persianNumbers = (s: string): string =>
  s
    .replace(/(\d),(\d)/g, '$1٬$2')
    .replace(/, /g, '، ')
    .replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

/** Messages with numbers or names in them: the English, and the Persian made from its parts. */
const PATTERNS: readonly [RegExp, (...parts: string[]) => string][] = [
  // validate.ts's checks of the sign-in form
  [/^Username is required\.$/, () => 'نام کاربری را وارد کن.'],
  [/^Password is required\.$/, () => 'رمز عبور را وارد کن.'],
  [/^Current password is required\.$/, () => 'رمز عبور فعلی‌ات را وارد کن.'],
  [/^Password must be at least (\d+) characters\.$/, (n) => `رمز عبور باید دست‌کم ${persianNumbers(n)} حرف باشد.`],
  [/^A code was just sent\. You can ask for another one in (\d+) s\.$/, (s) => `همین الان یک کد فرستادیم. تا ${persianNumbers(s)} ثانیه‌ی دیگر می‌توانی کد تازه بخواهی.`],
  [/^Too many requests\. Try again in (\d+) s\.$/, (s) => `درخواست‌ها زیاد شد. تا ${persianNumbers(s)} ثانیه‌ی دیگر دوباره امتحان کن.`],
  [/^The price must be one of: ([\d, ]+) coins\.$/, (list) => `قیمت باید یکی از این‌ها باشد: ${persianNumbers(list)} سکه.`],
  [/^You can have (\d+) levels at most\. Hide or remove one first\.$/, (n) => `حداکثر ${persianNumbers(n)} مرحله می‌توانی داشته باشی. اول یکی را پنهان یا حذف کن.`],
  [/^You can make (\d+) levels a day\. Come back tomorrow!$/, (n) => `روزی ${persianNumbers(n)} مرحله می‌توانی بسازی. فردا دوباره بیا!`],
  [/^Say it in (\d+) letters or fewer\.$/, (n) => `آن را در حداکثر ${persianNumbers(n)} حرف بنویس.`],
  [/^The price of “(.+)” is now ([\d,]+) coins\.$/s, (name, price) => `قیمت «${name}» حالا ${persianNumbers(price)} سکه است.`],
  [/^You need ([\d,]+) coins; your account has ([\d,]+)\.$/, (need, have) => `${persianNumbers(need)} سکه لازم داری؛ در حسابت ${persianNumbers(have)} سکه هست.`],
  [/^.+ Try again in a moment; your purchase is safe\.$/s, () => 'فروشگاه فعلاً جواب نمی‌دهد. کمی بعد دوباره امتحان کن؛ خریدت محفوظ است.'],
];

/** Whether a request asks for Persian (the games say so with Accept-Language). */
export const wantsPersian = (req: Request): boolean => req.acceptsLanguages('en', 'fa') === 'fa';

/** A message to a player in Persian, or the English when there is no translation. */
export function toPersian(message: string): string {
  const exact = FA[message];
  if (exact) return exact;
  for (const [re, make] of PATTERNS) {
    const m = re.exec(message);
    if (m) return make(...m.slice(1));
  }
  return message;
}

/** The message in the language the request asks for. */
export const localized = (req: Request, message: string): string => (wantsPersian(req) ? toPersian(message) : message);

/** For tests. */
export const PERSIAN_MESSAGES = FA;
