/**
 * 软著源代码鉴别材料生成器
 *
 * 规则（中国版权保护中心要求）：
 *   - 前 30 页 + 后 30 页，每页 50 行（A4）；
 *   - 源程序总量不足 60 页（< 3000 行）时，全部提交。
 *
 * 输出：docs/launch/03-源代码鉴别材料.txt
 *   每页开头打印「===== 第 N 页 =====」页标记；文件间打印「// ===== 文件: xxx =====」。
 *
 * 口径（关键：申请表「源程序量」必须与本材料一致）：
 *   - 源程序量 = 各源文件原始行数之和（含空行、注释，与 `wc -l` 口径一致）；
 *   - 页标记行、文件标记行、省略说明行 均由本脚本插入，不计入源程序量，
 *     也不计入每页 50 行的分页计数。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIRS = [
  path.join(ROOT, 'assets', 'game', 'scripts'),
  path.join(ROOT, 'assets', 'scripts'), // 复用的 ButtonScaler
];
const OUT = path.join(ROOT, 'docs', 'launch', '03-源代码鉴别材料.txt');

const LINES_PER_PAGE = 50;
const HEAD_PAGES = 30;
const TAIL_PAGES = 30;

function walk(dir, acc) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, acc);
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) acc.push(full);
  }
}

const MODULE_ORDER = ['core', 'config', 'game', 'ui', 'fx'];
function moduleRank(file) {
  for (let i = 0; i < MODULE_ORDER.length; i++) {
    if (file.includes(path.join('scripts', MODULE_ORDER[i], path.sep))) return i;
  }
  return MODULE_ORDER.length;
}

const files = [];
for (const dir of SRC_DIRS) if (fs.existsSync(dir)) walk(dir, files);
files.sort((a, b) => {
  const ra = moduleRank(a), rb = moduleRank(b);
  return ra !== rb ? ra - rb : a.localeCompare(b);
});

// 每一行带 isSource 标记：true = 真实源码行（计入源程序量与分页），false = 脚本插入的标记行
const rows = [];
let totalSourceLines = 0;
for (const f of files) {
  const content = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  let lines = content.split(/\r?\n/);
  // 去掉文件末尾空行，避免统计虚高（与编辑器保存的末尾换行一致）
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (lines.length === 0) continue;
  rows.push({ text: `// ===== 文件: ${rel} =====`, isSource: false });
  for (const ln of lines) {
    rows.push({ text: ln, isSource: true });
    totalSourceLines++;
  }
  rows.push({ text: '', isSource: false }); // 文件间空一行（不计入源程序量）
}

const fullPages = Math.ceil(totalSourceLines / LINES_PER_PAGE);
let selected;
if (fullPages <= HEAD_PAGES + TAIL_PAGES) {
  selected = rows; // 全量提交
} else {
  const headTarget = HEAD_PAGES * LINES_PER_PAGE;
  const tailTarget = TAIL_PAGES * LINES_PER_PAGE;
  const head = [];
  let kept = 0;
  for (const r of rows) {
    head.push(r);
    if (r.isSource) kept++;
    if (kept >= headTarget) break;
  }
  const tail = [];
  kept = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    tail.unshift(rows[i]);
    if (rows[i].isSource) kept++;
    if (kept >= tailTarget) break;
  }
  selected = [
    ...head,
    { text: '', isSource: false },
    { text: `// ===== （中间部分省略；源程序总量 ${totalSourceLines} 行，仅提交前 ${HEAD_PAGES} 页与后 ${TAIL_PAGES} 页）=====`, isSource: false },
    { text: '', isSource: false },
    ...tail,
  ];
}

// 分页：每累计 LINES_PER_PAGE 个 isSource 行翻一页
const out = [];
let page = 1;
let lineInPage = 0;
out.push(`===== 第 ${page} 页（每页 ${LINES_PER_PAGE} 行源码；标记行不计入）=====`);
for (const r of selected) {
  if (r.isSource) {
    if (lineInPage >= LINES_PER_PAGE) {
      page++;
      out.push('');
      out.push(`===== 第 ${page} 页（每页 ${LINES_PER_PAGE} 行源码；标记行不计入）=====`);
      lineInPage = 0;
    }
    lineInPage++;
  }
  out.push(r.text);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out.join('\n'), 'utf8');

console.log('源文件数:', files.length);
console.log('源程序量(含空行/注释, 与 wc -l 口径一致):', totalSourceLines);
console.log('全量页数:', fullPages, fullPages > HEAD_PAGES + TAIL_PAGES ? `(截取前${HEAD_PAGES}+后${TAIL_PAGES})` : '(全量输出)');
console.log('输出文件:', path.relative(ROOT, OUT));
console.log('输出总行数(含标记):', out.length);
