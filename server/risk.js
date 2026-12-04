/* IRX — the hard rule, enforced on the server as well as in the dashboard:
   in wartime no message is sent for weapons or any other dangerous or
   suspicious goods, and the file waits for the manager to decide. */

const PATTERN = /(اسلحه|سلاح|جنگ‌افزار|مهمات|فشنگ|پوکه|منفجره|تی‌ان‌تی|آردی‌ایکس|موشک|راکت|پهپاد|بمب|مین|نارنجک|مسلسل|کلاش|کلت|تفنگ|گلوله|خمپاره|رادیواکتیو|اورانیوم|پلوتونیوم|هسته‌ای|شیمیایی|پیش‌ساز|پیش ساز|مخدر|تریاک|هروئین|شیشه|کوکائین|قاچاق|weapon|ammunition|explosive|missile|drone|rocket|rifle|pistol|tnt|rdx|cbrn|radioactive|uranium|plutonium|nerve agent|chemical weapon|narcotic|opium|heroin|methamphetamine|trafficking)/i;

function isRisky(text) {
  if (Array.isArray(text)) return text.some(isRisky);
  return PATTERN.test(String(text == null ? "" : text));
}

module.exports = { isRisky: isRisky };
