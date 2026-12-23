import type { Component } from "solid-js";

export const Footer: Component = () => {
  return (
    <footer class="border-t bg-background">
      <div class="page-container flex flex-wrap justify-center gap-x-6 gap-y-2 py-6 text-center text-sm text-muted-foreground wrap-anywhere">
        <p class="w-full">
          <a
            href="https://www.tsukuba.ac.jp/education/ug-courses-directory/2024.html"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-foreground"
          >
            筑波大学 履修要覧（2024年度）
          </a>
          {" / "}
          <a
            href="https://kdb.tsukuba.ac.jp/"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-foreground"
          >
            筑波大学 KdB
          </a>
        </p>
        <p>
          Source:{" "}
          <a
            href="https://github.com/nito-008/tokutan"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-foreground"
          >
            https://github.com/nito-008/tokutan
          </a>
        </p>
        <p>
          Thanks to{" "}
          <a
            href="https://github.com/Make-IT-TSUKUBA/alternative-tsukuba-kdb"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-foreground"
          >
            alternative-tsukuba-kdb
          </a>
          {" / "}
          <a
            href="https://github.com/s7tya/kdb-crawler"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-foreground"
          >
            kdb-crawler
          </a>
        </p>
        <p>
          Developed by{" "}
          <a
            href="https://github.com/nito-008"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-foreground"
          >
            @nito-008
          </a>
        </p>
      </div>
    </footer>
  );
};
