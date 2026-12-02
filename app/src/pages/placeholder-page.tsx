import { useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  ChartColumn,
  Compass,
  Database,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useDesktopLayout } from "@/lib/platform";

// G4 的占位页：近期、花费、资料在 G5 实现，先保证导航、外壳和路由走得通。

const PAGES: Record<"upcoming" | "spending" | "library", { icon: LucideIcon; text: string }> = {
  upcoming: { icon: CalendarDays, text: "近期页在 G5 实现" },
  spending: { icon: ChartColumn, text: "花费页在 G5 实现" },
  library: { icon: Database, text: "资料页在 G5 实现" },
};

export function PlaceholderPage({ page }: { page: keyof typeof PAGES }) {
  const desktop = useDesktopLayout();
  const navigate = useNavigate();
  const { icon, text } = PAGES[page];
  return (
    <EmptyState
      icon={icon}
      text={text}
      className={desktop ? "h-full" : "pt-16"}
      action={{
        label: "看订阅",
        icon: Ticket,
        variant: "secondary",
        onClick: () => void navigate({ to: "/subscriptions" }),
      }}
    />
  );
}

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <EmptyState
      icon={Compass}
      text="没有这个页面"
      className="min-h-dvh"
      action={{
        label: "回到首页",
        variant: "secondary",
        onClick: () => void navigate({ to: "/" }),
      }}
    />
  );
}
