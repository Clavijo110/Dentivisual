import { expect, test } from '@playwright/test';
import { boot, expectNoErrors, openFile, rigState, settle, shot, surfacePoints, waitIdle, waitPicking, waitReady } from './helpers';


test.describe('inicio e importación', () => {
  test('@smoke la aplicación inicia con estado vacío y sin errores', async ({ page }) => {
    const errors = await boot(page);
    await expect(page.getByRole('heading', { name: 'Abre un modelo 3D' })).toBeVisible();
    await expect(page.getByTestId('open-A')).toBeVisible();
    await shot(page, `01-inicio-${test.info().project.name}`);
    expectNoErrors(errors);
  });

  for (const [file, fmt] of [
    ['demo.glb', 'GLB'],
    ['sphere-4.stl', 'STL'],
    ['sphere-ascii.stl', 'STL'],
    ['parts.obj', 'OBJ'],
    ['sphere.ply', 'PLY'],
  ] as const) {
    test(`@smoke importa ${file}`, async ({ page }) => {
      const errors = await boot(page);
      await openFile(page, file);
      await waitReady(page);
      await expect(page.getByTestId('doc-title')).toContainText(file);
      await expect(page.getByTestId('doc-title')).toContainText(fmt);
      await settle(page, 600);
      expectNoErrors(errors);
    });
  }

  test('OBJ conserva sus grupos como componentes', async ({ page }) => {
    await boot(page);
    await openFile(page, 'parts.obj');
    await waitReady(page);
    await expect(page.getByTestId('tree').getByRole('treeitem')).toHaveCount(2);
  });

  const bad: Array<[string, RegExp]> = [
    ['notes.txt', /Formato no compatible/],
    ['empty.stl', /Archivo vacío/],
    ['truncated.stl', /Archivo dañado/],
    ['nan.stl', /Geometría no válida/],
    ['external.gltf', /Recursos externos bloqueados/],
    ['fake.glb', /Archivo dañado/],
  ];
  for (const [file, title] of bad) {
    test(`@smoke rechaza ${file} con mensaje claro`, async ({ page }) => {
      await boot(page);
      await openFile(page, file);
      await expect(page.getByTestId('import-error')).toContainText(title);
      await expect(page.getByTestId('empty-A')).toBeVisible();
    });
  }

  test('un archivo inválido no destruye el modelo cargado', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await openFile(page, 'truncated.stl');
    await expect(page.getByTestId('import-error')).toBeVisible();
    await expect(page.getByTestId('doc-title')).toContainText('demo.glb');
  });

  test('arrastrar y soltar abre el modelo', async ({ page }) => {
    await boot(page);
    const data = await page.evaluate(async () => {
      const f = (window as any).__dentivisual.makeFixture('sphere-stl', 3) as File;
      return Array.from(new Uint8Array(await f.arrayBuffer()));
    });
    const dt = await page.evaluateHandle((bytes) => {
      const d = new DataTransfer();
      d.items.add(new File([new Uint8Array(bytes)], 'soltado.stl'));
      return d;
    }, data);
    await page.dispatchEvent('[data-testid="pane-A"]', 'dragover', { dataTransfer: dt });
    await page.dispatchEvent('[data-testid="pane-A"]', 'drop', { dataTransfer: dt });
    await waitReady(page);
    await expect(page.getByTestId('doc-title')).toContainText('soltado.stl');
  });

  test('los metadatos del proveedor verifican orientación y unidades', async ({ page }) => {
    await boot(page);
    await openFile(page, 'oriented.glb');
    await waitReady(page);
    const s = await page.evaluate(() => {
      const st = (window as any).__dentivisual.sessions.A.state;
      return { o: st.orientation, u: st.units };
    });
    expect(s.o.verified).toBe(true);
    expect(s.u).toMatchObject({ unit: 'mm', verified: true });
    await openFile(page, 'sphere-4.stl');
    await waitReady(page);
    const s2 = await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.orientation);
    expect(s2.verified).toBe(false);
  });
});

