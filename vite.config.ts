import { solidStart } from "@solidjs/start/config";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { type Connect, defineConfig } from "vite";

export default defineConfig({
  plugins: [
    {
      name: "dev-compression",
      apply: "serve",
      async configureServer(server) {
        const { default: compression } = await import("compression");
        const compress = compression({
          // 既定の判定ではイベントストリームまで圧縮され、通知が遅れる可能性がある。
          filter(req, res) {
            const type = String(res.getHeader("Content-Type"));
            return (
              req.method === "GET" &&
              !req.headers.range &&
              res.statusCode === 200 &&
              /^(?:application\/(?:json|javascript)|text\/(?:javascript|css))(?:;|$)/i.test(type)
            );
          },
        });
        // 型定義は Express 専用だが、ここで使うのは Connect と共通の Node.js HTTP API のみ。
        server.middlewares.use(compress as Connect.NextHandleFunction);
      },
    },
    solidStart({ ssr: false }),
    tailwindcss(),
    nitro({ preset: "static", prerender: { routes: ["/"] } }),
  ],
});
