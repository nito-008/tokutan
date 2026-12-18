"""筑波大学の公開KdBから科目情報と学群の科目区分を取得する。"""

import csv
from functools import lru_cache
import html
import io
import json
import re
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, build_opener

URL = "https://kdb.tsukuba.ac.jp/"
OUTPUT = Path(__file__).resolve().parents[1] / "public/data"
# 対応する最初の入学年度より後に新しい年度が追加されても、過年度分を保持する。
FIRST_YEAR = 2024


def courses(data):
    """公式の全科目CSVを読み、科目番号順に並べた科目一覧を返す。"""
    records = {}
    for line, row in enumerate(csv.reader(io.StringIO(data.decode("cp932")), strict=True), 1):
        if not row:
            continue
        if len(row) != 18 or not re.fullmatch(r"[A-Za-z0-9]+", row[0]) or not row[1].strip():
            raise ValueError(f"全科目CSVの形式が不正です（{line}行目）")
        if row[0] in records:
            raise ValueError(f"科目番号が重複しています: {row[0]}")
        # 末尾の科目コードはTWINSの科目番号とは異なる。単位数未定の「?」は認定候補にしない。
        credits = row[3].strip()
        if not re.fullmatch(r"(?:[0-9]+(?:\.[0-9]+)?|\?)", credits):
            raise ValueError(f"不正な単位数: {row[0]}")
        records[row[0]] = {"id": row[0], "name": row[1].strip(),
                           "credits": 0 if credits == "?" else float(credits)}
    if not records:
        raise ValueError("科目一覧が空です")
    return [records[key] for key in sorted(records)]


def course_ids(nodes):
    """科目区分の全階層から科目番号を列挙する。"""
    for node in nodes:
        if isinstance(node, str):
            yield node
        else:
            yield from course_ids(node["children"])


def validate(records, master):
    """空の区分一覧や科目一覧に存在しない参照があれば更新を中止する。"""
    references = set(course_ids(master))
    if not references:
        raise ValueError("科目区分が空です")
    missing = references - {record["id"] for record in records}
    if missing:
        raise ValueError(f"科目一覧にない科目番号: {sorted(missing)[:10]}")


def normalize(name):
    """要件JSONと表記を合わせ、区分名に付いた案内文を除く。"""
    return re.sub(r"\*\*.*?\*\*", "", name).translate(str.maketrans("()", "（）")).strip()


def sections(data):
    """公式CSVの区分見出しごとに、TWINSと共通の科目番号を返す。"""
    result = {}
    current = None
    rows = list(csv.reader(io.StringIO(data.decode("cp932"))))
    for i, row in enumerate(rows):
        if not row:
            continue
        if row[0] == "科目番号":
            continue
        if i + 1 < len(rows) and rows[i + 1][:1] == ["科目番号"]:
            # 見出しに含まれる学類名のカンマはCSVで引用されていない。
            current = result.setdefault(normalize(",".join(row)), set())
        elif current is not None and re.fullmatch(r"[A-Za-z0-9]+", row[0]):
            current.add(row[0])
        else:
            raise ValueError(f"認識できないCSV行 {i + 1}: {row[0][:60]}")
    if not result:
        raise ValueError("科目区分がありません")
    return result