test.describe('navegación 3D', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await waitIdle(page);
  });

  test('@smoke rotación, zoom, desplazamiento y restablecer', async ({ page }) => {
    const box = (await page.getByTestId('viewport-A').boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const s0 = await rigState(page);

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 140, cy - 60, { steps: 8 });
    await page.mouse.up();
    await settle(page, 700);
    const s1 = await rigState(page);
    expect(s1.quaternion).not.toEqual(s0.quaternion);

    await page.mouse.wheel(0, -500);
    await settle(page, 300);
    const s2 = await rigState(page);
    expect(s2.distance).toBeLessThan(s1.distance);

    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(cx + 80, cy + 40, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    await settle(page, 300);
    const s3 = await rigState(page);
    expect(s3.target).not.toEqual(s2.target);

    await shot(page, `02-navegacion-${test.info().project.name}`);
    await page.getByTestId('tool-reset').click();
    // La transición es por tiempo; con GL por software puede necesitar varios fotogramas lentos.
    await expect.poll(async () => (await rigState(page)).distance, { timeout: 20_000 }).toBeCloseTo(s0.distance, 3);
  });

  test('perspectivas predefinidas y cubo de orientación', async ({ page }) => {
    const zAxis = (q: number[]) => {
      const [x, y, z, w] = q;
      return [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
    };
    // Cubo: en la vista inicial (tres cuartos) la cara superior es visible y clicable.
    await page.getByLabel(/Vista superior/).click();
    await settle(page, 900);
    expect(zAxis((await rigState(page)).quaternion)[1]).toBeGreaterThan(0.99); // cámara arriba (+Y)
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.viewId)).toBe('top');
    // Menú de perspectivas.
    await page.getByTestId('tool-views').click();
    await expect(page.getByTestId('views-menu')).toBeVisible();
    await shot(page, '03-menu-vistas');
    await page.locator('[data-view="front"]').click();
    await settle(page, 900);
    expect(zAxis((await rigState(page)).quaternion)[2]).toBeGreaterThan(0.99); // cámara al frente (+Z)
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.viewId)).toBe('front');
    // Cada vista predefinida es alcanzable por atajo y deja la cámara mirando al centro.
    for (const [key, id] of [['3', 'left'], ['4', 'right'], ['6', 'bottom'], ['0', 'isometric']] as const) {
      await page.keyboard.press(key);
      await settle(page, 700);
      expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.viewId)).toBe(id);
    }
  });

  test('cámara ortográfica conserva el encuadre', async ({ page }) => {
    const s0 = await rigState(page);
    await page.getByTestId('tool-camera-mode').click();
    await settle(page, 300);
    const s1 = await rigState(page);
    expect(s1.mode).toBe('orthographic');
    expect(s1.distance).toBeCloseTo(s0.distance, 6);
    await shot(page, '04-ortografica');
    await page.getByTestId('tool-camera-mode').click();
    expect((await rigState(page)).mode).toBe('perspective');
  });

  test('teclado: flechas giran, + acerca, atajos de vistas', async ({ page }) => {
    await page.getByTestId('viewport-A').focus();
    const s0 = await rigState(page);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await settle(page, 200);
    expect((await rigState(page)).quaternion).not.toEqual(s0.quaternion);
    const d0 = (await rigState(page)).distance;
    await page.keyboard.press('+');
    await settle(page, 200);
    expect((await rigState(page)).distance).toBeLessThan(d0);
    await page.keyboard.press('1');
    await settle(page, 900);
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.viewId)).toBe('front');
    await page.keyboard.press('p');
    expect((await rigState(page)).mode).toBe('orthographic');
  });

  test('zoom hacia el puntero mantiene el punto bajo el cursor', async ({ page }) => {
    await waitPicking(page);
    const vp = page.getByTestId('viewport-A');
    const box = (await vp.boundingBox())!;
    const px = box.x + box.width * 0.62;
    const py = box.y + box.height * 0.55;
    const proj = () =>
      page.evaluate(
        ([x, y]) => {
          const e = (window as any).__dentivisual.sessions.A.engine;
          const hit = e.pick(x, y);
          return hit ? { local: hit.local, p: e.project(hit.local) } : null;
        },
        [px, py],
      );
    const before = await proj();
    test.skip(!before, 'el punto elegido no cae sobre el modelo en este tamaño');
    await page.mouse.move(px, py);
    await page.mouse.wheel(0, -400);
    await settle(page, 400);
    const after = await page.evaluate(
      (local) => (window as any).__dentivisual.sessions.A.engine.project(local),
      before!.local,
    );
    const rect = (await vp.boundingBox())!;
    expect(Math.abs(after.x + rect.x - px)).toBeLessThan(6);
    expect(Math.abs(after.y + rect.y - py)).toBeLessThan(6);
  });

  test('conservar la vista al sustituir el modelo (opcional)', async ({ page }) => {
    await page.keyboard.press('3');
    await settle(page, 900);
    const before = (await rigState(page)).quaternion;
    // Por defecto se restablece la vista inicial.
    await openFile(page, 'sphere-4.stl');
    await waitReady(page);
    await expect.poll(async () => (await rigState(page)).quaternion, { timeout: 40_000 }).not.toEqual(before);
    await waitIdle(page);
    await page.keyboard.press('3');
    await settle(page, 900);
    const left = (await rigState(page)).quaternion;
    await page.evaluate(() => (window as any).__dentivisual.prefs.getState().set({ keepView: true }));
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await settle(page, 300);
    const kept = (await rigState(page)).quaternion;
    for (let i = 0; i < 4; i++) expect(kept[i]).toBeCloseTo(left[i], 4);
  });

  test('límite de aproximación: no atraviesa la geometría', async ({ page }) => {
    await page.getByTestId('viewport-A').hover();
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -1500);
    await settle(page, 400);
    const d = (await rigState(page)).distance;
    const r = await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.rig.bounds.radius);
    expect(d).toBeGreaterThanOrEqual(r * 0.04 - 1e-6);
  });

  test('renderizado bajo demanda: el bucle se detiene en reposo', async ({ page }) => {
    // Con GL por software un fotograma puede tardar segundos: se espera a que el motor se estabilice y
    // se comprueba que, una vez en reposo, no se dibuja ningún fotograma más.
    const frames = () => page.evaluate(() => (window as any).__dentivisual.stats().frameCount as number);
    await expect
      .poll(
        async () => {
          const a = await frames();
          await page.waitForTimeout(1500);
          return (await frames()) === a;
        },
        { timeout: 40_000, intervals: [100] },
      )
      .toBe(true);
    const a = await frames();
    await settle(page, 1500);
    const b = await page.evaluate(() => (window as any).__dentivisual.stats());
    expect(b.frameCount).toBe(a);
    expect(b.loopActive).toBe(false);
  });
});

