/**
 * reader-core.mjs — 小说阅读器的纯函数核心
 * 不依赖 DOM / SillyTavern，可在浏览器与 Node 中直接测试。
 */

export const DEFAULT_TEMPLATE =
  '接着下面这段文字继续往下写，保持原文的风格、人称与叙事节奏，只输出续写正文，不要解释、不要加注。';

/** 匹配中文“第X章/卷/回/部/集/篇”、英文 Chapter N、序章/楔子/番外 等标题行 */
export const DEFAULT_PATTERN = String.raw`^(?:第[0-9一二三四五六七八九十百千万零〇两]+[章节卷回部集篇]|Chapter\s+\d+|(?:序章|楔子|引子|番外(?:篇)?|后记|尾声|终章))`;

export const MAX_HEADING_LENGTH = 80;

/** 点选位置时默认向上读取的上文字数 */
export const DEFAULT_CONTEXT_CHARS = 3000;

/**
 * 按行切分章节。匹配 pattern 的行视为新章节标题。
 * @param {string} text 整本书文本
 * @param {string} [pattern] 章节标题正则（单行，不含 flags）
 * @returns {{title: string, text: string}[]}
 */
export function splitChapters(text, pattern = DEFAULT_PATTERN) {
  const src = String(text ?? '');
  let re;
  try {
    re = new RegExp(pattern, 'i');
  } catch {
    re = new RegExp(DEFAULT_PATTERN, 'i');
  }

  const lines = src.split(/\r\n|\r|\n/);
  /** @type {{title: string, text: string}[]} */
  const chapters = [];
  let current = null;
  let sawHeading = false;

  const flush = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    if (body) chapters.push({ title: current.title, text: body });
    current = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && trimmed.length <= MAX_HEADING_LENGTH && re.test(trimmed)) {
      sawHeading = true;
      flush();
      current = { title: trimmed, lines: [] };
    } else {
      if (!current) current = { title: '开头', lines: [] };
      current.lines.push(line);
    }
  }
  flush();

  if (chapters.length === 1 && !sawHeading && chapters[0].title === '开头') {
    chapters[0].title = '全文';
  }

  if (!chapters.length) {
    const whole = src.trim();
    chapters.push({ title: whole ? '全文' : '（空文件）', text: whole });
  }
  return chapters;
}

/**
 * 把长文本切成不超过 maxLen 的块（优先在换行处切），拼接结果与原文一致。
 * @param {string} text
 * @param {number} [maxLen]
 * @returns {string[]}
 */
export function chunkText(text, maxLen = 30000) {
  const src = String(text ?? '');
  if (src.length <= maxLen) return [src];
  /** @type {string[]} */
  const chunks = [];
  let start = 0;
  while (start < src.length) {
    let end = Math.min(start + maxLen, src.length);
    if (end < src.length) {
      const nl = src.lastIndexOf('\n', end);
      if (nl > start) end = nl + 1;
    }
    chunks.push(src.slice(start, end));
    start = end;
  }
  return chunks;
}

/**
 * 把选中段落套进续写指令模板。
 * 模板含 {{passage}} 时原位替换，否则指令放在段落前面。
 */
export function expandTemplate(template, passage) {
  const t = String(template ?? '').trim();
  const p = String(passage ?? '').trim();
  if (!t) return p;
  if (t.includes('{{passage}}')) return t.split('{{passage}}').join(p);
  return `${t}\n\n${p}`;
}

/**
 * 取点选位置前面的上文（用于"点位置读上文续写"）。
 * @param {string} text 章节全文
 * @param {number} offset 点在章节文本中的字符偏移
 * @param {number} [maxChars] 最多向上读取的字数
 * @returns {string}
 */
export function extractContext(text, offset, maxChars = DEFAULT_CONTEXT_CHARS) {
  const src = String(text ?? '');
  const value = Number(offset);
  const safeOffset = Number.isFinite(value) ? Math.max(0, Math.min(value, src.length)) : 0;
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : DEFAULT_CONTEXT_CHARS;
  return src.slice(Math.max(0, safeOffset - limit), safeOffset);
}

/**
 * 解码小说文件：先按宽松 UTF-8 解码，出现乱码替换符就改用 GB18030。
 * @param {ArrayBuffer|Uint8Array} buffer
 * @returns {string}
 */
export function decodeText(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad === 0) return utf8;

  for (const label of ['gb18030', 'gbk']) {
    try {
      return new TextDecoder(label, { fatal: true }).decode(bytes);
    } catch {
      /* 尝试下一种编码 */
    }
  }
  return utf8;
}
