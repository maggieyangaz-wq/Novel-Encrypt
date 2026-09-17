# 加密格式与阅读器兼容

本次重构保持原有文件协议和加密参数，旧小说不需要重新加密。

## NOVELENC2

每个文件是一行 ASCII 文本：

```text
NOVELENC2:<盐 base64>:<IV base64>:<密文和校验标签 base64>
```

| 项目 | 值 |
| --- | --- |
| 加密 | AES-256-GCM，128 位校验标签 |
| 密钥派生 | PBKDF2-SHA256，600,000 次 |
| 盐 | 每批随机生成 16 字节，每个文件头均保存 |
| IV | 每个文件独立随机生成 12 字节 |
| 正文 | UTF-8 |

密码按原样使用，包括前后空格。批次内共享派生密钥，每个文件仍可独立解密。

### 阅读器集成

下面是保持原有阅读器接口的最小解密示例：

```js
async function decryptNovel(content, password) {
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const parts = content.trim().split(':');
  if (parts[0] !== 'NOVELENC2' || parts.length !== 4) throw new Error('不是 NOVELENC2 格式');
  const baseKey = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(parts[1]), iterations: 600000, hash: 'SHA-256' },
    baseKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64(parts[2]) }, key, b64(parts[3]));
  return new TextDecoder().decode(plain);
}
```

## 旧版 CryptoJS / OpenSSL

以 `U2FsdGVkX1` 开头的旧文件仍可解密。CryptoJS 随应用打包，仅用于此格式，不从 CDN 加载。

旧格式采用 AES-CBC、MD5 EVP_BytesToKey 和 PKCS#7 填充，没有完整性认证。解密时检查文件头、块长度、填充与 UTF-8；这不能为旧文件补上 GCM 的完整性保证。新的加密输出始终使用 NOVELENC2。

## 文本和文件名

- 导入自动识别 UTF-8（含 BOM）、带 BOM 的 UTF-16 LE/BE；非 UTF-8 文本回退到 GB18030，兼容常见 GBK/GB2312。
- 不带 BOM 的 UTF-16、其他编码未保证自动识别；请先转换为 UTF-8。
- 解密输出统一为 UTF-8，保留文本内部换行、空白和空文档。
- 加密：`小说.txt` → `小说_enc.txt`。
- 解密：`小说_enc.txt` → `小说.txt`；其他名称增加 `_dec`。
- ZIP 内同名文件追加 `(2)`、`(3)` 等，不覆盖已有条目。
