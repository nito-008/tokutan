import { A } from "@solidjs/router";

export default function NotFound() {
  return (
    <main class="text-center mx-auto text-page-muted p-4">
      <h1 class="text-6xl text-page-title font-thin uppercase my-16">Not Found</h1>
      <p class="my-4">
        <A href="/" class="text-page-link hover:underline">
          Home
        </A>
      </p>
    </main>
  );
}
