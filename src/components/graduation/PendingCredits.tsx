import { type Component, Show } from "solid-js";

export const PendingCredits: Component<{ credits: number }> = (props) => (
  <Show when={props.credits > 0}>
    <span class="credit-pending font-semibold" title="履修中">
      <span class="sr-only">履修中</span>+{props.credits}
    </span>
  </Show>
);
