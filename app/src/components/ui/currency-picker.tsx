import { Coins } from "lucide-react";
import { currencyOptions } from "@/lib/currencies";
import { notify } from "@/lib/toast";
import { Combobox } from "./combobox";

// 币种选择器：按代码或中文名搜索，常用币种在前；列表里没有的直接输入 3 位代码使用。
// 没有默认值；选「币种未知」就是空（不会被当成 USD 或 CNY）。

export interface CurrencyPickerProps {
  value: string;
  onValueChange: (value: string) => void;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
  disabled?: boolean;
  className?: string;
  /** 必填时不提供「币种未知」 */
  required?: boolean;
}

export function CurrencyPicker({ value, required = false, ...props }: CurrencyPickerProps) {
  return (
    <Combobox
      value={value}
      options={currencyOptions(value)}
      placeholder={required ? "选择币种" : "币种未知"}
      icon={Coins}
      clearable={!required}
      clearLabel="币种未知"
      createLabel={(q) => `使用「${q.toUpperCase()}」`}
      onCreate={async (q) => {
        if (!/^[A-Za-z]{3}$/.test(q)) {
          notify.error("币种是 3 个字母的代码，例如 USD");
          throw new Error("invalid currency");
        }
        return q.toUpperCase();
      }}
      {...props}
    />
  );
}
