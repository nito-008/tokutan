import Settings from "lucide-solid/icons/settings";
import type { Component } from "solid-js";
import { Button } from "~/components/ui/button";

interface HeaderProps {
  onSettings: () => void;
}

export const Header: Component<HeaderProps> = (props) => {
  return (
    <header class="border-b bg-background">
      <div class="page-container flex min-h-14 items-center justify-between gap-4 py-2">
        <div class="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-4">
          <h1 class="font-keifont text-2xl whitespace-nowrap">とくたん！</h1>
          <span class="text-xs font-semibold text-muted-foreground sm:text-sm">
            筑波大学&nbsp;卒業要件チェッカー
          </span>
        </div>

        <Button variant="outline" size="sm" class="shrink-0 rounded-lg" onClick={props.onSettings}>
          <Settings class="size-4" aria-hidden="true" />
          <span>設定</span>
        </Button>
      </div>
    </header>
  );
};
