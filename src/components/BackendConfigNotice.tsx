import { AlertTriangle } from 'lucide-react';
import { API_CONFIG } from '../services/apiConfig';

/**
 * Rendered ONLY when VITE_API_BASE_URL or VITE_WS_BASE_URL is missing or invalid.
 * Keeps the existing UI completely untouched when environment variables are configured.
 */
export function BackendConfigNotice() {
  const message = API_CONFIG.configError || API_CONFIG.wsConfigError;
  if (API_CONFIG.isConfigured && API_CONFIG.isWsConfigured) {
    return null;
  }

  return (
    <div
      role="alert"
      className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2.5 text-xs text-amber-200"
    >
      <div className="max-w-7xl mx-auto flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span>
          <strong className="font-semibold text-amber-100">Configuration required:</strong>{' '}
          {message}
        </span>
      </div>
    </div>
  );
}
