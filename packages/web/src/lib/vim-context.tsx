import { createContext, useContext } from 'react';

export interface VimContextValue {
  readonly vimMode: boolean;
  readonly toggleVimMode: () => void;
}

const VimContext = createContext<VimContextValue>({
  vimMode: false,
  toggleVimMode: () => {}
});

export const VimProvider = VimContext.Provider;

export function useGlobalVimMode(): VimContextValue {
  return useContext(VimContext);
}
