// 播報詞庫(固定唸稿)+voiceKey——烤製與 runtime 共用(人聲鐵律)。
export function voiceKey(text) {
  let h = 0x811c9dc5;
  const s = String(text).replace(/\s+/g, "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export const PHRASES = [
  "歡迎來到袋棍球場!比賽開始!",
  "漂亮的射門!進球!",
  "被進了一球,穩住!",
  "被擋下來了!",
  "守住了!好撲救!",
  "輪到阿福射門,守住球門!",
  "最後一球,加油!",
  "終場!比賽結束!",,
  "挑射過頂!球飛過守門員頭上!",
  "往上一撲,接住了!",
];
