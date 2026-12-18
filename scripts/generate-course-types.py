"""筑波大学の公開KdBから学群の科目区分と科目番号を取得する。"""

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
OUTPUT = Path(__file__).resolve().parents[1] / "public/data/course-types.json"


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


if __name__ == "__main__":
    master = Kdb().generate()
    temporary = OUTPUT.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(master, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(OUTPUT)
