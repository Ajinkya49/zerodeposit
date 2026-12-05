import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ClerkRootWrapper} from './components/ClerkAuthWidgets.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ClerkRootWrapper>
    <App />
  </ClerkRootWrapper>
);
