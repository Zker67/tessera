import { cn } from "cn";
import { Switch as SwitchPrimitive } from "@animate-ui/react/primitives/base-ui/switch";

// 开关：打开为绿色。手机 52 × 32，桌面 40 × 24。

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

export function Switch({ checked, onCheckedChange, disabled, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v)}
      disabled={disabled}
      {...props}
      className={cn(
        "relative inline-flex h-8 w-[52px] shrink-0 cursor-pointer items-center rounded-full bg-line p-[3px] transition-colors duration-200 ease-ui",
        "data-[checked]:bg-green focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
        "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 desk:h-6 desk:w-10 desk:p-0.5",
      )}
    >
      <SwitchPrimitive.Thumb className="block size-[26px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] data-[checked]:translate-x-5 desk:size-5 desk:data-[checked]:translate-x-4" />
    </SwitchPrimitive.Root>
  );
}
