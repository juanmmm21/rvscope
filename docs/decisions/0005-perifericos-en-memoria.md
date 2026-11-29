# ADR 0005 — Periféricos mapeados en memoria

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

La Fase 7 añade tres periféricos para practicar la E/S mapeada en memoria: una fila de LEDs, una
fila de interruptores y una pantalla de píxeles. La zona `[IO_BASE, 2^32)` = `[0xFFFF0000,
2^32)` ya existe en el mapa (ADR 0001, Fase 2) y la caché no la cachea (ADR 0004). Hay que fijar
dónde está cada registro, qué puede hacer el programa con él, cómo cambia la interfaz los
interruptores sin romper el determinismo ni el paso atrás, y qué ve la web.

## Decisión

1. **Los periféricos son bytes de la memoria**, no dispositivos con estado propio. `Memory`
   sigue siendo `Clone` y comparable, las instantáneas del paso atrás los llevan dentro sin hacer
   nada más, y todos los modelos los ven igual porque leen y escriben la misma memoria.
2. **Mapa** (todo palabras alineadas; accesos de byte y media palabra valen como en cualquier
   otra dirección):
   - `0xFFFF0000` **LEDs**: los bits 0–15 encienden los LEDs 0–15. El programa los escribe y
     puede releerlos; los bits 16–31 se guardan pero no se pintan.
   - `0xFFFF0004` **interruptores**: los bits 0–15 son los interruptores 0–15, el resto vale
     cero. **Solo lectura para el programa**: un almacenamiento que toque cualquiera de sus cuatro
     bytes es una excepción («los interruptores son de solo lectura»), igual que escribir en el
     texto. Si no, un interruptor podría moverse solo en la pantalla.
   - `0xFFFF1000`–`0xFFFF1FFF` **pantalla** de 32 × 32 píxeles, una palabra por píxel en orden de
     filas (píxel (x, y) en `0xFFFF1000 + 4·(32·y + x)`), color `0x00RRGGBB`; el byte alto se
     ignora. Empieza en negro.
   - El resto de la zona de E/S sigue siendo memoria normal de lectura y escritura.
3. **Los interruptores son entrada del usuario** y se tratan como la de la consola: la sesión
   apunta cada cambio con el número de paso efectivo en que llegó y lo vuelve a dar en ese mismo
   paso al re-ejecutar desde una copia. Volver atrás conserva la posición que tenían al final (un
   cambio hecho después del paso deshecho se queda), y no se puede mover un interruptor «en el
   pasado». Con la misma fuente, el mismo modelo y los mismos cambios en los mismos pasos, la
   traza es idéntica.
4. **El núcleo interpreta, la web pinta.** `rv-core/src/devices.rs` tiene las direcciones, lee
   LEDs e interruptores, escribe los interruptores (sin pasar por los permisos, como `poke`) y
   convierte la pantalla a RGBA listo para un `ImageData`. La web no decodifica colores ni
   direcciones.
5. **La pantalla va aparte de la instantánea**: son 4 KiB, así que se pide con una llamada propia
   solo cuando el panel está a la vista, como la caché.

## Consecuencias

- Los riscv-tests y la equivalencia entre modelos no cambian: un programa que no toca la E/S se
  comporta igual que antes, y uno que la toca deja el mismo estado en todos los modelos.
- Leer los interruptores en un modelo segmentado ve el valor que hay en el ciclo en que la carga
  pasa por memoria: dos modelos solo coinciden si los interruptores no cambian a mitad de
  ejecución, que es lo que pasa en una ejecución sin interacción.
- No hay interrupciones: el programa sondea los interruptores en un bucle. Si algún día hacen
  falta, será otro ADR.
