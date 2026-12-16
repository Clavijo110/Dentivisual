import { create } from 'zustand';

export type InspectorTab = 'components' | 'teeth' | 'progress' | 'appearance' | 'tools' | 'graphics' | 'model';
export type SlotId = 'A' | 'B';

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'success';
  text: string;
}

interface UIState {
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  immersive: boolean;
  presentation: boolean;
  compare: boolean;
  activeSlot: SlotId;
  syncCameras: boolean;
  viewsOpen: boolean;
  helpOpen: boolean;
  settingsOpen: boolean;
  dragging: boolean;
  toasts: Toast[];
  fullscreen: boolean;
  canInstall: boolean;
  set: (p: Partial<Omit<UIState, 'set' | 'toast' | 'dismissToast'>>) => void;
  toast: (kind: Toast['kind'], text: string) => void;
  dismissToast: (id: number) => void;
}

let toastId = 1;

export const useUI = create<UIState>((set, get) => ({
  inspectorOpen: typeof window !== 'undefined' ? window.innerWidth >= 1100 : true,
  inspectorTab: 'components',
  immersive: false,
  presentation: false,
  compare: false,
  activeSlot: 'A',
  syncCameras: true,
  viewsOpen: false,
  helpOpen: false,
  settingsOpen: false,
  dragging: false,
  toasts: [],
  fullscreen: false,
  canInstall: false,
  set: (p) => set(p),
  toast: (kind, text) => {
    const id = toastId++;
    set({ toasts: [...get().toasts.slice(-3), { id, kind, text }] });
    window.setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));
