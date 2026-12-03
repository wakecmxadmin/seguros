import { useEffect, useState } from 'react';

/**
 * `useState` que sobrevive a sair e voltar para a tela durante a sessão do
 * navegador (`sessionStorage`). A chave deve incluir o id do usuário, para que
 * duas pessoas no mesmo navegador não herdem as preferências uma da outra.
 *
 * O valor salvo é mesclado sobre o inicial: campos novos ganham o padrão em vez
 * de ficarem `undefined` depois de uma atualização da tela.
 */
export function useSessionState<T extends object>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = sessionStorage.getItem(key);
      return saved ? { ...initial, ...JSON.parse(saved) } : initial;
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Armazenamento indisponível (modo privado, cota): segue só em memória.
    }
  }, [key, value]);

  return [value, setValue] as const;
}
