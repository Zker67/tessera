// 续费方式（SV12）的小工具：纯函数，不引用请求层，单元测试和各页面都可以直接用。

/** 自动续费和手动续费下一期都还要付钱（预计扣费 / 计划支出）。 */
export function renews(mode: string | null | undefined): boolean {
  return mode === "auto" || mode === "manual";
}

/** 要付钱的提醒事件：自动续费的预计扣费、手动续费的付款日。 */
export function isPaymentEvent(eventType: string): boolean {
  return eventType === "charge" || eventType === "manual_renewal";
}
