import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { ProjectProvider } from './context/ProjectContext.tsx'
import { SessionProvider } from './context/SessionContext.tsx'
import { DemoModeProvider } from './context/DemoModeContext.tsx'
import { JobQueueProvider } from './context/JobQueueContext.tsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DemoModeProvider>
      <ProjectProvider>
        <JobQueueProvider>
          <SessionProvider>
            <App />
          </SessionProvider>
        </JobQueueProvider>
      </ProjectProvider>
    </DemoModeProvider>
  </React.StrictMode>,
)
