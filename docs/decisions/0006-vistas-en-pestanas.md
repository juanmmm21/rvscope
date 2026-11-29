# ADR 0006 — Vistas en pestañas

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

Hasta ahora toda la interfaz era una sola página larga: código y memoria arriba con registros y
consola al lado, y debajo, uno tras otro, la ruta de datos, la tabla del pipeline, la caché y los
periféricos. Con todo terminado (Fase 8), Juan dice que le cuesta localizar las cosas y pide
organizarlo en pestañas, como hace Ripes, el simulador que usa en clase. Ripes reparte su
interfaz en una barra vertical de pestañas con iconos; la regla del proyecto es no copiar su
disposición exacta.

## Decisión

1. **Cinco vistas en una fila de pestañas de texto** bajo los controles: Código (editor y
   desensamblado), Procesador (ruta de datos y tabla del pipeline), Memoria, Caché y E/S
   (periféricos). Una sola vista abierta a la vez.
2. **Registros y consola no son una vista**: van fijos en la columna lateral y se ven desde
   cualquier pestaña. Los registros son lo que más se mira mientras se avanza, y la consola tiene
   que estar a mano cuando el programa pide un dato con la ejecución en marcha, esté donde esté
   el usuario.
3. **Controles, estado de la ejecución y atajos (F10, Mayús+F10, Ctrl+Intro, F2) son globales**:
   funcionan igual desde cualquier vista.
4. **Patrón de pestañas de WAI-ARIA**: `role="tablist"` / `tab` / `tabpanel`, una sola pestaña en
   el orden de tabulación, flechas, Inicio y Fin cambian de vista al momento (activación
   automática: cambiar de vista es barato y no destruye nada). Las vistas cerradas llevan
   `hidden`, así que no se recorren con Tab ni las lee un lector de pantalla.
5. **La vista abierta se recuerda** en `localStorage` (`rvscope.view`); lo que no sea una vista
   conocida da Código. No va en la URL: el fragmento ya es del enlace de compartir.
6. **Ir al código lleva a su vista**: el enlace de salto y cargar un programa (ejemplo, guardado o
   enlace) abren Código y ponen el foco en el editor.
7. Las pestañas y sus paneles están escritos en `index.html`; `web/src/tabs/` solo los maneja
   (`views.ts` puro con Vitest, `tabs.ts` con el DOM).

## Consecuencias

- La caché y la pantalla ya solo se pintaban a la vista (`IntersectionObserver`); en una pestaña
  cerrada no se ven, así que no cuestan nada hasta que se abren, sin código nuevo.
- La ruta de datos y la caché tienen menos ancho que antes (la columna lateral sigue al lado): el
  SVG escala y las dos cachés se apilan cuando no caben juntas.
- La memoria, con su vista para ella sola, enseña una página entera (16 filas) sin desplazarse.
- En un móvil de 360 px las cinco pestañas caben en una fila; si no cupieran, la fila se desplaza
  sola sin mover la página.
- Los flujos de Playwright abren la vista que prueban (`e2e/views.ts`), y el recorrido con
  teclado ya no pasa por los controles de las vistas cerradas.
