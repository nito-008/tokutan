"""筑波大学の公開KdBから科目情報と学群の科目区分を取得する。"""

import csv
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
# 全科目CSVには見出しがなく、末尾の科目コードはTWINSの科目番号とは異なる。
COLUMNS = ("科目番号", "科目名", "授業方法", "単位数", "標準履修年次",
           "実施学期", "曜時限", "担当教員", "授業概要", "備考")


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
        record = {key: value.strip() for key, value in zip(COLUMNS, row)}
        record["データ更新日"] = row[-1].strip()
        records[row[0]] = record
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
    missing = references - {record["科目番号"] for record in records}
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

    def group(self, item):
        """階層が深いときは分割して取得し、同名の見出しの混同を防ぐ。"""
        name, key, nested = item
        print(self.year, name, flush=True)
        children = self.menu(key) if nested else []
        if any(child[2] for child in children):
            return {"name": name, "children": [self.group(child) for child in children]}
        data = self.request(
            pageId="SB0070", action="downloadList", hdnFy=self.year,
            hdnReq=key, cmbDwldtype="csv",
        )
        groups = sections(data)
        if not nested:
            return {"name": name, "children": sorted(set().union(*groups.values()))}
        return {"name": name, "children": [
            {"name": label, "children": sorted(ids)} for label, ids in groups.items()
        ]}

    def generate(self):
        """学群の科目区分を卒業要件と同じ階層に揃えて返す。"""
        root = next(key for name, key, _ in self.menu() if name == "学群開設授業科目一覧")
        result = []
        for item in self.menu(root):
            if item[0] == "基礎科目（共通科目等）":
                result.extend(self.group(child) for child in self.menu(item[1]))
            else:
                result.append(self.group(item))
        return result


def write_data(records, master):
    """同一年度の科目情報と科目区分を検証してから配信ファイルを更新する。"""
    validate(records, master)
    data = OUTPUT / "kdb.json"
    types = OUTPUT / "course-types.json"
    data_tmp = data.with_suffix(".json.tmp")
    types_tmp = types.with_suffix(".json.tmp")
    data_tmp.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    types_tmp.write_text(json.dumps(master, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    data_tmp.replace(data)
    types_tmp.replace(types)


if __name__ == "__main__":
    kdb = Kdb()
    records = courses(kdb.request(
        pageId="SB0070", action="downloadList", hdnFy=kdb.year, hdnReq="", cmbDwldtype="csv",
    ))
    print(f"{kdb.year}年度 {len(records)}科目", flush=True)
    write_data(records, kdb.generate())
