import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { WagmiProvider } from 'wagmi';
import { QueryClientProvider } from '@tanstack/react-query';
import { config, queryClient } from './config/wagmi';
import { WalletProvider } from './context/WalletContext';
import App from './App';
import './styles/theme.css';
import './styles/workspace.css';
import './styles/interactions.css';
import { installActionPresentation } from './utils/actionPresentation.js';

installActionPresentation(document, window);

const onVis = () => document.documentElement.classList.toggle('tab-hidden', document.hidden);
onVis();
document.addEventListener('visibilitychange', onVis);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <WalletProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </WalletProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </React.StrictMode>
);
