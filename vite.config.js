import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// npm run build        → dist/        （放到網頁伺服器 / GitHub Pages）
// npm run build:single → dist-single/ （單一 HTML 檔，雙擊即可離線使用）
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile()] : [],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096,
  },
  optimizeDeps: { exclude: ['manifold-3d'] },
}));
