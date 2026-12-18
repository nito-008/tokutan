"""公式KdBの科目一覧CSVの読み取りを検証する。"""

import json
import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/generate-course-types.py"
generator = runpy.run_path(str(SCRIPT))
sections = generator["sections"]
courses = generator["courses"]
validate = generator["validate"]


class CourseTypesTest(unittest.TestCase):
    def test_full_catalog(self):
        """ヘッダーなしの全科目CSVから科目番号・科目名・単位数を取得する。"""
        row = '2334303,発展体育バスケットボール(春),3,0.5,3,春AB,月4,担当,"概要,詳細",備考,,,,,,2334283,要件科目名,2026-04-01'
        data = row.encode("cp932")
        record, = courses(data)
        self.assertEqual(record, {"id": "2334303", "name": "発展体育バスケットボール(春)", "credits": 0.5})
        unknown, = courses(data.replace(b"0.5", b"?"))
        self.assertEqual(unknown["credits"], 0)
        with self.assertRaises(ValueError):
            courses(data + b"\n" + data)

    def test_incomplete_data(self):
        """不完全な取得結果を公開しない。"""
        for data in [b"", b"<html>Error</html>", b"2334303,course"]:
            with self.assertRaises(ValueError):
                courses(data)
        with self.assertRaises(ValueError):
            validate([], [{"name": "体育", "children": ["2334303"]}])
        with self.assertRaises(ValueError):
            validate([{"id": "2334303"}], [])

    def test_published_pair(self):
        """配信対象の全区分が実在する科目番号を参照している。"""
        directory = generator["OUTPUT"]
        records = json.loads((directory / "kdb.json").read_text(encoding="utf-8"))
        master = json.loads((directory / "course-types.json").read_text(encoding="utf-8"))
        generator["validate_years"](records, master, max(records))
        for year, rows in records.items():
            self.assertEqual(len(rows), len({r["id"] for r in rows}), year)

    def test_annual_refresh(self):
        """過年度も取り直し、公式年度が切り替われば新年度を追加する。"""
        client = Mock(year="2027")
        client.download.side_effect = lambda y: (f"A{y},name,1,1.0" + "," * 14).encode()
        client.generate.side_effect = lambda y: [{"name": "外国語", "children": [f"A{y}"]}]
        records, master = generator["generate_all"](client)
        self.assertEqual(list(records), ["2024", "2025", "2026", "2027"])
        self.assertEqual(client.download.call_count, 4)
        self.assertEqual(client.generate.call_count, 4)
        master["2024"] = master["2025"]
        with self.assertRaises(ValueError):
            generator["validate_years"](records, master, "2027")
        del master["2024"]
        with self.assertRaises(ValueError):
            generator["validate_years"](records, master, "2027")

    def test_year_rollback(self):
        """公式の初期年度が一時的に過去に戻っても、配信済みの年度を失わない。"""
        with self.assertRaises(ValueError):
            generator["check_previous_years"]({"2024": [], "2025": []}, {"2024": []})

    def test_download_uses_requested_year(self):
        """要件別CSVにも全科目CSVにも同じ開講年度を送信する。"""
        client = generator["Kdb"].__new__(generator["Kdb"])
        client.request = Mock()
        client.download("2024")
        client.download("2024", "key")
        self.assertEqual([(c.kwargs["hdnFy"], c.kwargs["hdnReq"]) for c in client.request.call_args_list],
                         [("2024", ""), ("2024", "key")])

    def test_course_number_and_section_boundaries(self):
        """科目コードと異なる科目番号を、見出しのカンマや備考の改行にかかわらず取得する。"""
        csv = (
            '総学3,4組(春学期1年次)\n'
            '"科目番号","科目名","備考","科目コード"\n'
            '"2111123","基礎体育","対面\n実技","2111123"\n'
            '工シス、応理(春学期3年次)\n'
            '"科目番号","科目名","備考","科目コード"\n'
            '"2334303","発展体育バスケットボール(春)","対面","2334283"\n'
        )
        self.assertEqual(sections(csv.encode("cp932")), {
            "総学3,4組（春学期1年次）": {"2111123"},
            "工シス、応理（春学期3年次）": {"2334303"},
        })

    def test_error_page_is_not_an_empty_category(self):
        """取得エラーを空の科目区分として扱わない。"""
        with self.assertRaises(ValueError):
            sections(b"<html>Service unavailable</html>")


if __name__ == "__main__":
    unittest.main()
