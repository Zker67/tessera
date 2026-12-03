// 币种选择器的候选：常用的排在前面，可以按代码或中文名搜索；列表里没有的也能直接输入 3 位代码。
// 不设默认币种：空币种表示未知，不会默认成 USD 或 CNY（AGENTS.md 不变量）。

export const COMMON_CURRENCIES = ["CNY", "USD", "EUR", "HKD", "JPY", "GBP"];

export const CURRENCY_NAMES: Record<string, string> = {
  CNY: "人民币",
  USD: "美元",
  EUR: "欧元",
  HKD: "港币",
  JPY: "日元",
  GBP: "英镑",
  AUD: "澳元",
  CAD: "加元",
  CHF: "瑞士法郎",
  SGD: "新加坡元",
  TWD: "新台币",
  MOP: "澳门元",
  KRW: "韩元",
  INR: "印度卢比",
  THB: "泰铢",
  MYR: "马来西亚林吉特",
  IDR: "印尼盾",
  PHP: "菲律宾比索",
  VND: "越南盾",
  NZD: "新西兰元",
  RUB: "俄罗斯卢布",
  TRY: "土耳其里拉",
  BRL: "巴西雷亚尔",
  MXN: "墨西哥比索",
  ARS: "阿根廷比索",
  ZAR: "南非兰特",
  AED: "阿联酋迪拉姆",
  SAR: "沙特里亚尔",
  SEK: "瑞典克朗",
  NOK: "挪威克朗",
  DKK: "丹麦克朗",
  PLN: "波兰兹罗提",
  CZK: "捷克克朗",
  HUF: "匈牙利福林",
  ILS: "以色列新谢克尔",
  EGP: "埃及镑",
  NGN: "尼日利亚奈拉",
  PKR: "巴基斯坦卢比",
  UAH: "乌克兰格里夫纳",
};

/** 候选列表：常用币种在前，其余按代码排序；当前值不在列表里时也列出来。 */
export function currencyOptions(
  current?: string | null,
): { value: string; label: string; detail?: string }[] {
  const rest = Object.keys(CURRENCY_NAMES)
    .filter((c) => !COMMON_CURRENCIES.includes(c))
    .sort();
  const codes = [...COMMON_CURRENCIES, ...rest];
  if (current && !codes.includes(current)) codes.unshift(current);
  return codes.map((code) => ({ value: code, label: code, detail: CURRENCY_NAMES[code] }));
}

export function currencyName(code: string | null | undefined): string | null {
  return code ? (CURRENCY_NAMES[code] ?? null) : null;
}
