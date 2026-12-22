import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { ClerkAppWrapper } from './components/ClerkGoogleAuth.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AuthProvider>
    <ClerkAppWrapper>
      <App />
    </ClerkAppWrapper>
  </AuthProvider>
);