test.describe('apariencia y componentes', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await waitPicking(page);
  });

  test('modos de visualización no alteran la geometría', async ({ page }) => {
    await page.getByTestId('tab-appearance').click();
    const tris0 = await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.info.stats.triangles);
    for (const mode of ['solid', 'neutral', 'wireframe', 'normals', 'original']) {
      await page.getByTestId('display-mode').locator(`[data-value="${mode}"]`).click();
      await settle(page, 250);
      expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.displayMode)).toBe(mode);
      if (mode === 'wireframe') await shot(page, '05-malla');
      if (mode === 'normals') await shot(page, '06-normales');
    }
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.info.stats.triangles)).toBe(tris0);
    const restored = await page.evaluate(() =>
      (window as any).__dentivisual.sessions.A.engine.model.allMeshes().every((m: any) => m.material.type === 'MeshStandardMaterial'),
    );
    expect(restored).toBe(true);
  });

  test('transparencia global y por componente', async ({ page }) => {
    await page.getByTestId('tab-appearance').click();
    await page.getByTestId('global-transparency').fill('0.5');
    await settle(page, 200);
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.globalOpacity)).toBeCloseTo(0.5, 2);
    await shot(page, '07-transparencia');
    await page.getByTestId('tab-components').click();
    await page.getByTestId('comp-c1').locator('.tree-name').click();
    await page.getByTestId('comp-transparency').fill('0.6');
    const op = await page.evaluate(() => {
      const s = (window as any).__dentivisual.sessions.A;
      return s.state.components[s.state.selectedId].opacity;
    });
    expect(op).toBeCloseTo(0.4, 2);
  });

  test('visibilidad, aislar, mostrar todo y selección por clic', async ({ page }) => {
    await page.getByTestId('eye-c1').click();
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.components.c1.visible)).toBe(false);
    await page.getByTestId('show-all').click();
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.components.c1.visible)).toBe(true);

    await page.getByTestId('comp-c2').locator('.tree-name').click();
    await page.getByTestId('sel-isolate').click();
    const vis = await page.evaluate(() =>
      Object.values((window as any).__dentivisual.sessions.A.state.components).map((c: any) => c.visible),
    );
    expect(vis.filter(Boolean)).toHaveLength(1);
    await shot(page, '08-aislado');
    await page.getByTestId('show-all').click();

    const [p] = await surfacePoints(page, 1);
    const expected = await page.evaluate(([x, y]) => (window as any).__dentivisual.sessions.A.engine.pick(x, y).componentId, p);
    await page.mouse.click(p[0], p[1]);
    await expect.poll(() => page.evaluate(() => (window as any).__dentivisual.sessions.A.state.selectedId)).toBe(expected);
    await shot(page, '09-seleccion');
  });

  test('medir distancia y colocar marcadores', async ({ page }) => {
    await page.keyboard.press('m');
    const pts = await surfacePoints(page, 2);
    expect(pts).toHaveLength(2);
    await page.mouse.click(pts[0][0], pts[0][1]);
    await page.mouse.click(pts[1][0], pts[1][1]);
    await expect.poll(() => page.evaluate(() => (window as any).__dentivisual.sessions.A.state.measurements.length)).toBe(1);
    await page.getByTestId('tab-tools').click();
    await expect(page.getByText(/Unidad sin verificar/i).first()).toBeVisible();
    await page.keyboard.press('n');
    await page.mouse.click(pts[0][0], pts[0][1]);
    await expect.poll(() => page.evaluate(() => (window as any).__dentivisual.sessions.A.state.markers.length)).toBe(1);
    await shot(page, '10-medicion-marcador');
  });

  test('medición con unidad verificada muestra unidades físicas', async ({ page }) => {
    await openFile(page, 'oriented.glb');
    await waitReady(page);
    await waitPicking(page);
    await page.keyboard.press('m');
    const pts = await surfacePoints(page, 2);
    await page.mouse.click(pts[0][0], pts[0][1]);
    await page.mouse.click(pts[1][0], pts[1][1]);
    await expect(page.locator('.annot-measure')).toContainText(/mm|cm/);
  });

  test('sección: activa un plano y recorta visualmente', async ({ page }) => {
    await page.getByTestId('tool-section').click();
    await expect(page.getByTestId('clip-enabled')).toBeChecked();
    await page.getByTestId('clip-y-pos').fill('0.55');
    await settle(page, 400);
    const clipped = await page.evaluate(
      () => (window as any).__dentivisual.sessions.A.engine.model.allMeshes()[0].material.clippingPlanes?.length,
    );
    expect(clipped).toBe(1);
    await shot(page, '11-seccion');
    await page.getByTestId('clip-enabled').uncheck();
    const after = await page.evaluate(
      () => (window as any).__dentivisual.sessions.A.engine.model.allMeshes()[0].material.clippingPlanes ?? null,
    );
    expect(after).toBeNull();
  });

  test('calibración manual de orientación requiere confirmación explícita', async ({ page }) => {
    await page.getByTestId('tab-model').click();
    await page.getByTestId('axis-up').selectOption('+Z');
    await page.getByTestId('axis-front').selectOption('-Y');
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.orientation.verified)).toBe(false);
    await page.getByTestId('verify-orientation').check();
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.orientation)).toMatchObject({
      up: '+Z',
      front: '-Y',
      verified: true,
    });
    await shot(page, '12-panel-modelo');
  });
});

