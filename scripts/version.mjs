// 版本号工具（GitHub Actions 发版流程用）。版本号只写在 package.json 的 version 里，格式 MAJOR.MINOR.PATCH。
//   node scripts/version.mjs get              当前版本号
//   node scripts/version.mjs next             下一个补丁版本号（只用于升级测试包）
//   node scripts/version.mjs code [版本号]     安卓 versionCode = MAJOR * 1000000 + MINOR * 1000 + PATCH
//   node scripts/version.mjs is-newer <版本号>  当前版本是否高于给定版本，输出 true / false
//   node scripts/version.mjs bump [patch|minor|major]  提升版本号（同时改 package-lock.json）
import { readFileSync, writeFileSync } from 'node:fs';

const pattern = /^(\d+)\.(\d+)\.(\d+)$/;
const parse = (value) => {
  const match = pattern.exec(String(value ?? '').trim());
  if (!match) throw new Error(`版本号 ${value} 不符合 MAJOR.MINOR.PATCH 规则`);
  const parts = match.slice(1).map(Number);
  if (parts[1] > 999 || parts[2] > 999) throw new Error(`版本号 ${value} 的次版本号和补丁号不能超过 999`);
  return parts;
};
const compare = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const current = read('package.json').version;
const [command, arg] = process.argv.slice(2);

switch (command) {
  case 'get': parse(current); console.log(current); break;
  case 'next': { const [a, b, c] = parse(current); console.log(`${a}.${b}.${c + 1}`); break; }
  case 'code': { const [a, b, c] = parse(arg ?? current); console.log(a * 1000000 + b * 1000 + c); break; }
  case 'is-newer': console.log(String(compare(parse(current), parse(arg)) > 0)); break;
  case 'bump': {
    const [a, b, c] = parse(current);
    const next = arg === 'major' ? `${a + 1}.0.0` : arg === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
    for (const path of ['package.json', 'package-lock.json']) {
      const data = read(path);
      data.version = next;
      if (data.packages?.['']) data.packages[''].version = next;
      writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
    }
    console.log(`${current} → ${next}`);
    break;
  }
  default:
    console.error('用法：node scripts/version.mjs get|next|code|is-newer|bump');
    process.exit(1);
}
