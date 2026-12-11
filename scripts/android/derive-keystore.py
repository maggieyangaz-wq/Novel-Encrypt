#!/usr/bin/env python3
"""由一个签名密码推出固定的安卓正式签名密钥（GitHub Actions 用）。

    derive-keystore.py <输出的 .p12 路径>

密码从环境变量 ANDROID_SIGNING_PASSWORD 读入（仓库 Actions 密钥，32 位以上的随机密码）。
同一个密码每次都推出同一把 RSA 3072 密钥和同一张证书，所以 APK 每次签出来都能覆盖升级；
换了密码就是另一把密钥，已装的应用将无法覆盖升级。

密钥只写进运行器的临时目录，任何东西都不打印到日志。标准输出只有一行：打开 .p12 用的随机口令，
调用方先用 ::add-mask:: 遮住再用。
"""
import datetime
import hashlib
import hmac
import os
import secrets
import sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

VERSION = b"novel-encrypt-android-signing-v1"
KEY_BITS = 3072
E = 65537


class Drbg:
    """HMAC-SHA256 计数器流：同一种子输出同一串字节。"""

    def __init__(self, seed: bytes, label: bytes):
        self.key = hmac.new(seed, VERSION + b"/" + label, hashlib.sha256).digest()
        self.counter = 0

    def read(self, n: int) -> bytes:
        out = b""
        while len(out) < n:
            self.counter += 1
            out += hmac.new(self.key, self.counter.to_bytes(8, "big"), hashlib.sha256).digest()
        return out[:n]

    def below(self, limit: int) -> int:
        size = (limit.bit_length() + 7) // 8 + 8
        return int.from_bytes(self.read(size), "big") % limit


SMALL_PRIMES = [p for p in range(3, 2000) if all(p % d for d in range(2, int(p ** 0.5) + 1))]


def is_probable_prime(n: int, rng: Drbg) -> bool:
    for p in SMALL_PRIMES:
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for _ in range(64):
        a = 2 + rng.below(n - 3)
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def prime(rng: Drbg, bits: int) -> int:
    while True:
        n = int.from_bytes(rng.read(bits // 8), "big")
        n |= (3 << (bits - 2)) | 1  # 最高两位置 1，乘积正好 KEY_BITS 位
        if (n - 1) % E and is_probable_prime(n, rng):
            return n


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("用法：derive-keystore.py <输出的 .p12 路径>")
    password = os.environ.get("ANDROID_SIGNING_PASSWORD", "")
    if len(password) < 32:
        sys.exit("ANDROID_SIGNING_PASSWORD 至少要 32 个字符")
    # scrypt 拉长密码，再分出各用途的种子
    seed = hashlib.scrypt(password.encode("utf-8"), salt=VERSION, n=2 ** 17, r=8, p=1,
                          maxmem=256 * 1024 * 1024, dklen=64)

    p = prime(Drbg(seed, b"p"), KEY_BITS // 2)
    q = prime(Drbg(seed, b"q"), KEY_BITS // 2)
    if p == q:
        sys.exit("推导失败")
    if p < q:
        p, q = q, p
    d = pow(E, -1, (p - 1) * (q - 1))
    key = rsa.RSAPrivateNumbers(
        p, q, d,
        rsa.rsa_crt_dmp1(d, p), rsa.rsa_crt_dmq1(d, q), rsa.rsa_crt_iqmp(p, q),
        rsa.RSAPublicNumbers(E, p * q),
    ).private_key()

    # 证书内容全部固定，PKCS#1 v1.5 签名本身是确定的，所以证书每次逐字节相同
    name = x509.Name([
        x509.NameAttribute(NameOID.COMMON_NAME, "Novel Encrypt"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Novel Encrypt"),
    ])
    serial = int.from_bytes(Drbg(seed, b"serial").read(16), "big") >> 1 | 1
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(serial)
        .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
        .not_valid_after(datetime.datetime(2126, 1, 1, tzinfo=datetime.timezone.utc))
        .sign(key, hashes.SHA256(), rsa_padding=padding.PKCS1v15())
    )

    store_password = secrets.token_urlsafe(32)
    encryption = (
        serialization.PrivateFormat.PKCS12.encryption_builder()
        .kdf_rounds(100_000)
        .key_cert_algorithm(pkcs12.PBES.PBESv2SHA256AndAES256CBC)
        .hmac_hash(hashes.SHA256())
        .build(store_password.encode())
    )
    data = pkcs12.serialize_key_and_certificates(b"release", key, cert, None, encryption)
    fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    print(store_password)


if __name__ == "__main__":
    main()