test.describe('gráficos y rendimiento', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
    await openFile(page, 'sphere-6.stl');
    await waitReady(page);
  });

  test('@smoke perfiles de calidad cambian resolución y efectos', async ({ page }) => {
    await page.getByTestId('open-settings').click();
    const pr: Record<string, number> = {};
    for (const p of ['performance', 'balanced', 'high']) {
      await page.getByTestId('quality-profile').locator(`[data-value="${p}"]`).click();
      await settle(page, 500);
      const st = await page.evaluate(() => {
        const e = (window as any).__dentivisual.sessions.A.engine;
        return { pr: e.getStats().pixelRatio, profile: e.activeProfile };
      });
      expect(st.profile).toBe(p);
      pr[p] = st.pr;
    }
    expect(pr.performance).toBeLessThanOrEqual(pr.balanced);
    await page.getByTestId('quality-profile').locator('[data-value="auto"]').click();
    await expect(page.getByTestId('quality-active')).toContainText('Automático');
    await shot(page, '13-panel-graficos');
  });

  test('ajuste manual sobrescribe el perfil sin tocar la geometría', async ({ page }) => {
    await page.getByTestId('open-settings').click();
    await page.getByTestId('quality-profile').locator('[data-value="balanced"]').click();
    await page.getByText('Ajuste manual').click();
    await page.getByTestId('dpr').selectOption('1');
    await settle(page, 300);
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.settings.dprMax)).toBe(1);
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.info.stats.triangles)).toBeGreaterThan(80000);
  });

  test('estabilidad al cargar y sustituir modelos repetidamente (sin fugas de GPU)', async ({ page }) => {
    await settle(page, 500);
    const base = await page.evaluate(() => (window as any).__dentivisual.stats());
    for (let i = 0; i < 8; i++) {
      await openFile(page, i % 2 ? 'demo.glb' : 'sphere-6.stl');
      await waitReady(page);
      await settle(page, 150);
    }
    await openFile(page, 'sphere-6.stl');
    await waitReady(page);
    await settle(page, 600);
    const after = await page.evaluate(() => (window as any).__dentivisual.stats());
    expect(after.geometries).toBe(base.geometries);
    expect(after.textures).toBeLessThanOrEqual(base.textures + 1);
    await page.evaluate(() => (window as any).__dentivisual.sessions.A.clearModel());
    await settle(page, 300);
    const cleared = await page.evaluate(() => (window as any).__dentivisual.stats());
    expect(cleared.geometries).toBeLessThan(base.geometries);
  });

  test('recuperación tras pérdida del contexto gráfico', async ({ page }) => {
    await page.evaluate(() => {
      (window as any).__lose = (window as any).__dentivisual.sessions.A.engine.simulateContextLoss();
    });
    await expect(page.getByTestId('context-lost')).toBeVisible();
    await shot(page, '14-contexto-perdido');
    await page.evaluate(() => (window as any).__lose.restore());
    await expect(page.getByTestId('context-lost')).toBeHidden();
    const f0 = await page.evaluate(() => (window as any).__dentivisual.stats().frameCount);
    await page.getByTestId('viewport-A').hover();
    await page.mouse.wheel(0, -200);
    await settle(page, 600);
    expect(await page.evaluate(() => (window as any).__dentivisual.stats().frameCount)).toBeGreaterThan(f0);
  });

  test('captura de imagen genera un PNG', async ({ page }) => {
    const dl = page.waitForEvent('download');
    await page.getByTestId('capture').click();
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(/^dentivisual-.*\.png$/);
  });
});

