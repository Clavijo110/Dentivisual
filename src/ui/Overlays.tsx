import { useEffect } from 'react';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useUI } from '../state/ui';
import { isIos, isStandalone } from '../pwa/register';

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          {t.kind === 'error' ? <TriangleAlert size={16} /> : t.kind === 'success' ? <CheckCircle2 size={16} /> : <Info size={16} />}
          <span>{t.text}</span>
          <button type="button" className="mini-x" aria-label="Cerrar notificación" onClick={() => useUI.getState().dismissToast(t.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['O', 'Abrir archivo'],
  ['F', 'Encuadrar modelo'],
  ['R', 'Restablecer vista'],
  ['1 – 9, 0', 'Perspectivas predefinidas'],
  ['P', 'Perspectiva / ortográfica'],
  ['M', 'Medir distancia'],
  ['N', 'Colocar marcador'],
  ['X', 'Plano de sección'],
  ['G', 'Modo enfoque'],
  ['H', 'Ocultar selección'],
  ['I', 'Aislar selección'],
  ['C', 'Capturar imagen'],
  ['Z', 'Modo inmersivo'],
  ['Espacio', 'Reproducir etapas / girar en presentación'],
  [', .', 'Etapa anterior / siguiente'],
  ['\\', 'Mostrar u ocultar panel'],
  ['Esc', 'Cancelar / salir'],
  ['← ↑ → ↓', 'Girar (Mayús: desplazar)'],
  ['+  −', 'Zoom'],
];

export function HelpDialog() {
  const open = useUI((s) => s.helpOpen);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && useUI.getState().set({ helpOpen: false });
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={() => useUI.getState().set({ helpOpen: false })}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Atajos de teclado" onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <h2>Atajos y gestos</h2>
          <button type="button" className="mini-x" aria-label="Cerrar" autoFocus onClick={() => useUI.getState().set({ helpOpen: false })}>
            <X size={16} />
          </button>
        </header>
        <dl className="shortcuts">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k}>
              <dt><kbd>{k}</kbd></dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
        <p className="panel-note">
          Ratón: arrastra para girar, clic derecho o Mayús para desplazar, rueda para zoom hacia el puntero, doble clic para fijar el punto de giro.
          Táctil: un dedo gira; dos dedos acercan y desplazan.
        </p>
        {!isStandalone() && (
          <p className="panel-note" data-testid="install-hint">
            {isIos()
              ? 'Para usarla como app en iPhone o iPad: Compartir → «Añadir a pantalla de inicio».'
              : 'Para usarla como app: menú del navegador → «Instalar app» (o el botón de descarga de la barra superior).'}
          </p>
        )}
        <p className="panel-note">Dentivisual es una herramienta de visualización. No realiza diagnósticos ni está validada clínicamente.</p>
      </div>
    </div>
  );
}
