import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// v33: elke build krijgt een uniek nummer, en er wordt een version.json
// meegebouwd. De app checkt die periodiek en toont "nieuwe versie
// beschikbaar" zodra er een nieuwe deploy live staat - open tabbladen
// draaien anders dagenlang oude code.
const buildId = Date.now().toString()

function versionFile() {
  return {
    name: 'reachconnect-version-file',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ build: buildId })
      })
    }
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile()],
  base: '/',
  // v181: vaste bibliotheken in eigen bestanden. Die veranderen bijna nooit,
  // dus de browser (en de telefoon) houdt ze na een deploy gewoon in de cache.
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('@supabase') || id.includes('iceberg-js')) return 'vendor-supabase'
          if (id.includes('framer-motion') || id.includes('motion-dom') || id.includes('motion-utils')) return 'vendor-motion'
          if (id.includes('react-router') || id.includes('@remix-run')) return 'vendor-router'
          if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) return 'vendor-react'
          if (id.includes('lucide-react')) return 'vendor-icons'
        }
      }
    }
  },
  define: {
    __BUILD_ID__: JSON.stringify(buildId)
  }
})