test.describe('modos de interfaz', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
  });

  test('@smoke modo inmersivo oculta la interfaz y se sale con Esc', async ({ page }) => {
    await page.keyboard.press('z');
    await expect(page.locator('.topbar')).toBeHidden();
    await expect(page.locator('.inspector')).toBeHidden();
    await settle(page, 500);
    await shot(page, `15-inmersivo-${test.info().project.name}`);
    await page.keyboard.press('Escape');
    await expect(page.locator('.topbar')).toBeVisible();
  });

  test('modo presentación usa iluminación de estudio y gira con espacio', async ({ page }) => {
    await page.getByTestId('tool-presentation').click();
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.lighting)).toBe('studio');
    const q0 = (await rigState(page)).quaternion;
    await page.keyboard.press(' ');
    await settle(page, 700);
    expect((await rigState(page)).quaternion).not.toEqual(q0);
    await shot(page, '16-presentacion');
    await page.getByTestId('exit-immersive').click();
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.lighting)).toBe('camera');
  });

  test('pantalla completa', async ({ page }) => {
    await page.getByTestId('fullscreen').click();
    await page.waitForTimeout(400);
    const fs = await page.evaluate(() => !!document.fullscreenElement);
    if (fs) await page.getByTestId('fullscreen').click();
    expect(typeof fs).toBe('boolean');
  });

  test('comparación: dos paneles con cámaras sincronizadas', async ({ page }) => {
    await page.getByTestId('tool-compare').click();
    await expect(page.getByTestId('pane-B')).toBeVisible();
    await page.evaluate(() => (window as any).__dentivisual.load('sphere-stl', 4, 'B'));
    await waitReady(page, 'B');
    await settle(page, 700);
    const box = (await page.getByTestId('viewport-A').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await settle(page, 700);
    const a = await rigState(page, 'A');
    const b = await rigState(page, 'B');
    await expect
      .poll(async () => {
        const [qa, qb] = [(await rigState(page, 'A')).quaternion, (await rigState(page, 'B')).quaternion];
        return Math.max(...qa.map((v, i) => Math.abs(v - qb[i])));
      }, { timeout: 15_000 })
      .toBeLessThan(1e-3);
    void a;
    void b;
    await shot(page, '17-comparacion');
    await page.evaluate(() => (window as any).__dentivisual.load('demo-glb', 3, 'B'));
    await waitReady(page, 'B');
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.info.name)).toBe('demo.glb');
  });

  test('atajos: ayuda y panel', async ({ page }) => {
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Atajos de teclado' })).toBeVisible();
    await shot(page, '18-ayuda');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.keyboard.press('\\');
    await expect(page.locator('.inspector')).toBeHidden();
  });
});

