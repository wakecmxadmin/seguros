import { create } from 'zustand';

export type Theme = 'light' | 'dark';

// Mesma chave lida pelo script inline do index.html (evita o "flash" claro ao abrir).
const STORAGE_KEY = 'theme';

const media = window.matchMedia('(prefers-color-scheme: dark)');

/** Escolha explícita do usuário; `null` = ainda não escolheu, segue o sistema. */
function readStored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // localStorage indisponível (aba privada, bloqueio) — segue o sistema
  }
  return null;
}

function apply(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

interface ThemeState {
  theme: Theme;
  toggle: () => void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  theme: readStored() ?? (media.matches ? 'dark' : 'light'),
  toggle() {
    const theme: Theme = get().theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // sem persistência — vale só para esta aba
    }
    apply(theme);
    set({ theme });
  },
}));

apply(useTheme.getState().theme);

// Enquanto o usuário não escolher, acompanha a troca de tema do sistema.
media.addEventListener('change', (event) => {
  if (readStored()) return;
  const theme: Theme = event.matches ? 'dark' : 'light';
  apply(theme);
  useTheme.setState({ theme });
});
