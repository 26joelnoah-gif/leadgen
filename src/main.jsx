import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { installGlobalErrorHandlers } from './lib/errorLog.js'
import './index.css'
import './styles/polish.css' // v103: afwerking bord, werkbalk, projecten
import './styles/design-v2.css' // v105: nieuw design, alleen actief bij <html data-design="v2">
import './styles/skin-glas.css' // v163: laag Glas boven v2, alleen actief bij <html data-skin="glas">
import './styles/scrollbars.css' // v194: dunne schuifbalken, alleen actief bij <html data-schuif="eigen">
import { applySchuifbalk } from './lib/schuifbalk.js'

// Vangt fouten op die buiten React ontstaan (losse promises, event-handlers).
installGlobalErrorHandlers()
applySchuifbalk() // v194: voor de eerste render, zodat er geen brede balk flitst

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary naam="app">
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
// v181: service worker (app op het beginscherm, snel opstarten). Alleen in de
// live versie; in dev zou hij oude bestanden kunnen vasthouden.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* geen SW = gewoon zonder */ })
  })
}
