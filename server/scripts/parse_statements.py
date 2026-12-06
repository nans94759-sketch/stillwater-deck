#!/usr/bin/env python3
"""
Multi-source personal finance statement parser for Stillwater Deck (止水台).

Supports:
  - Alipay (支付宝): .zip (encrypted or plain) or .csv (GB18030/UTF-8)
  - WeChat Pay (微信支付): .xlsx, .csv, or .zip
  - Agricultural Bank of China (农业银行): .zip (AES/ZipCrypto via 7zz/zipfile) or .pdf
  - China Merchants Bank (招商银行): .zip (AES/ZipCrypto via 7zz/zipfile) or .pdf

Security:
  - Passwords are accepted ONLY over stdin JSON payload (never CLI args or persisted files).
  - Card numbers are masked to last 4 digits.
  - All temporary extraction directories are wiped immediately on exit.
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

import openpyxl
import pdfplumber


def mask_card(val: str) -> str:
    digits = re.sub(r"\D", "", val or "")
    if len(digits) >= 8:
        return f"尾号{digits[-4:]}"
    return (val or "").strip()


def clean_num(val: Any) -> float:
    s = str(val or "").strip()
    s = s.replace(",", "").replace("¥", "").replace("￥", "").replace("元", "").replace(" ", "")
    if not s or s == "/":
        return 0.0
    return round(float(s), 2)


def extract_zip_files(zip_path: Path, password: str | None, tmp_dir: Path) -> list[Path]:
    out_dir = tmp_dir / f"unzip_{zip_path.stem}"
    out_dir.mkdir(parents=True, exist_ok=True)
    pwd = (password or "").strip()

    # Prefer 7zz when available (handles both WinZip AES-256 compress=99 and standard ZipCrypto)
    seven_z = shutil.which("7zz") or shutil.which("7z") or ("/opt/homebrew/bin/7zz" if Path("/opt/homebrew/bin/7zz").exists() else None)
    if seven_z:
        cmd = [seven_z, "x", "-y", f"-o{out_dir}"]
        if pwd:
            cmd.append(f"-p{pwd}")
        else:
            cmd.append("-p")
        cmd.append(str(zip_path))
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode != 0:
            err_msg = (proc.stderr or proc.stdout or "").strip()
            if "Wrong password" in err_msg or "DATA ERROR" in err_msg:
                raise ValueError(f"压缩包解压密码错误：{zip_path.name}")
            raise ValueError(f"压缩包解压失败（{zip_path.name}）：{err_msg[:200]}")
    else:
        try:
            with zipfile.ZipFile(zip_path) as zf:
                zf.extractall(out_dir, pwd=pwd.encode("utf-8") if pwd else None)
        except RuntimeError as e:
            if "password" in str(e).lower():
                raise ValueError(f"压缩包解压密码错误或需要 7zz 支持 AES：{zip_path.name}") from e
            raise

    extracted = [p for p in out_dir.rglob("*") if p.is_file() and not p.name.startswith(".") and "__MACOSX" not in p.parts]
    if not extracted:
        raise ValueError(f"压缩包内未找到账单文件：{zip_path.name}")
    return extracted


def parse_alipay_csv_bytes(raw_bytes: bytes, file_name: str) -> dict[str, Any]:
    text = None
    for enc in ("utf-8-sig", "gb18030", "gbk"):
        try:
            candidate = raw_bytes.decode(enc)
            if "交易时间" in candidate and "交易对方" in candidate:
                text = candidate
                break
        except UnicodeDecodeError:
            continue
    if text is None:
        text = raw_bytes.decode("gb18030", errors="replace")

    lines = text.splitlines()
    hdr_idx = next((i for i, l in enumerate(lines) if l.strip().startswith("交易时间,")), -1)
    if hdr_idx < 0:
        raise ValueError(f"未能识别支付宝账单表头：{file_name}")

    date_start = ""
    date_end = ""
    for l in lines[:hdr_idx]:
        m = re.search(r"起始时间：\[(\d{4}-\d{2}-\d{2})[^\]]*\].*终止时间：\[(\d{4}-\d{2}-\d{2})", l)
        if m:
            date_start, date_end = m.group(1), m.group(2)

    reader = csv.DictReader(lines[hdr_idx:])
    rows: list[dict[str, Any]] = []
    for rec in reader:
        ts = (rec.get("交易时间") or "").strip()
        if not re.match(r"20\d{2}-\d{2}-\d{2}", ts):
            continue
        raw_dir = (rec.get("收/支") or "").strip()
        direction = "out" if raw_dir == "支出" else ("in" if raw_dir == "收入" else "neutral")
        amt = abs(clean_num(rec.get("金额")))
        rows.append({
            "source": "alipay",
            "accountLabel": "支付宝",
            "occurredAt": ts,
            "date": ts[:10],
            "rawDirection": direction,
            "amount": amt,
            "balanceAfter": None,
            "counterparty": (rec.get("交易对方") or "").strip(),
            "item": (rec.get("商品说明") or "").strip(),
            "paymentMethod": (rec.get("收/付款方式") or "").strip(),
            "rawCategory": (rec.get("交易分类") or "").strip(),
            "rawStatus": (rec.get("交易状态") or "").strip(),
            "externalId": (rec.get("交易订单号") or "").strip(),
            "merchantOrderId": (rec.get("商家订单号") or "").strip(),
            "note": (rec.get("备注") or "").strip(),
        })

    if not date_start and rows:
        dates = sorted(r["date"] for r in rows)
        date_start, date_end = dates[0], dates[-1]

    return {
        "source": "alipay",
        "accountLabel": "支付宝",
        "fileName": file_name,
        "dateStart": date_start,
        "dateEnd": date_end,
        "latestBalance": None,
        "balanceChecked": True,
        "rows": rows,
    }


def parse_wechat_xlsx(file_path: Path, file_name: str) -> dict[str, Any]:
    wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
    ws = wb.active
    all_rows = list(ws.iter_rows(values_only=True))
    wb.close()

    hdr_idx = next((i for i, r in enumerate(all_rows) if r and str(r[0] or "").strip() == "交易时间"), -1)
    if hdr_idx < 0:
        raise ValueError(f"未能识别微信账单表头：{file_name}")

    date_start = ""
    date_end = ""
    for r in all_rows[:hdr_idx]:
        txt = " ".join(str(c or "") for c in r)
        m = re.search(r"起始时间：\[(\d{4}-\d{2}-\d{2})[^\]]*\].*终止时间：\[(\d{4}-\d{2}-\d{2})", txt)
        if m:
            date_start, date_end = m.group(1), m.group(2)

    headers = [str(c or "").strip() for c in all_rows[hdr_idx]]
    rows: list[dict[str, Any]] = []
    for raw_r in all_rows[hdr_idx + 1:]:
        if not raw_r or not raw_r[0]:
            continue
        rec = dict(zip(headers, [str(c or "").strip() for c in raw_r]))
        ts = rec.get("交易时间", "")
        if not re.match(r"20\d{2}-\d{2}-\d{2}", ts):
            continue
        raw_dir = rec.get("收/支", "")
        direction = "out" if raw_dir == "支出" else ("in" if raw_dir == "收入" else "neutral")
        amt = abs(clean_num(rec.get("金额(元)") or rec.get("金额")))
        item = rec.get("商品", "")
        if item == "/":
            item = ""
        note = rec.get("备注", "")
        if note == "/":
            note = ""
        pm = rec.get("支付方式", "")
        if pm == "/":
            pm = ""
        rows.append({
            "source": "wechat",
            "accountLabel": "微信支付",
            "occurredAt": ts,
            "date": ts[:10],
            "rawDirection": direction,
            "amount": amt,
            "balanceAfter": None,
            "counterparty": "" if rec.get("交易对方") == "/" else rec.get("交易对方", ""),
            "item": item,
            "paymentMethod": pm,
            "rawCategory": rec.get("交易类型", ""),
            "rawStatus": rec.get("当前状态", ""),
            "externalId": rec.get("交易单号", ""),
            "merchantOrderId": rec.get("商户单号", ""),
            "note": note,
        })

    if not date_start and rows:
        dates = sorted(r["date"] for r in rows)
        date_start, date_end = dates[0], dates[-1]

    return {
        "source": "wechat",
        "accountLabel": "微信支付",
        "fileName": file_name,
        "dateStart": date_start,
        "dateEnd": date_end,
        "latestBalance": None,
        "balanceChecked": True,
        "rows": rows,
    }


def parse_wechat_csv_bytes(raw_bytes: bytes, file_name: str) -> dict[str, Any]:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    lines = text.splitlines()
    hdr_idx = next((i for i, l in enumerate(lines) if l.strip().startswith("交易时间,")), -1)
    if hdr_idx < 0:
        raise ValueError(f"未能识别微信 CSV 表头：{file_name}")
    reader = csv.DictReader(lines[hdr_idx:])
    rows: list[dict[str, Any]] = []
    for rec in reader:
        ts = (rec.get("交易时间") or "").strip()
        if not re.match(r"20\d{2}-\d{2}-\d{2}", ts):
            continue
        raw_dir = (rec.get("收/支") or "").strip()
        direction = "out" if raw_dir == "支出" else ("in" if raw_dir == "收入" else "neutral")
        amt = abs(clean_num(rec.get("金额(元)") or rec.get("金额")))
        rows.append({
            "source": "wechat",
            "accountLabel": "微信支付",
            "occurredAt": ts,
            "date": ts[:10],
            "rawDirection": direction,
            "amount": amt,
            "balanceAfter": None,
            "counterparty": "" if (rec.get("交易对方") or "").strip() == "/" else (rec.get("交易对方") or "").strip(),
            "item": "" if (rec.get("商品") or "").strip() == "/" else (rec.get("商品") or "").strip(),
            "paymentMethod": "" if (rec.get("支付方式") or "").strip() == "/" else (rec.get("支付方式") or "").strip(),
            "rawCategory": (rec.get("交易类型") or "").strip(),
            "rawStatus": (rec.get("当前状态") or "").strip(),
            "externalId": (rec.get("交易单号") or "").strip(),
            "merchantOrderId": (rec.get("商户单号") or "").strip(),
            "note": "" if (rec.get("备注") or "").strip() == "/" else (rec.get("备注") or "").strip(),
        })
    dates = sorted(r["date"] for r in rows) if rows else ["", ""]
    return {
        "source": "wechat",
        "accountLabel": "微信支付",
        "fileName": file_name,
        "dateStart": dates[0],
        "dateEnd": dates[-1],
        "latestBalance": None,
        "balanceChecked": True,
        "rows": rows,
    }


def parse_abc_pdf(pdf_path: Path, file_name: str, pdf_password: str | None = None) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    card_tail = ""
    date_start = ""
    date_end = ""

    with pdfplumber.open(pdf_path, password=pdf_password or None) as pdf:
        p0_text = pdf.pages[0].extract_text() or ""
        m_acct = re.search(r"账户[：:]\s*([0-9*]+)", p0_text)
        if m_acct:
            card_tail = mask_card(m_acct.group(1))
        m_range = re.search(r"起止日期[：:]\s*(\d{8})-(\d{8})", p0_text)
        if m_range:
            d1, d2 = m_range.group(1), m_range.group(2)
            date_start = f"{d1[:4]}-{d1[4:6]}-{d1[6:8]}"
            date_end = f"{d2[:4]}-{d2[4:6]}-{d2[6:8]}"

        acct_label = f"农行储蓄卡({card_tail.replace('尾号', '')})" if card_tail else "农行储蓄卡"

        for page in pdf.pages:
            words = sorted(page.extract_words(keep_blank_chars=False), key=lambda w: (round(w["top"], 1), w["x0"]))
            anchors = [w for w in words if w["x0"] < 92 and re.fullmatch(r"20\d{6}", w["text"])]
            for ai, anc in enumerate(anchors):
                y_start = anc["top"] - 2.0
                y_end = anchors[ai + 1]["top"] - 2.0 if ai + 1 < len(anchors) else 765.0
                row_words = [
                    w for w in words
                    if y_start <= w["top"] < y_end
                    and not w["text"].startswith("该交易明细")
                    and not re.match(r"第\d+页", w["text"])
                ]
                cols: dict[str, list[str]] = {k: [] for k in ("date", "time", "summary", "amount", "balance", "counterparty", "log_id", "channel", "memo")}
                for w in row_words:
                    x = w["x0"]
                    t = w["text"]
                    if x < 92:
                        cols["date"].append(t)
                    elif x < 132:
                        cols["time"].append(t)
                    elif x < 174:
                        cols["summary"].append(t)
                    elif x < 214:
                        cols["amount"].append(t)
                    elif x < 254:
                        cols["balance"].append(t)
                    elif x < 308:
                        cols["counterparty"].append(t)
                    elif x < 352:
                        cols["log_id"].append(t)
                    elif x < 392:
                        cols["channel"].append(t)
                    else:
                        cols["memo"].append(t)
                rec = {k: "".join(v).strip() for k, v in cols.items()}
                d = rec["date"]
                tm = rec["time"].zfill(6)
                iso_date = f"{d[:4]}-{d[4:6]}-{d[6:8]}"
                iso_ts = f"{iso_date} {tm[:2]}:{tm[2:4]}:{tm[4:6]}"
                signed_amt = clean_num(rec["amount"])
                bal = clean_num(rec["balance"])
                direction = "out" if signed_amt < 0 else ("in" if signed_amt > 0 else "neutral")
                rows.append({
                    "source": "abc",
                    "accountLabel": acct_label,
                    "occurredAt": iso_ts,
                    "date": iso_date,
                    "rawDirection": direction,
                    "amount": abs(signed_amt),
                    "signedRaw": signed_amt,
                    "balanceAfter": bal,
                    "counterparty": rec["counterparty"],
                    "item": rec["memo"] or rec["summary"],
                    "paymentMethod": acct_label,
                    "rawCategory": rec["summary"],
                    "rawStatus": "交易成功",
                    "externalId": f"{rec['log_id']}-{iso_date}-{tm}-{bal:.2f}" if rec["log_id"] else f"abc-{iso_date}-{tm}-{bal:.2f}",
                    "merchantOrderId": "",
                    "note": f"渠道:{rec['channel']}" if rec["channel"] else "",
                })

    # Verify running balance (ABC is newest-first: row[i].bal == row[i+1].bal + row[i].signed)
    bal_ok = True
    for i in range(len(rows) - 1):
        diff = abs((rows[i + 1]["balanceAfter"] + rows[i]["signedRaw"]) - rows[i]["balanceAfter"])
        if diff >= 0.02:
            bal_ok = False
            break
    latest_balance = rows[0]["balanceAfter"] if rows else None
    for r in rows:
        r.pop("signedRaw", None)

    return {
        "source": "abc",
        "accountLabel": acct_label,
        "fileName": file_name,
        "dateStart": date_start or (rows[-1]["date"] if rows else ""),
        "dateEnd": date_end or (rows[0]["date"] if rows else ""),
        "latestBalance": latest_balance,
        "balanceChecked": bal_ok,
        "rows": rows,
    }


def parse_cmb_pdf(pdf_path: Path, file_name: str, pdf_password: str | None = None) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    card_tail = ""
    date_start = ""
    date_end = ""

    with pdfplumber.open(pdf_path, password=pdf_password or None) as pdf:
        p0_text = pdf.pages[0].extract_text() or ""
        m_acct = re.search(r"账号[：:]\s*([0-9*]+)", p0_text)
        if m_acct:
            card_tail = mask_card(m_acct.group(1))
        m_range = re.search(r"(20\d{2}-\d{2}-\d{2})\s*--\s*(20\d{2}-\d{2}-\d{2})", p0_text)
        if m_range:
            date_start, date_end = m_range.group(1), m_range.group(2)

        acct_label = f"招行储蓄卡({card_tail.replace('尾号', '')})" if card_tail else "招行储蓄卡"
        seq_idx = 0

        for page in pdf.pages:
            words = sorted(page.extract_words(keep_blank_chars=False), key=lambda w: (round(w["top"], 1), w["x0"]))
            hdr = [w for w in words if w["text"] == "记账日期"]
            hdr_y = hdr[0]["bottom"] + 15.0 if hdr else 80.0
            ftr = [
                w for w in words
                if w["text"].startswith("———") or w["text"].startswith("温馨提示") or re.fullmatch(r"\d+/\d+", w["text"])
            ]
            ftr_y = min((w["top"] for w in ftr if w["top"] > hdr_y), default=790.0)
            anchors = [
                w for w in words
                if w["x0"] < 92 and re.fullmatch(r"20\d{2}-\d{2}-\d{2}", w["text"]) and hdr_y <= w["top"] < ftr_y
            ]
            if not anchors:
                continue
            row_buckets: list[list[dict[str, Any]]] = [[] for _ in anchors]
            skip_tokens = {"Transaction", "Date", "Currency", "Amount", "Balance", "Type", "Counter", "Party"}
            for w in words:
                if not (hdr_y <= w["top"] < ftr_y):
                    continue
                if w["text"] in skip_tokens:
                    continue
                wy = (w["top"] + w["bottom"]) / 2.0
                best_i = min(range(len(anchors)), key=lambda i: abs(((anchors[i]["top"] + anchors[i]["bottom"]) / 2.0) - wy))
                row_buckets[best_i].append(w)

            for bucket in row_buckets:
                bucket.sort(key=lambda w: (round(w["top"], 1), w["x0"]))
                cols: dict[str, list[str]] = {k: [] for k in ("date", "currency", "amount", "balance", "summary", "counterparty")}
                for w in bucket:
                    x = w["x0"]
                    t = w["text"]
                    if x < 92:
                        cols["date"].append(t)
                    elif x < 140:
                        cols["currency"].append(t)
                    elif x < 220:
                        cols["amount"].append(t)
                    elif x < 298:
                        cols["balance"].append(t)
                    elif x < 410:
                        cols["summary"].append(t)
                    else:
                        cols["counterparty"].append(t)
                rec = {k: "".join(v).strip() for k, v in cols.items()}
                seq_idx += 1
                signed_amt = clean_num(rec["amount"])
                bal = clean_num(rec["balance"])
                direction = "out" if signed_amt < 0 else ("in" if signed_amt > 0 else "neutral")
                iso_date = rec["date"]
                rows.append({
                    "source": "cmb",
                    "accountLabel": acct_label,
                    "occurredAt": f"{iso_date} 00:00:00",
                    "date": iso_date,
                    "rawDirection": direction,
                    "amount": abs(signed_amt),
                    "signedRaw": signed_amt,
                    "balanceAfter": bal,
                    "counterparty": rec["counterparty"],
                    "item": rec["summary"],
                    "paymentMethod": acct_label,
                    "rawCategory": rec["summary"],
                    "rawStatus": "交易成功",
                    "externalId": f"cmb-{iso_date}-{seq_idx:04d}-{bal:.2f}",
                    "merchantOrderId": "",
                    "note": f"币种:{rec['currency']}" if rec["currency"] and rec["currency"] != "CNY" else "",
                })

    # Verify running balance (CMB is oldest-first: row[i].bal == row[i-1].bal + row[i].signed)
    bal_ok = True
    for i in range(1, len(rows)):
        diff = abs((rows[i - 1]["balanceAfter"] + rows[i]["signedRaw"]) - rows[i]["balanceAfter"])
        if diff >= 0.02:
            bal_ok = False
            break
    latest_balance = rows[-1]["balanceAfter"] if rows else None
    for r in rows:
        r.pop("signedRaw", None)

    return {
        "source": "cmb",
        "accountLabel": acct_label,
        "fileName": file_name,
        "dateStart": date_start or (rows[0]["date"] if rows else ""),
        "dateEnd": date_end or (rows[-1]["date"] if rows else ""),
        "latestBalance": latest_balance,
        "balanceChecked": bal_ok,
        "rows": rows,
    }


def detect_and_parse_file(file_path: Path, display_name: str, source_hint: str, password: str | None, tmp_dir: Path) -> dict[str, Any]:
    ext = file_path.suffix.lower()
    if ext == ".zip":
        inner_files = extract_zip_files(file_path, password, tmp_dir)
        # Pick the primary statement file (.csv, .xlsx, .pdf)
        target = next((f for f in inner_files if f.suffix.lower() in (".csv", ".xlsx", ".pdf")), inner_files[0])
        return detect_and_parse_file(target, display_name, source_hint, password, tmp_dir)

    if ext == ".xlsx":
        return parse_wechat_xlsx(file_path, display_name)

    if ext == ".csv":
        raw = file_path.read_bytes()
        head = raw[:2048].decode("gb18030", errors="ignore")
        if source_hint == "wechat" or "微信支付账单" in head:
            return parse_wechat_csv_bytes(raw, display_name)
        return parse_alipay_csv_bytes(raw, display_name)

    if ext == ".pdf":
        # Inspect first page text to distinguish ABC vs CMB
        try:
            with pdfplumber.open(file_path) as pdf:
                p0 = pdf.pages[0].extract_text() or ""
                pdf_pwd = None
        except Exception:
            with pdfplumber.open(file_path, password=password or None) as pdf:
                p0 = pdf.pages[0].extract_text() or ""
                pdf_pwd = password
        if source_hint == "abc" or "农业银行" in p0:
            return parse_abc_pdf(file_path, display_name, pdf_pwd)
        if source_hint == "cmb" or "招商银行" in p0:
            return parse_cmb_pdf(file_path, display_name, pdf_pwd)
        raise ValueError(f"暂不支持该银行 PDF 格式：{display_name}")

    raise ValueError(f"不支持的文件格式（{ext}）：{display_name}")


def main() -> None:
    payload = json.loads(sys.stdin.read() or "{}")
    items = payload.get("files") or []
    results = []
    with tempfile.TemporaryDirectory(prefix="stillwater_acct_") as tmp:
        tmp_dir = Path(tmp)
        for item in items:
            fpath = Path(item["path"])
            if not fpath.exists():
                raise FileNotFoundError(f"文件不存在：{fpath}")
            display_name = item.get("fileName") or fpath.name
            source_hint = (item.get("source") or "auto").lower()
            password = item.get("password") or ""
            results.append(detect_and_parse_file(fpath, display_name, source_hint, password, tmp_dir))
    sys.stdout.write(json.dumps({"results": results}, ensure_ascii=False))


if __name__ == "__main__":
    main()
