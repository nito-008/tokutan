"""公式KdBの科目一覧CSVの読み取りを検証する。"""

import json
import runpy
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/generate-course-types.py"
generator = runpy.run_path(str(SCRIPT))
sections = generator["sections"]
courses = generator["courses"]
validate = generator["validate"]


class CourseTypesTest(unittest.TestCase):
    def test_full_catalog(self):
        """ヘッダーなしの全科目CSVから科目番号・単位数・更新日を取得する。"""
        row = '2334303,発展体育バスケットボール(春),3,0.5,3,春AB,月4,担当,"概要,詳細",備考,,,,,,2334283,要件科目名,2026-04-01'
        data = row.encode("cp932")
        record, = courses(data)
        self.assertEqual(record["科目番号"], "2334303")
        self.assertEqual(record["単位数"], "0.5")
        self.assertEqual(record["授業概要"], "概要,詳細")
        self.assertEqual(record["データ更新日"], "2026-04-01")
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
            validate([{"科目番号": "2334303"}], [])

    def test_published_pair(self):
        """配信対象の全区分が実在する科目番号を参照している。"""
        directory = generator["OUTPUT"]
        records = json.loads((directory / "kdb.json").read_text(encoding="utf-8"))
        master = json.loads((directory / "course-types.json").read_text(encoding="utf-8"))
        validate(records, master)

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
