"""公式KdBの科目一覧CSVの読み取りを検証する。"""

import runpy
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/generate-course-types.py"
sections = runpy.run_path(str(SCRIPT))["sections"]


class CourseTypesTest(unittest.TestCase):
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
