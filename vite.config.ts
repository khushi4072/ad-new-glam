import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // vendor code changes rarely, so browsers keep it cached between deploys
        manualChunks: { supabase: ["@supabase/supabase-js"], react: ["react", "react-dom"], icons: ["lucide-react"] },
      },
    },
  },
});
