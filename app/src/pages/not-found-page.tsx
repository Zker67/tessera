import { useNavigate } from "@tanstack/react-router";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

// 地址不对应任何页面时。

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