class Kdb:
    def __init__(self):
        """大学が公開検索画面で選択している年度を取得する。"""
        self.client = build_opener(HTTPCookieProcessor())
        self.client.addheaders = [("Accept-Language", "ja"), ("User-Agent", "tokutan KdB category generator")]
        page = self.request().decode()
        self.year = re.search(r'id="txtFy"[^>]*value="(\d{4})"', page)[1]

    def request(self, **fields):
        """日本語版の公開検索フォームに問い合わせ、応答をバイト列で返す。"""
        time.sleep(0.4)
        body = urlencode(fields).encode() if fields else None
        for attempt in range(3):
            try:
                with self.client.open(URL, body, timeout=180) as response:
                    return response.read()
            except (URLError, TimeoutError) as error:
                if attempt == 2 or isinstance(error, HTTPError) and error.code < 500:
                    raise
                time.sleep(2 ** (attempt + 1))

    @lru_cache(maxsize=None)
    def menu(self, parent=""):
        """親区分の直下にある名称、識別子、下位区分の有無を返す。"""
        data = self.request(
            widgetId="SB0070",
            widgetAction="searchAjax",
            widgetFirst="lower" if parent else "first",
            widgetParamRequisites=parent,
            breadcrumbName="",
            widgetIndex="",
            **{"widgetOpts[widgetId]": "SB0070_Requisites"},
        ).decode()
        items = []
        for entry in data.split("</li>")[:-1]:
            fields = dict(re.findall(r'name="(name|id|hdnLower)">(.*?)</span>', entry))
            name = normalize(html.unescape(fields["name"]))
            items.append((name, fields["id"], fields["hdnLower"] == "true"))
        if not items:
            raise ValueError(f"要件メニューを取得できません: {parent}")
        return items

    def download(self, year, key=""):
        """年度と要件を指定した公式CSVを返す。要件を省くと全科目になる。"""
        return self.request(pageId="SB0070", action="downloadList", hdnFy=year,
                            hdnReq=key, cmbDwldtype="csv")

    def group(self, year, item):
        """現行メニューの末端は過年度に存在しないことがあるため、年度別CSVの見出しを使う。"""
        name, key, nested = item
        print(year, name, flush=True)
        if name in ("外国語", "専門基礎科目・専門科目"):
            children = [self.group(year, child) for child in self.menu(key)]
            return {"name": name, "children": children}
        groups = sections(self.download(year, key))
        if not nested:
            return {"name": name, "children": sorted(set().union(*groups.values()))}
        return {"name": name, "children": [
            {"name": label, "children": sorted(ids)} for label, ids in groups.items()
        ]}

    def generate(self, year):
        """当該年度の学群の科目区分を卒業要件と同じ階層に揃えて返す。"""
        root = next(key for name, key, _ in self.menu() if name == "学群開設授業科目一覧")
        result = []
        for item in self.menu(root):
            if item[0] == "基礎科目（共通科目等）":
                result.extend(self.group(year, child) for child in self.menu(item[1]))
            else:
                result.append(self.group(year, item))
        return result


def validate_years(records, master, latest):
    """片方だけ年度が欠落したり、別の年度の科目を参照したりする更新を拒否する。"""
    expected = {str(y) for y in range(FIRST_YEAR, int(latest) + 1)}
    if not expected or set(records) != expected or set(master) != expected:
        raise ValueError("年度が不足しています")
    for year in sorted(expected):
        validate(records[year], master[year])


def generate_all(kdb):
    """過年度の訂正も反映するため、全年度を毎回取得し直す。"""
    records, master = {}, {}
    for year in range(FIRST_YEAR, int(kdb.year) + 1):
        key = str(year)
        records[key] = courses(kdb.download(key))
        master[key] = kdb.generate(key)
        validate(records[key], master[key])
        print(f"{year}年度 {len(records[key])}科目", flush=True)
    validate_years(records, master, kdb.year)
    return records, master


def check_previous_years(previous, records):
    """公式の初期年度が戻った場合に、既に配信している年度を削除しない。"""
    missing = set(previous) - set(records)
    if missing:
        raise ValueError(f"配信済みの年度が欠落しています: {sorted(missing)}")


def write_data(records, master):
    """検証済みの年度別情報を既存の配信ファイル2件にまとめる。"""
    data = OUTPUT / "kdb.json"
    types = OUTPUT / "course-types.json"
    data_tmp = data.with_suffix(".json.tmp")
    types_tmp = types.with_suffix(".json.tmp")
    data_tmp.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    types_tmp.write_text(json.dumps(master, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    data_tmp.replace(data)
    types_tmp.replace(types)


if __name__ == "__main__":
    records, master = generate_all(Kdb())
    previous = json.loads((OUTPUT / "course-types.json").read_text(encoding="utf-8"))
    check_previous_years(previous, records)
    write_data(records, master)
