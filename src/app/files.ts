import { sessions } from './Session';
import { useUI, type SlotId } from '../state/ui';

let input: HTMLInputElement | null = null;
let target: SlotId = 'A';

export function registerFileInput(el: HTMLInputElement | null) {
  input = el;
}

/** Abre el selector de archivos del sistema para el panel indicado (debe llamarse desde un gesto del usuario). */
export function openFilePicker(slot: SlotId = useUI.getState().activeSlot) {
  target = slot;
  input?.click();
}

export function onFilesChosen(list: FileList | null) {
  const files = list ? [...list] : [];
  if (input) input.value = '';
  if (files.length) void sessions[target].loadFiles(files);
}
