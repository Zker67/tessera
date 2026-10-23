import { z } from "zod";
import { currencySchema, decimalSchema, flexDateSchema } from "./values.ts";

// 可空文本：空字符串视为清空（null）
export const optText = (max = 2000) =>
  z
    .string()
    .max(max)
    .transform((v) => {
      const t = v.trim();
      return t === "" ? null : t;
    })
    .nullable()
    .optional();

export const reqText = (max = 200) => z.string().trim().min(1, "不能为空").max(max);

export const optUrl = () =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "应为 http(s) 链接")
    .nullable()
    .optional();

export const optDate = () => flexDateSchema.nullable().optional();
export const optDecimal = () => decimalSchema.nullable().optional();
export const optCurrency = () => currencySchema.nullable().optional();
export const optNumber = () => z.number().finite().nullable().optional();
export const optInt = (min = 0) => z.number().int().min(min).nullable().optional();
export const optEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values).optional();
export const refId = (prefix: string) =>
  z
    .string()
    .trim()
    .refine((v) => v.startsWith(`${prefix}_`), `应为 ${prefix}_ 开头的记录 ID`);
export const optRefId = (prefix: string) => refId(prefix).nullable().optional();
