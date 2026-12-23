import * as v from "valibot";

/**
 * 共通スキーマ定義
 */

export const NonNegativeNumberSchema = v.pipe(v.number(), v.minValue(0));

// 空でない識別子
export const IdSchema = v.pipe(v.string(), v.minLength(1));
export type Id = v.InferOutput<typeof IdSchema>;

// toISOString() が出力する秒・タイムゾーンを含む日時に、分精度の isoDateTime は使えない。
export const DateTimeSchema = v.pipe(v.string(), v.isoTimestamp());
export type DateTime = v.InferOutput<typeof DateTimeSchema>;

// 年度
export const YearSchema = v.pipe(v.number(), v.integer(), v.minValue(1900), v.maxValue(2100));
export type Year = v.InferOutput<typeof YearSchema>;

// バージョン文字列
export const VersionSchema = v.pipe(v.string(), v.minLength(1));
export type Version = v.InferOutput<typeof VersionSchema>;
