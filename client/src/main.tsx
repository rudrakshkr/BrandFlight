import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import './index.css'
import './styles/access.css'
import './styles/studio.css'
import './styles/campaigns.css'
import './styles/management.css'
import App from './App'
import ReleasePassportVerificationPage from './ReleasePassportVerificationPage'

const router = createBrowserRouter([
  { path: '/passport/:passportId', element: <ReleasePassportVerificationPage /> },
  { path: '*', element: <App /> },
])
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
