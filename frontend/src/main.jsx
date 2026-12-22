// En premier : console discrète en production (avant tout autre module)
import './utils/consoleDiscret'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import './styles/print.css'
import './i18n/config'
import { AuthProvider } from './contexts/AuthContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { LanguageProvider } from './contexts/LanguageContext'
import { registerServiceWorker } from './utils/pushNotificationHelper'
import ErrorBoundary from './components/ErrorBoundary'
import { installerTelechargementsAndroid, installerBarresAndroid } from './utils/androidApp'

// APK Android : enregistrement natif des fichiers téléchargés
installerTelechargementsAndroid()
// APK Android : barres système aux couleurs de l'interface
installerBarresAndroid()

// ✅ Enregistrer le Service Worker au démarrage
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    registerServiceWorker()
      .then(() => console.log('✅ Service Worker prêt'))
      .catch(err => console.error('❌ Erreur Service Worker:', err));
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)