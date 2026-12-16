import { useEffect, useRef, useState } from 'react';
import { FolderOpen, TriangleAlert, X } from 'lucide-react';
import type { Session } from '../app/Session';
import { SessionContext, useSessionObj, useSessionState } from '../app/useSession';
import { openFilePicker } from '../app/files';
import { useUI } from '../state/ui';
import { usePrefs } from '../state/prefs';
import { ViewCube } from './ViewCube';
import { useMemo } from 'react';
import { displacement } from '../core/plan';
import { Timeline } from './Timeline';
import { Odontogram } from './Odontogram';
import { AnnotationLayer } from './AnnotationLayer';
import { Button, fmtCompact } from './controls';

const STAGE_LABEL = { reading: 'Leyendo archivo', parsing: 'Procesando geometría', building: 'Preparando escena' } as const;

export function Pane({ session }: { session: Session }) {
  const host = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const compare = useUI((s) => s.compare);
  const active = useUI((s) => s.activeSlot === session.id);
  const immersive = useUI((s) => s.immersive);

  useEffect(() => {
    session.attach(host.current!);
    return () => session.detach();
  }, [session]);

  return (
    <SessionContext.Provider value={session}>
      <section
        className="pane"
        data-slot={session.id}
        data-active={compare && active}
        data-testid={`pane-${session.id}`}
        onPointerDownCapture={() => useUI.getState().set({ activeSlot: session.id })}
        onDragOver={(e) => {
          if (e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();
            setOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const files = [...(e.dataTransfer?.files ?? [])];
          if (files.length) {
            useUI.getState().set({ activeSlot: session.id });
            void session.loadFiles(files);
          }
        }}
      >
        <div
          ref={host}
          className="viewport"
          tabIndex={0}
          role="application"
          aria-label={`Visor 3D${compare ? ` ${session.id}` : ''}. Flechas: girar. Mayús más flechas: desplazar. Más y menos: zoom.`}
          data-testid={`viewport-${session.id}`}
        />
        <div className="vignette" aria-hidden="true" />
        <PaneHeader />
        <EmptyState />
        <LoadingOverlay />
        <ErrorNotice />
        <ContextNotice />
        <AnnotationLayer />
        {!immersive && <ToolHint />}
        {!immersive && (
          <div className="cube-slot">
            <ViewCube />
          </div>
        )}
        <StatusReadout />
        <TimelineSlot />
        {!immersive && <ToothMap />}
        {over && (
          <div className="drop-overlay" aria-hidden="true">
            <span>Suelta para abrir el modelo</span>
          </div>
        )}
      </section>
    </SessionContext.Provider>
  );
}

/** Mapa dental flotante: elegir un diente sin abrir el panel. Se puede ocultar; en móvil solo está en el panel. */
function ToothMap() {
  const has = useSessionState((s) => s.teethSource !== 'none' && Object.keys(s.teeth).length > 0);
  const show = usePrefs((p) => p.showToothMap);
  const plan = useSessionState((s) => s.info?.plan);
  const moved = useMemo(() => {
    const set = new Set<string>();
    if (plan) for (const [t, poses] of Object.entries(plan.poses)) { const d = displacement(poses[poses.length - 1]); if (d.distance > 1e-6 || d.angleDeg > 0.01) set.add(t); }
    return set;
  }, [plan]);
  if (!has) return null;
  if (!show) {
    return (
      <button type="button" className="toothmap-pill" onClick={() => usePrefs.getState().set({ showToothMap: true })} data-testid="toothmap-open">
        Mostrar dientes
      </button>
    );
  }
  return (
    <div className="toothmap" data-testid="toothmap">
      <button type="button" className="mini-x toothmap-x" aria-label="Ocultar el mapa dental" onClick={() => usePrefs.getState().set({ showToothMap: false })}>
        <X size={13} />
      </button>
      <Odontogram testPrefix="map-tooth" moved={moved} />
    </div>
  );
}

function TimelineSlot() {
  const has = useSessionState((s) => s.stageCount > 0);
  if (!has) return null;
  return (
    <div className="timeline-slot">
      <Timeline />
    </div>
  );
}

function PaneHeader() {
  const session = useSessionObj();
  const compare = useUI((s) => s.compare);
  const name = useSessionState((s) => s.info?.name);
  if (!compare) return null;
  return (
    <div className="pane-header">
      <span className="pane-tag">{session.id}</span>
      <span className="pane-name">{name ?? 'Sin modelo'}</span>
      {session.id === 'B' && (
        <button type="button" className="mini-x" aria-label="Cerrar comparación" onClick={() => useUI.getState().set({ compare: false, activeSlot: 'A' })}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function EmptyState() {
  const session = useSessionObj();
  const status = useSessionState((s) => s.status);
  const hasModel = useSessionState((s) => !!s.info);
  const ready = useSessionState((s) => s.engineReady);
  if (hasModel || status === 'loading' || !ready) return null;
  const dev = __E2E__ || import.meta.env.DEV;
  return (
    <div className="empty" data-testid={`empty-${session.id}`}>
      <svg className="reticle" viewBox="0 0 120 120" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
          <path d="M14 38V14h24M82 14h24v24M106 82v24H82M38 106H14V82" />
          <circle cx="60" cy="60" r="22" opacity=".45" />
          <path d="M60 30v14M60 76v14M30 60h14M76 60h14" opacity=".7" />
          <circle cx="60" cy="60" r="2.2" fill="currentColor" stroke="none" />
        </g>
      </svg>
      <h1>Abre un modelo 3D</h1>
      <p className="empty-sub">Arrastra un archivo aquí o selecciónalo desde tu equipo.</p>
      <Button variant="primary" icon={FolderOpen} onClick={() => openFilePicker(session.id)} testId={`open-${session.id}`}>
        Abrir archivo
      </Button>
      <p className="empty-fine">
        GLB · GLTF · STL · OBJ · PLY
        <br />
        El archivo se procesa en este navegador y no se envía a ningún servidor.
      </p>
      {dev && (
        <button
          type="button"
          className="link-dev"
          data-testid="load-demo"
          onClick={async () => {
            const { makeFixture } = await import('../app/devtools');
            void session.loadFiles([makeFixture('demo-glb', 4)]);
          }}
        >
          Cargar escena de prueba (solo desarrollo)
        </button>
      )}
    </div>
  );
}

function LoadingOverlay() {
  const session = useSessionObj();
  const status = useSessionState((s) => s.status);
  const progress = useSessionState((s) => s.progress);
  const name = useSessionState((s) => s.loadingName);
  if (status !== 'loading' || !progress) return null;
  const f = progress.fraction;
  return (
    <div className="loading" role="status" aria-live="polite" data-testid="loading">
      <div className="loading-row">
        <span className="loading-label">
          {STAGE_LABEL[progress.stage]}
          {name ? <em> · {name}</em> : null}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => session.cancelLoad()}>
          Cancelar
        </button>
      </div>
      <div className={`bar ${f === null ? 'indeterminate' : ''}`} aria-hidden="true">
        <i style={f === null ? undefined : { width: `${Math.round(f * 100)}%` }} />
      </div>
    </div>
  );
}

function ErrorNotice() {
  const session = useSessionObj();
  const error = useSessionState((s) => s.error);
  if (!error) return null;
  return (
    <div className="notice notice-error" role="alert" data-testid="import-error">
      <TriangleAlert size={18} aria-hidden="true" />
      <div>
        <strong>{error.title}</strong>
        <p>{error.message}</p>
        {error.hint && <p className="hint">{error.hint}</p>}
      </div>
      <button type="button" className="mini-x" aria-label="Cerrar aviso" onClick={() => session.dismissError()}>
        <X size={14} />
      </button>
    </div>
  );
}

function ContextNotice() {
  const lost = useSessionState((s) => s.contextLost);
  if (!lost) return null;
  return (
    <div className="notice notice-warn" role="status" data-testid="context-lost">
      <TriangleAlert size={18} aria-hidden="true" />
      <div>
        <strong>Se interrumpió el motor gráfico</strong>
        <p>Recuperando la vista. Si no vuelve, recarga la página.</p>
      </div>
    </div>
  );
}

function ToolHint() {
  const tool = useSessionState((s) => s.tool);
  const pending = useSessionState((s) => s.pending);
  const ready = useSessionState((s) => s.status === 'ready');
  if (!ready || tool === 'navigate') return null;
  const text =
    tool === 'measure'
      ? pending
        ? 'Haz clic en el segundo punto'
        : 'Haz clic en el primer punto sobre la superficie'
      : tool === 'marker'
        ? 'Haz clic en la superficie para colocar un marcador'
        : 'Ajusta los planos de sección en el panel Herramientas';
  return (
    <div className="tool-hint" role="status">
      {text}
      <kbd>Esc</kbd>
    </div>
  );
}

function StatusReadout() {
  const info = useSessionState((s) => s.info);
  const fps = useSessionState((s) => s.fps);
  const profile = useSessionState((s) => s.profile);
  const pickingReady = useSessionState((s) => s.pickingReady);
  const showStats = usePrefs((p) => p.showStats);
  const quality = usePrefs((p) => p.quality);
  const immersive = useUI((s) => s.immersive);
  if (!info || immersive) return null;
  const names = { performance: 'Rendimiento', balanced: 'Equilibrado', high: 'Alta calidad' } as Record<string, string>;
  return (
    <div className="status" data-testid="status">
      <span>{fmtCompact(info.stats.triangles)} triángulos</span>
      <span>{quality === 'auto' ? `Auto · ${names[profile]}` : names[profile]}</span>
      {showStats && <span className="num">{fps ? `${fps} fps` : 'en reposo'}</span>}
      {!pickingReady && <span className="dim">indexando selección…</span>}
    </div>
  );
}
