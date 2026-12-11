import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import type { SubscriptionView } from "./types";

// 测试在 Node 里跑，没有 DOM：用最小的桩替代 document.startViewTransition、matchMedia 和票根元素。

interface FakeEl {
  name: string;
  style: { setProperty: (k: string, v: string) => void; removeProperty: (k: string) => void };
  closest: (selector: string) => FakeEl | null;
}

function ticketEl(): FakeEl {
  const el: FakeEl = {
    name: "",
    style: {
      setProperty: (_k, v) => void (el.name = v),
      removeProperty: () => void (el.name = ""),
    },
    closest: (selector) => (selector === ".ticket" ? el : null),
  };
  return el;
}

/** 票根里的标题按钮：closest(".ticket") 找到外面的票根 */
function childOf(ticket: FakeEl): FakeEl {
  return { ...ticketEl(), closest: (selector) => (selector === ".ticket" ? ticket : null) };
}

const g = globalThis as Record<string, unknown>;
let reduced = false;
let supported = true;
const saved = { document: g.document, window: g.window };

beforeEach(() => {
  reduced = false;
  supported = true;
  g.document = {
    get startViewTransition() {
      return supported ? () => undefined : undefined;
    },
  };
  g.window = { matchMedia: () => ({ matches: reduced }) };
});

afterEach(() => {
  g.document = saved.document;
  g.window = saved.window;
});

const sub = (id: string) => ({ id }) as SubscriptionView;

test("手机上给点中的票根起名，并记下种子", async () => {
  const { FLIGHT_NAME, prepareTicketFlight, ticketFlightSeed } = await import("./ticket-flight");
  const ticket = ticketEl();
  expect(prepareTicketFlight(false, childOf(ticket) as unknown as EventTarget, sub("a"))).toBe(
    true,
  );
  expect(ticket.name).toBe(FLIGHT_NAME);
  expect(ticketFlightSeed("a")?.id).toBe("a");
  expect(ticketFlightSeed("b")).toBeNull();
});

test("再点另一张时先清掉上一张的名字，同一时刻只有一张票根带名字", async () => {
  const { prepareTicketFlight } = await import("./ticket-flight");
  const first = ticketEl();
  const second = ticketEl();
  prepareTicketFlight(false, first as unknown as EventTarget, sub("a"));
  prepareTicketFlight(false, second as unknown as EventTarget, sub("b"));
  expect(first.name).toBe("");
  expect(second.name).not.toBe("");
});

test("桌面、不支持视图过渡、减少动态效果时不飞，也不留种子", async () => {
  const { prepareTicketFlight, ticketFlightSeed } = await import("./ticket-flight");
  const cases: [string, () => void, boolean][] = [
    ["桌面", () => undefined, true],
    ["不支持", () => void (supported = false), false],
    ["减少动态效果", () => void (reduced = true), false],
  ];
  for (const [label, setup, desktop] of cases) {
    supported = true;
    reduced = false;
    setup();
    const ticket = ticketEl();
    expect(prepareTicketFlight(desktop, ticket as unknown as EventTarget, sub("a")), label).toBe(
      false,
    );
    expect(ticket.name, label).toBe("");
    expect(ticketFlightSeed("a"), label).toBeNull();
  }
});

test("点中的元素不在票根里时不飞", async () => {
  const { prepareTicketFlight } = await import("./ticket-flight");
  const loose = { ...ticketEl(), closest: () => null };
  expect(prepareTicketFlight(false, loose as unknown as EventTarget, sub("a"))).toBe(false);
  expect(prepareTicketFlight(false, null, sub("a"))).toBe(false);
});
