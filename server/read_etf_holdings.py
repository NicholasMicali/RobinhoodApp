"""Read dated holdings from the supported ETF issuers' public files."""

import csv
import io
import json
import math
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime

SOURCES = {
    "SPY": "https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx",
    "IVV": "https://www.ishares.com/us/products/239726/ishares-core-s-p-500-etf/latest-holdings.csv",
    "SOXX": "https://www.ishares.com/us/products/239705/ishares-semiconductor-etf/latest-holdings.csv",
}


def workbook_rows(body):
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        def xml(path):
            if archive.getinfo(path).file_size > 3_000_000:
                raise ValueError("Workbook part too large")
            return ET.fromstring(archive.read(path))

        table = xml("xl/sharedStrings.xml")
        strings = ["".join(text.text or "" for text in item.iterfind(".//{*}t")) for item in table]
        sheet = xml("xl/worksheets/sheet1.xml")
        for row in sheet.findall(".//{*}row"):
            cells = {}
            for cell in row:
                value = cell.findtext("{*}v")
                if value is None:
                    continue
                column = re.match(r"^[A-Z]+", cell.get("r", ""))
                if column:
                    cells[column.group()] = strings[int(value)] if cell.get("t") == "s" else value
            yield cells


def spy(body):
    rows = list(workbook_rows(body))
    date = next(row["B"].removeprefix("As of ") for row in rows if row.get("A") == "Holdings:")
    header = next(i for i, row in enumerate(rows) if row.get("B") == "Ticker" and row.get("E") == "Weight")
    holdings = [(row.get("B"), row.get("E")) for row in rows[header + 1:]
                if row.get("H") == "USD" and re.fullmatch(r"[A-Z0-9]{9}", row.get("C", ""))]
    return datetime.strptime(date, "%d-%b-%Y").date().isoformat(), holdings


def ishares(body):
    rows = list(csv.reader(io.StringIO(body.decode("utf-8-sig"))))
    date = next(row[1] for row in rows if len(row) > 1 and row[0].strip() == "Fund Holdings as of")
    start = next(i for i, row in enumerate(rows) if row[:2] == ["Ticker", "Name"])
    header = rows[start]
    weight = next(name for name in ("Market Weight", "Weight (%)") if name in header)
    ticker_col, weight_col, asset_col = (header.index(name) for name in ("Ticker", weight, "Asset Class"))
    holdings = [(row[ticker_col], row[weight_col]) for row in rows[start + 1:]
                if len(row) == len(header) and row[asset_col] == "Equity"]
    return datetime.strptime(date, "%b %d, %Y").date().isoformat(), holdings


def read(fund):
    with urllib.request.urlopen(SOURCES[fund], timeout=12) as response:
        body = response.read(1_000_001)
    if len(body) > 1_000_000:
        raise ValueError("Issuer file too large")
    date, entries = (spy if fund == "SPY" else ishares)(body)
    weights = {}
    for symbol, raw in entries:
        symbol = (symbol or "").strip().upper().replace(" ", ".")
        if not re.fullmatch(r"[A-Z][A-Z0-9]*(?:[.-][A-Z])?", symbol) or raw in (None, "", "-"):
            continue
        weight = float(raw.replace(",", ""))
        if math.isfinite(weight) and 0 < weight <= 100:
            weights[symbol] = weights.get(symbol, 0) + weight / 100
    coverage = sum(weights.values())
    if not weights or coverage < 0.5 or coverage > 1.03:
        raise ValueError("Unexpected issuer weights")
    return {"symbol": fund, "date": date, "weights": weights, "coverage": coverage}


if __name__ == "__main__":
    try:
        print(json.dumps(read(sys.argv[1])))
    except Exception:
        print(json.dumps({"error": "Issuer holdings unavailable"}))
