/** Formats raw model ids into clean, authentic model names (logo carries the maker identity). */
export function formatModelName(id: string): string {
  const low = id.toLowerCase();
  if (low === "scaledown/toolcall:free") return "ScaleDown Toolcall";
  const short = (id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id)
    .replace(/(?:-free|:free)$/i, "")
    .replace(/-it$/i, "")
    .replace(/-a\d+b(?:-reasoning)?$/i, "")
    .replace(/-latest$/i, "")
    .replace(/-\d{4}$/, "");
  if (/^o[134](?:-|$)/i.test(short)) return short.toLowerCase();
  return short
    .replace(/(\d)-(\d)(?=-|$)/g, "$1.$2")
    .replace(/-v(\d)/gi, " V$1")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .replace(/^Gemini\s+/i, "Gemini ")
    .replace(/^Gpt\s+/i, "GPT-")
    .replace(/^Claude\s+/i, "Claude ")
    .replace(/^Deepseek\s+/i, "DeepSeek ")
    .replace(/^Qwen(\d)/i, "Qwen $1")
    .replace(/^Glm\b/i, "GLM")
    .replace(/^Lfm\b/i, "LFM")
    .replace(/\bOss\b/g, "OSS")
    .replace(/\bQwq\b/g, "QwQ")
    .replace(/\bMinimax\b/i, "MiniMax")
    .replace(/\bVl\b/g, "VL")
    .replace(/\b(\d+(?:\.\d+)?)b\b/gi, "$1B");
}