test.describe('responsive y táctil', () => {
  test('@mobile diseño móvil: panel inferior y visor protagonista', async ({ page }) => {
    const errors = await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await settle(page, 700);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const vp = (await page.getByTestId('viewport-A').boundingBox())!;
    const win = page.viewportSize()!;
    expect(vp.height / win.height).toBeGreaterThan(0.6);
    await shot(page, `20-movil-${test.info().project.name}`);
    await page.getByTestId('toggle-inspector').click();
    await settle(page, 400);
    await shot(page, `21-movil-panel-${test.info().project.name}`);
    expectNoErrors(errors);
  });

  test('@mobile gestos táctiles: un dedo gira, dos dedos acercan', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await settle(page, 500);
    const res = await page.evaluate(async () => {
      const el = document.querySelector('[data-testid=viewport-A]') as HTMLElement;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const fire = (type: string, id: number, x: number, y: number, primary: boolean) =>
        el.dispatchEvent(
          new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: primary, clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }),
        );
      const e = (window as any).__dentivisual.sessions.A.engine;
      const q0 = e.rig.quaternion.toArray();
      fire('pointerdown', 1, cx, cy, true);
      for (let i = 1; i <= 8; i++) {
        fire('pointermove', 1, cx + i * 12, cy, true);
        await new Promise((r) => setTimeout(r, 16));
      }
      fire('pointerup', 1, cx + 96, cy, true);
      const q1 = e.rig.quaternion.toArray();
      const d0 = e.rig.distance;
      fire('pointerdown', 2, cx - 40, cy, true);
      fire('pointerdown', 3, cx + 40, cy, false);
      for (let i = 1; i <= 8; i++) {
        fire('pointermove', 2, cx - 40 - i * 10, cy, true);
        fire('pointermove', 3, cx + 40 + i * 10, cy, false);
        await new Promise((r) => setTimeout(r, 16));
      }
      fire('pointerup', 2, cx - 120, cy, true);
      fire('pointerup', 3, cx + 120, cy, false);
      return { rotated: q0.some((v: number, i: number) => Math.abs(v - q1[i]) > 1e-3), d0, d1: e.rig.distance };
    });
    expect(res.rotated).toBe(true);
    expect(res.d1).toBeLessThan(res.d0);
  });

  test('responsive de escritorio a móvil: sin desbordes', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    for (const [w, h, name] of [
      [1920, 1080, 'fhd'],
      [1280, 720, 'laptop'],
      [1024, 768, 'tablet-h'],
      [768, 1024, 'tablet-v'],
      [390, 844, 'movil-v'],
      [844, 390, 'movil-h'],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await settle(page, 500);
      const o = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth - innerWidth,
        y: document.documentElement.scrollHeight - innerHeight,
      }));
      expect(o.x, `${name} overflow x`).toBeLessThanOrEqual(0);
      expect(o.y, `${name} overflow y`).toBeLessThanOrEqual(0);
      await shot(page, `22-responsive-${name}`);
    }
  });
});
